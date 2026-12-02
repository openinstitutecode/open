import { defineService } from '../../kernel/define.js';
import { AppError, unauthorized } from '../../kernel/errors.js';
import { badRequest, need, rows, one, put, nowIso, audit, iso, ms, DAY } from './_b9.js';

const BCL_EVENT = 'http://schemas.openid.net/event/backchannel-logout';
const REVOKE_FOR_MS = DAY; // longer than any token this service accepts is not needed: a revocation only has to outlive the tokens it covers
const MAX_AGE_SEC = 300;

export default defineService(
  { code: 'PRO-B9-AUT-004', key: 'b9TokenRevocation', name: 'Token Revocation Strategy', status: 'blackbox',
    limitations: 'Back-channel logout (signature, issuer, audience, age, replay and event checks), revocation by identity-provider session id, subject cut-offs and the RFC 7662 introspection call are all built and tested against a stand-in identity provider made in the test: a generated RSA key whose public half is served as a JWKS, and a fake introspection endpoint. They have NOT been run against your real identity provider, so its exact logout-token claims, its sid values and its introspection response (and whether it supports back-channel logout at all) are as the specifications describe, not observed.' },
  (ctx) => {
    const cache = new Map(); const introCache = new Map(); let purgedAt = 0;
    const cfg = () => ctx.config.oidc;
    const expectedIssuer = () => cfg().issuer || ctx.config.jwt.issuer || null;
    const expectedAudience = () => cfg().logoutAudience || ctx.config.jwt.audience || cfg().introspectionClientId || null;
    const reject = async (reason, detail) => { const t = ctx.clock.now(); if (t - (reject.at || 0) > 1000) { reject.at = t; await put(ctx, 'b9_logout_rejections', { reason, detail: String(detail || '').slice(0, 200), at: nowIso(ctx) }).catch(() => {}); } throw badRequest(`Logout token refused: ${detail || reason}`, null, `logout_${reason}`); };
    const sidRevoked = async (sid) => { const k = `sid:${sid}`; const now = ctx.clock.now(); const c = introCache.get(k); if (c && now - c.at < 3000) return c.hit; const r = await one(ctx, "SELECT expires_at FROM b9_idp_revocations WHERE kind='sid' AND value=$1", [sid]); const hit = !!r && ms(r.expires_at) > now; introCache.set(k, { at: now, hit }); return hit; };
    return {
      BCL_EVENT,
      /** Runs for every authenticated request: has the identity provider ended the sign-in session this token belongs to? */
      async assertSession(principal) { if (principal.sid && await sidRevoked(principal.sid)) throw unauthorized('Your sign-in session was ended; sign in again', 'token_revoked'); },
      /** OpenID Connect Back-Channel Logout 1.0: the identity provider tells us a user (or one of their sign-in sessions) has signed out. The token is a signed JWT, never a bearer credential. */
      async handleLogoutToken(rawToken) {
        if (!cfg().backchannelLogout) throw new AppError(404, 'route_not_found', 'No such endpoint');
        const issuer = expectedIssuer(); if (!issuer) return reject('not_configured', 'no issuer is configured for logout tokens');
        let parsed; try { parsed = ctx.svc.portalAuth.verifySigned(rawToken); } catch (e) { return reject('signature', e.message); }
        const { header, claims } = parsed; const now = ctx.clock.now() / 1000;
        if (claims.iss !== issuer) return reject('issuer', 'unexpected issuer');
        const aud = expectedAudience(); if (aud) { const list = Array.isArray(claims.aud) ? claims.aud : [claims.aud]; if (!list.includes(aud)) return reject('audience', 'unexpected audience'); }
        if (typeof claims.iat !== 'number' || now - claims.iat > MAX_AGE_SEC || claims.iat - now > 60) return reject('age', 'iat missing, too old or in the future');
        if (typeof claims.exp === 'number' && now > claims.exp + 30) return reject('expired', 'token expired');
        if (!claims.jti || typeof claims.jti !== 'string') return reject('jti', 'jti is required');
        if (!claims.events || typeof claims.events !== 'object' || !(BCL_EVENT in claims.events)) return reject('event', 'not a back-channel logout event');
        if ('nonce' in claims) return reject('nonce', 'a logout token must not carry a nonce');
        const sub = claims.sub ? String(claims.sub).slice(0, 200) : null; const sid = claims.sid ? String(claims.sid).slice(0, 200) : null; if (!sub && !sid) return reject('subject', 'sub or sid is required');
        void header;
        const outcome = { sidRevoked: false, subjectRevoked: false, sessionsNotified: 0, sessionsRevoked: 0 };
        try { await put(ctx, 'b9_logout_tokens', { id: claims.jti, jti: claims.jti, issuer, sub, sid, received_at: nowIso(ctx), outcome }); } catch (e) { if (ctx.db.isUniqueViolation(e)) return reject('replay', 'this logout token was already used'); throw e; }
        const until = ctx.clock.now() + REVOKE_FOR_MS;
        if (sid) { await ctx.db.query("DELETE FROM b9_idp_revocations WHERE kind='sid' AND value=$1", [sid]); await put(ctx, 'b9_idp_revocations', { kind: 'sid', value: sid, reason: 'back-channel logout', revoked_at: nowIso(ctx), expires_at: iso(until) }); introCache.delete(`sid:${sid}`); outcome.sidRevoked = true; }
        if (sub && !sid) { await ctx.svc.b6TokenRevocation.system('subject', sub, 'back-channel logout', 'idp', until); outcome.subjectRevoked = true; }
        if (sub) {
          const live = await rows(ctx, "SELECT id FROM proctoring_sessions WHERE student_ref=$1 AND state IN ('waiting','admitted','active','paused','locked','disconnected')", [sub]);
          for (const s of live) { if (cfg().logoutAffectsExamSessions) { await ctx.svc.sessionToken.revokeAll(s.id).catch(() => {}); outcome.sessionsRevoked++; } outcome.sessionsNotified++; await ctx.record(s.id, { type: 'portal_logout_notice', payload: { examAffected: !!cfg().logoutAffectsExamSessions } }).catch(() => {}); }
        }
        await ctx.db.query('UPDATE b9_logout_tokens SET outcome=$1 WHERE jti=$2', [JSON.stringify(outcome), claims.jti]);
        if (ctx.clock.now() - purgedAt > 60000) { purgedAt = ctx.clock.now(); await this.purgeExpired().catch(() => {}); }
        return { ok: true, ...outcome };
      },
      /** Pulls the logout token out of a form post (what the specification says) or a JSON body. */
      extractToken(raw, contentType = '') { const s = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw || ''); if (/json/i.test(contentType)) { try { return String(JSON.parse(s).logout_token || ''); } catch { return ''; } } return new URLSearchParams(s).get('logout_token') || ''; },
      /** Staff action: end a sign-in session known by its identity-provider session id. */
      async revokeSession(p, { sid, reason }) { need(ctx, p, 'security.manage'); const s = String(sid || '').trim(); if (!s || s.length > 200) throw badRequest('sid required (up to 200 characters)', null, 'sid_required'); const r = String(reason || '').trim(); if (r.length < 10) throw badRequest('Give a reason of at least 10 characters', null, 'reason_required'); await ctx.db.query("DELETE FROM b9_idp_revocations WHERE kind='sid' AND value=$1", [s]); await put(ctx, 'b9_idp_revocations', { kind: 'sid', value: s, reason: r.slice(0, 200), revoked_at: nowIso(ctx), expires_at: iso(ctx.clock.now() + REVOKE_FOR_MS) }); introCache.delete(`sid:${s}`); await audit(ctx, p, 'auth.revoke_idp_session', 'idp_session', s, { reason: r.slice(0, 120) }); return { sid: s, revoked: true }; },
      async recent(p) { need(ctx, p, 'security.manage'); return { logouts: await rows(ctx, 'SELECT jti,issuer,sub,sid,received_at,outcome FROM b9_logout_tokens ORDER BY received_at DESC LIMIT 50'), rejected: await rows(ctx, 'SELECT reason,detail,at FROM b9_logout_rejections ORDER BY at DESC LIMIT 50'), revocations: await rows(ctx, "SELECT kind,reason,revoked_at,expires_at FROM b9_idp_revocations WHERE expires_at>$1 ORDER BY revoked_at DESC LIMIT 100", [nowIso(ctx)]) }; },
      async purgeExpired() { const a = await ctx.db.query('DELETE FROM b9_idp_revocations WHERE expires_at<$1', [nowIso(ctx)]); const b = await ctx.db.query('DELETE FROM b9_logout_tokens WHERE received_at<$1', [iso(ctx.clock.now() - 7 * DAY)]); const c = await ctx.db.query('DELETE FROM b9_logout_rejections WHERE at<$1', [iso(ctx.clock.now() - 30 * DAY)]); return { revocations: a.rowCount || 0, logoutTokens: b.rowCount || 0, rejections: c.rowCount || 0 }; },
      /** RFC 7662: ask the identity provider whether a token is still active. Used for high-risk routes when an introspection endpoint is configured. */
      async introspect(principal, authorizationHeader) {
        const o = cfg(); if (!o.introspectionUrl) return { checked: false, reason: 'not_configured' }; const token = /^Bearer\s+(\S+)$/i.exec(authorizationHeader || '')?.[1]; if (!token) return { checked: false, reason: 'no_token' };
        const key = principal.jti || token.slice(-32); const now = ctx.clock.now(); const c = introCache.get(`i:${key}`); if (c && now - c.at < (o.introspectionCacheSec || 30) * 1000) { if (!c.active) throw unauthorized('Token has been revoked', 'token_revoked'); return { checked: true, cached: true, active: true }; }
        let body; try {
          const res = await (ctx.fetchImpl || globalThis.fetch)(o.introspectionUrl, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json', ...(o.introspectionClientId ? { authorization: `Basic ${Buffer.from(`${o.introspectionClientId}:${o.introspectionClientSecret || ''}`).toString('base64')}` } : {}) }, body: new URLSearchParams({ token, token_type_hint: 'access_token' }).toString(), signal: AbortSignal.timeout(3000) });
          if (!res.ok) throw new Error(`introspection ${res.status}`); body = await res.json();
        } catch (e) { await ctx.svc.opsAlerts?.raise('introspection_failed', 'portal', { error: String(e.message).slice(0, 120) }).catch(() => {}); if (o.introspectionFailMode === 'open') return { checked: false, reason: 'idp_unavailable_fail_open' }; throw new AppError(503, 'identity_provider_unavailable', 'Sign-in could not be confirmed right now. Try again in a moment.', { retryAfterSec: 5 }); }
        const active = body && body.active === true; introCache.set(`i:${key}`, { at: now, active }); if (introCache.size > 5000) introCache.clear();
        if (!active) { if (principal.jti) await ctx.svc.b6TokenRevocation.system('jti', principal.jti, 'introspection: inactive', 'idp', (principal.exp || now / 1000 + 3600) * 1000 + 600000); else await ctx.svc.b6TokenRevocation.system('subject', principal.userRef, 'introspection: inactive token without an id', 'idp', now + REVOKE_FOR_MS); throw unauthorized('Token has been revoked', 'token_revoked'); }
        return { checked: true, active: true };
      },
      /** What ends a token early, for each kind of credential, what is switched on here, and what is still missing. */
      async strategy(p) {
        need(ctx, p, 'security.manage'); const o = cfg(); const idp = !!(o.issuer || o.jwksUrl);
        const mech = { expiry: { available: true, configured: true }, jtiRevocation: { available: !!ctx.svc.b6TokenRevocation, configured: true }, subjectCutoff: { available: !!ctx.svc.b6TokenRevocation, configured: true }, idpSessionRevocation: { available: true, configured: !!o.backchannelLogout && !!expectedIssuer() }, introspection: { available: true, configured: !!o.introspectionUrl }, sessionEpoch: { available: !!ctx.svc.sessionToken, configured: true } };
        const types = [
          { type: 'portal sign-in token (staff, candidates)', ends: ['expiry', 'jtiRevocation', 'subjectCutoff', 'idpSessionRevocation', 'introspection'], note: 'Logout and forced logout work at once. The identity provider can end a session through back-channel logout, and high-risk routes can ask it directly.' },
          { type: 'exam session token', ends: ['expiry', 'sessionEpoch'], note: 'Replaced on every resume; revoking the session invalidates all earlier tokens.' },
          { type: 'second-camera pairing code', ends: ['expiry'], note: 'Single use and short-lived.' },
          { type: 'Safe Exam Browser launch link', ends: ['expiry'], note: 'Signed and valid for 15 minutes.' },
        ].map((t) => ({ ...t, mechanisms: t.ends.map((m) => ({ mechanism: m, ...mech[m] })) }));
        const gaps = []; if (!idp) gaps.push('No identity provider is configured, so only shared-secret tokens are accepted and back-channel logout and introspection cannot be used.'); if (idp && !o.backchannelLogout) gaps.push('Back-channel logout is switched off.'); if (idp && o.backchannelLogout && !expectedAudience()) gaps.push('No audience is configured for logout tokens, so any signed token from the issuer with the right claims would be accepted: set PROCTOR_JWT_AUDIENCE.'); if (idp && !o.introspectionUrl) gaps.push('No introspection endpoint: high-risk actions rely on expiry, logout and back-channel logout only.');
        const recent = await one(ctx, 'SELECT COUNT(*) AS n FROM b9_logout_tokens WHERE received_at>=$1', [iso(ctx.clock.now() - 7 * DAY)]);
        return { identityProvider: idp, issuer: expectedIssuer(), audience: expectedAudience(), backchannelLogout: !!o.backchannelLogout, logoutEndpoint: '/v1/auth/backchannel-logout', logoutAffectsExamSessions: !!o.logoutAffectsExamSessions, introspection: { configured: !!o.introspectionUrl, failMode: o.introspectionFailMode, cacheSec: o.introspectionCacheSec }, logoutsLast7Days: Number(recent.n), mechanisms: mech, tokenTypes: types, gaps, examPolicy: o.logoutAffectsExamSessions ? 'A portal sign-out also ends the candidate’s exam session tokens; they must sign in and resume.' : 'A portal sign-out never interrupts a running exam: the candidate is noted in the log and keeps their exam session.' };
      },
    };
  },
);
