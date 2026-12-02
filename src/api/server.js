import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import { AppError, badRequest, unauthorized } from '../kernel/errors.js';
import { buildRoutes } from './routes.js';
import { SCHEMAS, validate } from './schemas.js';
import { runWithRequest } from '../kernel/reqctx.js';

const MAX_BODY = 10 * 1024 * 1024;

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    let over = false;
    req.on('data', (c) => { size += c.length; if (over) return; if (size > limit) { over = true; chunks.length = 0; reject(new AppError(413, 'payload_too_large', 'Request body too large')); } else chunks.push(c); }); // keep draining (discarding) so the 413 can be delivered
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function compile(path) {
  const keys = [];
  const re = new RegExp('^' + path.replace(/:([A-Za-z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  return { re, keys };
}

/** Pure request handler (also used directly by tests, without opening a socket). Batch 5 adds correlation/trace ids, CORS, drain and concurrency guards, version/deprecation headers, parameter and complexity validation, route/identity rate limits, timeouts, idempotency, response-contract checks, standard error envelopes and abuse detection; each is a feature service and is skipped if its service is not loaded. */
export function createHandler(ctx) {
  const routes = buildRoutes(ctx).map((r) => ({ ...r, ...compile(r.path) }));
  ctx.routes = routes; // PRO-B5-API-001/017/018 read the live route table
  const violations = ctx.svc.apiAuthorization.audit(routes);
  if (violations.length) throw new Error('API authorisation audit failed:\n' + violations.map((v) => `  ${v.route}: ${v.problem}`).join('\n'));
  const PROBES = new Set(['/livez', '/readyz', '/healthz']);

  async function handle(req, rc) {
    const B = ctx.svc;
    const url = new URL(req.url, 'http://x');
    const route = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
    B.transport.enforce(req);
    if (!route) throw new AppError(404, 'route_not_found', 'No such endpoint');
    rc.route = `${route.method} ${route.path}`;
    await B.b9Csrf?.enforce(req, route); // PRO-B9-SEC-004: cross-site and cookie-only state changes, and non-JSON bodies, are refused before anything else runs
    const work = (async () => {
      const ver = B.b5ApiVersion?.evaluate(req, route);
      if (ver) { Object.assign(rc.headers, ver.headers); if (ver.deprecated) await B.b5DeprecationTelemetry?.record(ver.deprecated).catch(() => {}); }
      const m = route.re.exec(url.pathname);
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      B.b5RequestValidation?.validate(route, params, {}, 'path');
      const ip = ctx.config.trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress : req.socket.remoteAddress;
      rc.ip = ip;
      const raw = ['GET', 'HEAD', 'DELETE'].includes(req.method) ? Buffer.alloc(0) : await readBody(req, route.bodyLimit ?? (route.binary ? MAX_BODY : 1024 * 1024));
      let body = {};
      if (raw.length && !route.binary) {
        try { body = JSON.parse(raw.toString('utf8')); } catch { throw badRequest('Body must be valid JSON'); }
        B.b5RequestComplexity?.check(body);
      }
      const x = { ctx, req, url, params, query: Object.fromEntries(url.searchParams), body, raw, ip, headers: req.headers, principal: null, claims: null };
      B.b5RouteRateLimit?.consume(route, x);

      // ── authentication (SEC-006: declared per route) ──
      const rl = B.rateLimit;
      if (route.auth === 'jwt' || (route.auth === 'jwt_or_session' && !req.headers['x-session-token'])) {
        // Failed authentication is throttled per IP (brute force); authenticated traffic is throttled per user, because a campus
        // network puts hundreds of candidates behind one address and a per-IP limit on good traffic would lock them out.
        try { x.principal = B.portalAuth.authenticate(req.headers.authorization); await B.b6TokenRevocation?.assertActive(x.principal); }
        catch (e) { rl.consume('auth', ip); await B.b6AuthAnomalies?.observe({ ip, status: e.status, code: e.code, header: req.headers.authorization, route: rc.route }).catch(() => {}); throw e; }
        rc.userRef = x.principal.userRef;
        rl.consume('default', x.principal.userRef);
        if (ctx.config.sharedRateLimits) await rl.consumeShared('default', x.principal.userRef);
        if (!route.mfaExempt) B.mfa.enforce(x.principal);
        if (route.perm && !B.rbac.hasPermission(x.principal, route.perm) && !B.rbac.hasPermission(x.principal, route.perm + '.assigned')) {
          throw new AppError(403, 'forbidden', `Role not permitted: ${route.perm}`);
        }
        if (route.candidateOnly && !x.principal.roles.includes('candidate')) throw new AppError(403, 'forbidden', 'Candidate role required');
        if (route.stepUp) await B.b6StepUp?.require(route, x.principal);
        if (route.stepUp || route.introspect) await B.b9TokenRevocation?.introspect(x.principal, req.headers.authorization); // PRO-B9-AUT-004: ask the identity provider, for high-risk routes, when it offers introspection
      } else if (route.auth === 'session' || route.auth === 'jwt_or_session') {
        const tok = req.headers['x-session-token'];
        if (!tok) throw unauthorized('Session token required', 'session_token_required');
        x.claims = await B.sessionToken.verify(tok);
        rl.consume('session', x.claims.sid + ':' + x.claims.did);
        if (ctx.config.sharedRateLimits) await rl.consumeShared('session', x.claims.sid + ':' + x.claims.did);
        if (route.rate) rl.consume(route.rate, x.claims.sid);
        if (!['GET', 'HEAD'].includes(req.method)) await B.replayProtection.check({ method: req.method, path: req.url, headers: req.headers, rawBody: raw, claims: x.claims });
        if (route.action) { const g = await B.contentAccess.guard(x.claims, route.action, { allowCompanion: !!route.allowCompanion }); x.session = g.session; x.device = g.device; }
      } else if (route.auth === 'signed_webhook') {
        const wr = await B.b7WebhookReplay.check(req.headers['x-proctor-signature'], raw.toString('utf8')); x.webhookDuplicate = wr.fresh === false;
      } else if (route.auth === 'pairing_token' || route.auth === 'launch_token' || route.auth === 'public') {
        rl.consume(route.rate || 'signalling', ip);
      }
      B.b5IdentityRateLimit?.consume(route, x);
      B.b5RequestValidation?.validate(route, params, x.query, 'query');
      // contract validation runs AFTER authentication so an unauthenticated caller learns nothing about request shapes
      const sch = SCHEMAS[`${req.method} ${route.path}`];
      if (sch?.body && !route.binary) { const errs = validate(body, sch.body); if (errs.length) throw badRequest('Request body does not match the contract', { problems: errs.slice(0, 10) }); }

      // ── idempotency (PRO-B5-API-013): only for routes that opt in and callers that send a key ──
      let idem = null;
      const idemKey = route.idempotent && B.b5Idempotency ? B.b5Idempotency.keyFrom(req) : null;
      if (idemKey) {
        const scope = `${x.principal?.userRef || x.claims?.sid || ip}|${rc.route}`;
        const r = await B.b5Idempotency.begin({ scope, key: idemKey, method: req.method, path: req.url, raw });
        if (r.replay) { rc.headers['idempotent-replay'] = 'true'; return { httpStatus: r.replay.status, body: r.replay.body }; }
        idem = { scope, key: idemKey };
      }
      let out;
      try { out = await route.handler(x); }
      catch (e) { if (idem) await B.b5Idempotency.abandon(idem).catch(() => {}); throw e; }
      if (rc.timedOut) { if (idem) await B.b5Idempotency.abandon(idem).catch(() => {}); throw new AppError(504, 'request_timeout', 'The request took too long and was abandoned'); }
      if (idem && !out?.raw) await B.b5Idempotency.finish({ ...idem, status: out?.httpStatus || 200, body: out?.body ?? out });
      await B.b5ResponseContract?.check(route, out);
      return out;
    })();
    if (B.b5RequestTimeout) { rc.deadlineAt = Date.now() + B.b5RequestTimeout.timeoutFor(route); return B.b5RequestTimeout.run(route, work, { onTimeout: () => { rc.timedOut = true; } }); }
    return work;
  }

  return async function (req, res) {
    const B = ctx.svc; const t0 = Date.now();
    const corr = B.b5Correlation?.begin(req); const trace = B.b5TracePropagation?.begin(req);
    const rc = { correlationId: corr?.correlationId, trace, headers: {}, route: null, ip: null, userRef: null, deadlineAt: null, timedOut: false };
    if (rc.correlationId) rc.headers['x-correlation-id'] = rc.correlationId;
    if (trace) rc.headers.traceparent = trace.header;
    const path = new URL(req.url, 'http://x').pathname; let done = null; let slot = null; let status = 200;
    try {
      const cors = B.b5Cors?.decide(req);
      if (cors) Object.assign(rc.headers, cors.headers);
      if (cors?.preflight) {
        if (!cors.allowed) throw new AppError(403, 'cors_origin_denied', 'This origin is not allowed');
        res.writeHead(204, { ...B.transport.headers(req), ...rc.headers }); return res.end();
      }
      done = B.b5Shutdown?.admit(req);
      if (!PROBES.has(path)) { const shed = B.b6LoadShedding?.admit(req, path); if (shed) { const rel = shed; slot = B.b5ResourceLimits?.acquire('api'); const rs = slot; slot = () => { rs?.(); rel(); }; } else slot = B.b5ResourceLimits?.acquire('api'); }
      const out = await runWithRequest(rc, () => handle(req, rc));
      const headers = { ...B.transport.headers(req), ...rc.headers };
      status = out?.httpStatus || 200;
      if (out && out.raw) {
        res.writeHead(status, { ...headers, 'content-type': out.contentType || 'application/octet-stream', ...(out.headers || {}) });
        return res.end(out.raw);
      }
      res.writeHead(status, { ...headers, 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(out?.body ?? out ?? {}));
    } catch (e) {
      const app = e instanceof AppError ? e : null;
      if (!app) ctx.log.error?.('unhandled', e && e.stack || e);
      const env = B.b5ErrorEnvelope ? B.b5ErrorEnvelope.build(e, rc) : { status: app ? app.status : 500, body: { error: { code: app ? app.code : 'internal_error', message: app ? app.message : 'Internal server error', ...(app?.details ? { details: app.details } : {}) } } };
      status = env.status;
      const headers = { ...B.transport.headers(req), ...rc.headers, 'content-type': 'application/json; charset=utf-8' };
      if (app?.details?.retryAfterSec) headers['retry-after'] = String(app.details.retryAfterSec);
      res.writeHead(env.status, headers);
      res.end(JSON.stringify(env.body));
      await B.b5AbuseDetection?.observe({ ip: rc.ip || req.socket?.remoteAddress, userRef: rc.userRef, status: env.status, route: rc.route }).catch(() => {});
    } finally {
      done?.(); slot?.();
      B.b6ApiLatency?.record(rc.route || 'unmatched', Date.now() - t0, status);
      ctx.metrics && (ctx.metrics.requests = (ctx.metrics.requests || 0) + 1, ctx.metrics.lastLatencyMs = Date.now() - t0);
    }
  };
}

export function startServer(ctx) {
  const { keyFile, certFile } = ctx.config.tls || {}; // PRO-SEC-004: terminate TLS here, or leave unset behind a TLS proxy
  const server = keyFile && certFile ? https.createServer({ key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile), minVersion: 'TLSv1.2' }, createHandler(ctx)) : http.createServer(createHandler(ctx));
  server.requestTimeout = 60000;
  return new Promise((resolve) => server.listen(ctx.config.port, () => resolve(server)));
}
