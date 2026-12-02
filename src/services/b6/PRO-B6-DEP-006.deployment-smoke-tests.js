import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-DEP-006', key: 'b6SmokeTests', name: 'Deployment Smoke Tests', status: 'built' },
  (ctx) => ({
    /** Black-box checks of a running deployment over HTTP (no tokens needed): liveness, readiness, security headers, error envelope, authentication refusal, correlation id. */
    async run(principal, baseUrl, { timeoutMs = 8000 } = {}) {
      need(ctx, principal, 'release.manage'); let base; try { base = new URL(baseUrl); } catch { throw badRequest('baseUrl must be a URL'); } const get = async (p, init = {}) => { const t0 = Date.now(); const res = await fetch(new URL(p, base), { ...init, signal: AbortSignal.timeout(timeoutMs) }); const text = await res.text(); let body; try { body = JSON.parse(text); } catch { body = text; } return { status: res.status, headers: res.headers, body, ms: Date.now() - t0 }; };
      const checks = []; const check = async (name, fn) => { try { const r = await fn(); checks.push({ name, ok: r === true, ...(r === true ? {} : { detail: String(r) }) }); } catch (e) { checks.push({ name, ok: false, detail: String(e.message).slice(0, 120) }); } };
      await check('liveness answers 200', async () => { const r = await get('/livez'); return r.status === 200 && r.body.alive === true ? true : `status ${r.status}`; });
      await check('readiness answers 200', async () => { const r = await get('/readyz'); return r.status === 200 && r.body.ready === true ? true : `status ${r.status}: ${JSON.stringify(r.body).slice(0, 100)}`; });
      await check('unknown route returns the JSON error envelope', async () => { const r = await get('/v1/__smoke_missing__'); return r.status === 404 && r.body?.error?.code ? true : `status ${r.status}`; });
      await check('admin route refuses anonymous callers', async () => { const r = await get('/v1/admin/services'); return r.status === 401 ? true : `expected 401, got ${r.status}`; });
      await check('responses carry a correlation id', async () => { const r = await get('/livez'); return r.headers.get('x-correlation-id') ? true : 'missing x-correlation-id'; });
      await check('security headers present', async () => { const r = await get('/livez'); const miss = ['x-content-type-options', 'cache-control'].filter((h) => !r.headers.get(h)); return miss.length ? `missing ${miss.join(', ')}` : true; });
      await check('public instructions endpoint answers', async () => { const r = await get('/v1/instructions?locale=en'); return r.status === 200 ? true : `status ${r.status}`; });
      await check('candidate page is served', async () => { const r = await get('/app/candidate.html'); return r.status === 200 ? true : `status ${r.status}`; });
      const ok = checks.every((c) => c.ok); await recordRun(ctx, 'smoke_test', checks.filter((c) => !c.ok).map((c) => ({ kind: 'smoke_failed', detail: c.name })), principal.userRef); return { ok, target: base.origin, checks };
    },
  }),
);
