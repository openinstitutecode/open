import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { AppError, forbidden, badRequest } from '../../kernel/errors.js';
import { need, rows, put, nowIso } from './_b9.js';

const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const JSON_TYPE = /^application\/json(\s*;.*)?$/i;
const b64 = (b) => Buffer.from(b).toString('base64url');

export default defineService(
  { code: 'PRO-B9-SEC-004', key: 'b9Csrf', name: 'CSRF Enforcement', status: 'built',
    limitations: 'Enforced on every request in the server pipeline and tested over real HTTP and with a real cross-site page in headless Chromium. The token functions (issueToken, verifyToken) are not on any route because nothing here uses cookie sessions; they exist so that adding cookies later cannot happen without tokens (a source scan fails the assessment if a cookie is ever set). Browsers other than Chromium were not tried.' },
  (ctx) => {
    let windowStart = 0; let windowCount = 0;
    const sameOrigin = (origin, req) => { try { const o = new URL(origin); const host = String(req.headers.host || ''); return o.host === host || o.origin === new URL(ctx.config.publicBaseUrl).origin; } catch { return false; } };
    const originAllowed = (origin, req) => sameOrigin(origin, req) || ctx.config.corsOrigins.includes(origin) || ctx.svc.b6SafeRedirect.allowedOrigins().has(origin);
    const refuse = async (reason, req, dryRun, err) => { // log at most 20 refusals a minute so an attack cannot fill the table
      if (!dryRun) { const t = ctx.clock.now(); if (t - windowStart > 60000) { windowStart = t; windowCount = 0; } if (windowCount++ < 20) await put(ctx, 'b9_csrf_refusals', { reason, method: req.method, path: String(req.url).split('?')[0].slice(0, 200), origin: String(req.headers.origin || '').slice(0, 200) || null, site: String(req.headers['sec-fetch-site'] || '') || null, at: nowIso(ctx) }).catch(() => {}); }
      throw err;
    };
    return {
      /** Decides whether a request may proceed. Called by the server for every request before authentication. Safe methods always pass. */
      async enforce(req, route, { dryRun = false } = {}) {
        const method = String(req.method).toUpperCase(); if (!STATE_CHANGING.has(method)) return { ok: true, reason: 'safe_method' };
        const h = req.headers; const hasBearer = /^Bearer\s+\S+/i.test(String(h.authorization || '')) || !!h['x-session-token'];
        try { ctx.svc.b7Csrf.check({ method, headers: h }); } catch (e) { return refuse(e.code, req, dryRun, e); }
        const origin = h.origin; if (origin && !originAllowed(origin, req)) return refuse('csrf_origin', req, dryRun, forbidden('This site is not allowed to send requests here', 'csrf_origin'));
        const site = h['sec-fetch-site']; const mode = h['sec-fetch-mode'];
        if (mode === 'navigate' && site && site !== 'same-origin' && site !== 'none') return refuse('csrf_navigation', req, dryRun, forbidden('A page navigation from another site cannot change anything', 'csrf_navigation'));
        if ((site === 'cross-site' || site === 'same-site') && origin && !originAllowed(origin, req)) return refuse('csrf_fetch_metadata', req, dryRun, forbidden('Cross-site request refused', 'csrf_fetch_metadata'));
        const len = Number(h['content-length'] || 0); const hasBody = len > 0 || !!h['transfer-encoding'];
        if (hasBody && !route?.binary && !JSON_TYPE.test(String(h['content-type'] || ''))) return refuse('csrf_content_type', req, dryRun, new AppError(415, 'unsupported_media_type', 'Send JSON with the content type application/json'));
        return { ok: true, reason: hasBearer ? 'bearer_credential' : 'no_ambient_credentials' };
      },
      /** A stateless anti-CSRF token bound to the user and, optionally, the session. Unused today (no cookie sessions); required the day a cookie is introduced. */
      issueToken(userRef, sessionId = '') { const nonce = crypto.randomBytes(16).toString('base64url'); const ts = Math.floor(ctx.clock.now() / 1000); const body = `${ts}.${nonce}`; return `${b64(body)}.${crypto.createHmac('sha256', ctx.config.tokenSecret).update(`csrf|${userRef}|${sessionId}|${body}`).digest('base64url')}`; },
      verifyToken(token, userRef, sessionId = '', { maxAgeSec = 7200 } = {}) {
        const [a, sig] = String(token || '').split('.'); if (!a || !sig) return false; let body; try { body = Buffer.from(a, 'base64url').toString('utf8'); } catch { return false; } const [ts] = body.split('.'); const age = Math.floor(ctx.clock.now() / 1000) - Number(ts); if (!(age >= 0 && age <= maxAgeSec)) return false;
        const want = crypto.createHmac('sha256', ctx.config.tokenSecret).update(`csrf|${userRef}|${sessionId}|${body}`).digest(); const got = Buffer.from(sig, 'base64url'); return got.length === want.length && crypto.timingSafeEqual(got, want);
      },
      /** Runs a fixed set of attack and normal requests through the live decision function and reports each, plus whether any code sets a cookie. */
      async assessment(p) {
        need(ctx, p, 'security.manage'); const base = new URL(ctx.config.publicBaseUrl); const host = base.host; const allowedCors = ctx.config.corsOrigins[0] || null;
        const J = { 'content-type': 'application/json', 'content-length': '12' }; const B = { authorization: 'Bearer x.y.z' };
        const cases = [
          { name: 'a read from anywhere', req: { method: 'GET', headers: { origin: 'https://evil.example', host } }, expect: 'allow' },
          { name: 'bearer request from this site', req: { method: 'POST', headers: { ...B, ...J, host, origin: base.origin, 'sec-fetch-site': 'same-origin' } }, expect: 'allow' },
          { name: 'bearer request with an origin that is not allowed', req: { method: 'POST', headers: { ...B, ...J, host, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' } }, expect: 'csrf_origin' },
          { name: 'cookie only, no bearer', req: { method: 'POST', headers: { ...J, host, cookie: 'sid=1' } }, expect: 'csrf_cookie_only' },
          { name: 'cross-site request without credentials', req: { method: 'POST', headers: { ...J, host, 'sec-fetch-site': 'cross-site' } }, expect: 'csrf_cross_site' },
          { name: 'form-style navigation from another site', req: { method: 'POST', headers: { ...J, host, origin: 'https://evil.example', 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'cross-site', ...B } }, expect: 'csrf_origin' },
          { name: 'JSON sent as text/plain (the no-preflight trick)', req: { method: 'POST', headers: { ...B, host, 'content-type': 'text/plain', 'content-length': '12' } }, expect: 'unsupported_media_type' },
          { name: 'form-encoded body', req: { method: 'POST', headers: { ...B, host, 'content-type': 'application/x-www-form-urlencoded', 'content-length': '12' } }, expect: 'unsupported_media_type' },
          { name: 'form-encoded body on a route declared binary', req: { method: 'POST', headers: { host, 'content-type': 'application/x-www-form-urlencoded', 'content-length': '12' } }, route: { binary: true }, expect: 'allow' },
          ...(allowedCors ? [{ name: 'bearer request from a configured CORS origin', req: { method: 'POST', headers: { ...B, ...J, host, origin: allowedCors, 'sec-fetch-site': 'cross-site' } }, expect: 'allow' }] : []),
        ];
        const out = []; for (const c of cases) { let actual = 'allow'; try { await this.enforce({ url: '/assessment', ...c.req }, c.route, { dryRun: true }); } catch (e) { actual = e.code; } out.push({ name: c.name, expected: c.expect, actual, pass: actual === c.expect }); }
        const scan = ctx.svc.b7Csrf.scanSource(); return { ok: out.every((x) => x.pass) && !scan.setsCookies, cases: out, cookies: { setsCookies: scan.setsCookies, files: scan.files }, credentials: 'Authorization and x-session-token headers only', tokens: 'issueToken/verifyToken ready, unused until a cookie is introduced' };
      },
      async refusals(p, { limit = 50 } = {}) { need(ctx, p, 'security.manage'); const l = Math.min(200, Math.max(1, Number(limit) || 50)); const list = await rows(ctx, 'SELECT reason,method,path,origin,site,at FROM b9_csrf_refusals ORDER BY at DESC LIMIT $1', [l]); const byReason = {}; for (const r of list) byReason[r.reason] = (byReason[r.reason] || 0) + 1; return { items: list, byReason }; },
    };
  },
);
