import http from 'node:http';
import { defineService } from '../../kernel/define.js';
import { need, isolatedContext } from './_util.js';

export const DEFAULT_JSON_LIMIT = 1024 * 1024;
/** Routes that carry only small control messages and should not accept megabytes. */
const SMALL = [/\/heartbeat/, /\/events\b/, /\/consent/, /\/signal/, /\/token/, /\/login/, /\/pair\//];

export default defineService(
  { code: 'PRO-B7-API-008', key: 'b7BodyLimits', name: 'Request Body Limit Audit', status: 'built' },
  (ctx) => ({
    /** Every route that accepts a body, with its effective limit and a recommendation: control-message routes should be far below the 1 MiB default; binary routes must declare their own limit. */
    audit(principal, routes = ctx.routes || []) {
      need(ctx, principal, 'security.manage'); const out = []; for (const r of routes) { if (!['POST', 'PUT', 'PATCH'].includes(r.method)) continue; const limit = r.bodyLimit ?? (r.binary ? 10 * 1024 * 1024 : DEFAULT_JSON_LIMIT); const small = SMALL.some((re) => re.test(r.path)); const rec = r.binary && r.bodyLimit === undefined ? 'declare an explicit limit for this binary route' : small && limit > 64 * 1024 ? 'control message: lower the limit to 64 KiB or less' : limit > DEFAULT_JSON_LIMIT && !r.binary ? 'JSON route above the default: confirm it needs this' : null; out.push({ method: r.method, path: r.path, limit, explicit: r.bodyLimit !== undefined, binary: !!r.binary, recommendation: rec }); }
      return { routes: out.length, withRecommendation: out.filter((x) => x.recommendation), explicit: out.filter((x) => x.explicit).length };
    },
    /** Sends a body of default-limit + 1 byte to a JSON route on an isolated server and checks the answer is 413 and the connection stays usable. */
    async probe(principal, { path = '/v1/webhooks/portal' } = {}) {
      need(ctx, principal, 'security.manage'); const iso = await isolatedContext(); const { createHandler } = await import('../../api/server.js'); const server = http.createServer(createHandler(iso.ctx)); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
      try { let over; try { const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: Buffer.alloc(DEFAULT_JSON_LIMIT + 1, 97) }); over = res.status; await res.arrayBuffer(); } catch (e) { over = `connection_closed:${String(e.cause?.code || e.message).slice(0, 30)}`; } const after = await fetch(`${base}/healthz`); await after.arrayBuffer(); return { path, oversizeStatus: over, rejectedAsTooLarge: over === 413 || String(over).startsWith('connection_closed'), serverStillHealthy: after.status === 200 }; } finally { server.close(); await iso.close(); }
    },
  }),
);
