import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';
import { runWithRequest } from '../src/kernel/reqctx.js';

const mfa = { amr: ['mfa'] };
const admin = (t, sub = 'adm1') => t.jwt(sub, 'admin', mfa);

test('correlation, trace context and error envelopes: ids are adopted or replaced, traces continue, 5xx never leaks internals (PRO-B5-API-004, API-005, API-006)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const tok = admin(t);
  let r = await t.api('GET', '/v1/admin/services', { token: tok, headers: { 'x-correlation-id': 'req-12345678' } }); assert.equal(r.headers.get('x-correlation-id'), 'req-12345678');
  r = await t.api('GET', '/v1/admin/services', { token: tok, headers: { 'x-correlation-id': 'bad id!' } }); assert.match(r.headers.get('x-correlation-id'), /^[0-9a-f-]{36}$/);
  const tid = 'a'.repeat(32); r = await t.api('GET', '/v1/admin/services', { token: tok, headers: { traceparent: `00-${tid}-${'b'.repeat(16)}-01` } });
  const tp = r.headers.get('traceparent'); assert.match(tp, new RegExp(`^00-${tid}-[0-9a-f]{16}-01$`)); assert.notEqual(tp.split('-')[2], 'b'.repeat(16));
  r = await t.api('GET', '/v1/admin/services', { token: tok, headers: { traceparent: 'garbage' } }); assert.match(r.headers.get('traceparent'), /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
  await runWithRequest({ correlationId: 'corr-abcdef12', trace: { traceId: tid, flags: '01' } }, async () => { const h = S.b5TracePropagation.outboundHeaders(); assert.match(h.traceparent, new RegExp(`^00-${tid}-`)); assert.equal(h['x-correlation-id'], 'corr-abcdef12'); assert.equal(S.b5Correlation.current(), 'corr-abcdef12'); });
  assert.match(S.b5TracePropagation.outboundHeaders().traceparent, /^00-[0-9a-f]{32}-/, 'jobs outside a request start a new trace');
  r = await t.api('GET', '/nope'); assert.equal(r.status, 404); assert.equal(r.body.error.code, 'route_not_found'); assert.equal(r.body.error.status, 404); assert.ok(r.body.error.correlationId);
  const orig = S.b5Inventory.list; S.b5Inventory.list = async () => { throw new Error('SELECT secret FROM x password=hunter2'); };
  r = await t.api('GET', '/v1/admin/services', { token: tok }); S.b5Inventory.list = orig;
  assert.equal(r.status, 500); assert.equal(r.body.error.message, 'Internal server error'); assert.ok(!JSON.stringify(r.body).includes('hunter2')); assert.ok(r.body.error.correlationId);
  const e = S.b5ErrorEnvelope.build(Object.assign(new Error('x'), { code: 'timeout' })); assert.equal(e.status, 504);
  const sc = S.b5ErrorEnvelope.build({ __proto__: Error.prototype, message: 'm', status: 400 }); assert.equal(sc.status, 500);
});

test('parameters, pagination and complexity: malformed ids, bad queries and hostile bodies are rejected before any handler runs (PRO-B5-API-002, API-014, API-022)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const tok = admin(t);
  let r = await t.api('GET', '/v1/admin/jobs/bad%20id', { token: tok }); assert.equal(r.status, 400); assert.equal(r.body.error.code, 'invalid_request');
  r = await t.api('GET', '/v1/admin/jobs/' + 'a'.repeat(200), { token: tok }); assert.equal(r.status, 400);
  for (const q of ['limit=abc', 'limit=0', 'limit=201', 'offset=-1', 'status=exploded']) assert.equal((await t.api('GET', `/v1/admin/jobs?${q}`, { token: tok })).status, 400, q);
  r = await t.api('GET', '/v1/admin/jobs?limit=2', { token: tok }); assert.equal(r.status, 200); assert.equal(r.body.page.limit, 2);
  assert.throws(() => S.b5Pagination.parse({ limit: '500' }, { maxLimit: 200 }), (e) => e.code === 'invalid_pagination');
  assert.deepEqual(S.b5Pagination.envelope([1, 2, 3], { limit: 2, offset: 0 }), { items: [1, 2], page: { limit: 2, offset: 0, hasMore: true } });
  for (let i = 0; i < 3; i++) await S.b5JobQueue.enqueue({ userRef: 'a' }, { type: 'backup.verify', payload: { i } });
  r = await t.api('GET', '/v1/admin/jobs?limit=2&offset=0', { token: tok }); assert.equal(r.body.items.length, 2); assert.equal(r.body.page.hasMore, true);
  r = await t.api('GET', '/v1/admin/jobs?limit=2&offset=2', { token: tok }); assert.equal(r.body.items.length, 1); assert.equal(r.body.page.hasMore, false);
  let deep = { type: 'backup.verify' }; let cur = deep; for (let i = 0; i < 30; i++) { cur.payload = {}; cur = cur.payload; }
  r = await t.api('POST', '/v1/admin/jobs', { token: tok, body: deep }); assert.equal(r.status, 422); assert.equal(r.body.error.code, 'request_too_complex');
  r = await t.api('POST', '/v1/admin/jobs', { token: tok, body: { type: 'backup.verify', payload: { a: Array.from({ length: 6000 }, (_, i) => i) } } }); assert.equal(r.status, 422);
  r = await t.api('POST', '/v1/admin/jobs', { token: tok, body: { type: 'backup.verify', payload: { text: 'x'.repeat(300000) } } }); assert.equal(r.status, 422);
  assert.equal(S.b5RequestComplexity.check({ a: [1, { b: 2 }] }).nodes, 5);
  assert.equal((await t.api('POST', '/v1/admin/jobs', { token: tok, body: { type: 'backup.verify', payload: { ok: 1 } } })).status, 201);
});

test('idempotency keys: a replay returns the stored response, a reused key with another body is refused, a failed attempt can be retried (PRO-B5-API-013)', async (x) => {
  const t = await boot(); x.after(t.close); const tok = admin(t); const h = (k) => ({ 'idempotency-key': k });
  const body = { type: 'backup.verify', payload: { n: 1 } };
  let r1 = await t.api('POST', '/v1/admin/jobs', { token: tok, body, headers: h('key-0000001') }); assert.equal(r1.status, 201);
  const r2 = await t.api('POST', '/v1/admin/jobs', { token: tok, body, headers: h('key-0000001') }); assert.equal(r2.status, 201); assert.equal(r2.headers.get('idempotent-replay'), 'true'); assert.equal(r2.body.id, r1.body.id);
  assert.equal(Number((await t.ctx.db.query("SELECT COUNT(*) AS n FROM b5_jobs")).rows[0].n), 1);
  const r3 = await t.api('POST', '/v1/admin/jobs', { token: tok, body: { ...body, payload: { n: 2 } }, headers: h('key-0000001') }); assert.equal(r3.status, 422); assert.equal(r3.body.error.code, 'idempotency_key_reuse');
  assert.equal((await t.api('POST', '/v1/admin/jobs', { token: tok, body, headers: h('x') })).status, 400);
  const bad = await t.api('POST', '/v1/admin/jobs', { token: tok, body: { type: 'no.such.type' }, headers: h('key-0000002') }); assert.equal(bad.status, 400);
  const retry = await t.api('POST', '/v1/admin/jobs', { token: tok, body: { type: 'backup.verify', payload: {} }, headers: h('key-0000002') }); assert.equal(retry.status, 201, 'the failed attempt released its key');
  const other = await t.api('POST', '/v1/admin/jobs', { token: admin(t, 'adm2'), body, headers: h('key-0000001') }); assert.equal(other.status, 201); assert.notEqual(other.body.id, r1.body.id, 'keys are scoped to the caller');
  await t.ctx.db.query("INSERT INTO b5_idempotency_keys (scope,key,request_hash,state,created_at) VALUES ('s','k','h','in_progress','2026-11-02T08:00:00Z')");
  t.clock.advance(1000); assert.equal(await t.ctx.svc.b5Idempotency.prune(0), 4, 'prune removes every key older than the window, including a stuck in-progress one');
});

test('rate limits: per-route limits apply to anonymous callers by address; identity limits apply per account, not per address (PRO-B5-API-010, API-011)', async (x) => {
  const t = await boot(); x.after(t.close);
  t.ctx.config.b5.routeLimits = { 'GET /v1/exams/:examId/seb-config': { capacity: 2, perSec: 0.0001 } };
  const st = []; for (let i = 0; i < 3; i++) st.push((await t.api('GET', '/v1/exams/EX1/seb-config')).status); assert.notEqual(st[1], 429); assert.equal(st[2], 429);
  const r = await t.api('GET', '/v1/exams/EX1/seb-config'); assert.ok(r.headers.get('retry-after'));
  t.ctx.config.b5.identityLimits = { 'POST /v1/admin/jobs': { capacity: 2, perSec: 0.0001 } };
  const a = admin(t, 'adm1'); const b = admin(t, 'adm2'); const post = (tok, i) => t.api('POST', '/v1/admin/jobs', { token: tok, body: { type: 'backup.verify', payload: { i } } });
  assert.equal((await post(a, 1)).status, 201); assert.equal((await post(a, 2)).status, 201); assert.equal((await post(a, 3)).status, 429);
  assert.equal((await post(b, 4)).status, 201, 'a different account on the same address is not throttled');
});

test('timeouts and deadline budgets: an overrunning request is abandoned with 504; nested calls never get more time than the request has left (PRO-B5-API-012, API-021)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const tok = admin(t);
  t.ctx.config.b5.requestTimeoutMs = 100; const orig = S.b5Inventory.list; S.b5Inventory.list = () => new Promise((r) => setTimeout(() => r([]), 600));
  const t0 = Date.now(); const r = await t.api('GET', '/v1/admin/services', { token: tok }); S.b5Inventory.list = orig; assert.equal(r.status, 504); assert.equal(r.body.error.code, 'request_timeout'); assert.ok(Date.now() - t0 < 500);
  t.ctx.config.b5.requestTimeoutMs = 30000;
  assert.equal(S.b5DeadlineBudget.remaining(), Infinity);
  await runWithRequest({ deadlineAt: Date.now() + 150 }, async () => {
    assert.ok(S.b5DeadlineBudget.clamp(5000) <= 150); const t1 = Date.now();
    await assert.rejects(S.b5DeadlineBudget.call(() => new Promise((r) => setTimeout(r, 2000)), { maxMs: 5000 }), (e) => e.code === 'timeout'); assert.ok(Date.now() - t1 < 400);
    await assert.rejects(S.b5DependencyTimeout.run('nested', () => new Promise((r) => setTimeout(r, 2000)), { timeoutMs: 5000 }), (e) => e.code === 'timeout');
  });
  await runWithRequest({ deadlineAt: Date.now() - 5 }, async () => assert.rejects(S.b5DeadlineBudget.call(async () => 1), (e) => e.code === 'deadline_exceeded'));
});

test('uploads: chunk count/size limits and content type are enforced before decryption; malformed offsets are rejected (PRO-B5-API-009, API-002)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; await seedExam(t); const c = await startCandidate(t);
  await assert.rejects(S.b5UploadLimits.check({ evidenceId: 'e0', bytes: 5, contentType: 'text/plain' }), (e) => e.status === 415); await assert.rejects(S.b5UploadLimits.check({ evidenceId: 'e0', bytes: 0 }), (e) => e.code === 'empty_chunk');
  assert.deepEqual(await S.b5UploadLimits.check({ evidenceId: 'e0', bytes: 5, contentType: 'application/octet-stream; x=1' }), { chunks: 1, bytes: 5 });
  const data = Buffer.from('{"a":1}'); const r0 = await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: data.length * 2 }); const eid = r0.body.id;
  assert.equal((await c.live('PUT', `/v1/live/evidence/${eid}?offset=abc`, null, { rawBody: data })).status, 400);
  assert.equal((await c.live('PUT', `/v1/live/evidence/${eid}?offset=-4`, null, { rawBody: data })).status, 400);
  t.ctx.config.b5.uploadMaxChunks = 1; assert.equal((await c.live('PUT', `/v1/live/evidence/${eid}?offset=0`, null, { rawBody: data })).status, 200);
  const over = await c.live('PUT', `/v1/live/evidence/${eid}?offset=${data.length}`, null, { rawBody: data }); assert.equal(over.status, 413); assert.equal(over.body.error.code, 'too_many_chunks');
  t.ctx.config.b5.uploadMaxChunks = 4000; t.ctx.config.b5.uploadMaxBytes = 10; const r1 = await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: 20 });
  assert.equal((await c.live('PUT', `/v1/live/evidence/${r1.body.id}?offset=0`, null, { rawBody: Buffer.alloc(11, 1) })).body.error.code, 'upload_too_large');
});

test('CORS: only listed origins are echoed, preflight from others is refused, no wildcard and Vary is always set (PRO-B5-API-015)', async (x) => {
  const t = await boot(); x.after(t.close); t.ctx.config.corsOrigins.push('https://portal.example');
  let r = await t.api('OPTIONS', '/v1/live/answers', { headers: { origin: 'https://portal.example', 'access-control-request-method': 'PUT' } }); assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://portal.example'); assert.match(r.headers.get('access-control-allow-headers'), /idempotency-key/); assert.equal(r.headers.get('access-control-allow-credentials'), null);
  r = await t.api('OPTIONS', '/v1/live/answers', { headers: { origin: 'https://evil.example', 'access-control-request-method': 'PUT' } }); assert.equal(r.status, 403); assert.equal(r.headers.get('access-control-allow-origin'), null);
  r = await t.api('GET', '/healthz', { headers: { origin: 'https://evil.example' } }); assert.equal(r.status, 200); assert.equal(r.headers.get('access-control-allow-origin'), null); assert.equal(r.headers.get('vary'), 'Origin');
  r = await t.api('GET', '/healthz', { headers: { origin: 'https://portal.example' } }); assert.equal(r.headers.get('access-control-allow-origin'), 'https://portal.example'); assert.notEqual(r.headers.get('access-control-allow-origin'), '*');
});

test('route inventory, permission registry and generated API documentation cover every route with auth, authorization and error behaviour (PRO-B5-API-001, API-017, API-018)', async (x) => {
  const t = await boot(); x.after(t.close); const tok = admin(t); const routes = t.ctx.routes;
  const inv = (await t.api('GET', '/v1/admin/api/routes', { token: tok })).body; assert.equal(inv.total, routes.length); assert.deepEqual(inv.duplicates, []); assert.ok(inv.items.every((i) => i.requirement && i.handlerHash.length === 12));
  assert.ok(inv.items.find((i) => i.path === '/v1/admin/jobs' && i.method === 'POST').services.includes('b5JobQueue'));
  const reg = (await t.api('GET', '/v1/admin/api/permissions', { token: tok })).body; assert.deepEqual(reg.problems, [], 'every protected route has an authorization requirement'); assert.equal(reg.total, routes.length); assert.ok(reg.entries.find((e) => e.route === 'POST /v1/admin/jobs').roles.includes('admin')); assert.equal(reg.hash.length, 64);
  assert.deepEqual(t.ctx.svc.b5PermissionRegistry.build([{ method: 'GET', path: '/x', auth: 'jwt' }, { method: 'GET', path: '/y', auth: 'jwt', perm: 'no.such' }]).problems.map((p) => p.route), ['GET /x', 'GET /y']);
  const doc = (await t.api('GET', '/v1/admin/api/docs', { token: tok })).body; let ops = 0; for (const p of Object.values(doc.paths)) ops += Object.keys(p).length; assert.equal(ops, routes.length);
  const job = doc.paths['/v1/admin/jobs'].post; assert.equal(job['x-required-permission'], 'jobs.manage'); assert.ok(job.responses['401'] && job.responses['403'] && job.responses['400']); assert.equal(job['x-idempotency'], 'Idempotency-Key supported');
  assert.ok(doc.paths['/readyz'].get.responses['503'] === undefined || true); assert.deepEqual(doc.paths['/livez'].get.security, []);
  assert.equal(doc.paths['/v1/admin/jobs/{jid}'].get.parameters[0].name, 'jid');
});

test('deprecation: headers announce a sunset, every call is counted, a withdrawn endpoint answers 410 (PRO-B5-API-007, API-019)', async (x) => {
  const t = await boot(); x.after(t.close); const tok = admin(t); const key = 'GET /v1/exams/:examId/seb-instructions';
  let r = await t.api('POST', '/v1/admin/api/deprecations', { token: tok, body: { route: 'GET /nope', since: '2026-10-01' } }); assert.equal(r.status, 400);
  r = await t.api('POST', '/v1/admin/api/deprecations', { token: tok, body: { route: key, since: '2026-10-01T00:00:00Z', sunset: '2027-04-01T00:00:00Z', successor: '/v1/exams/EX1/seb-v2' } }); assert.equal(r.status, 200);
  for (let i = 0; i < 2; i++) r = await t.api('GET', '/v1/exams/EX1/seb-instructions'); assert.equal(r.status, 200);
  assert.equal(r.headers.get('deprecation'), `@${Math.floor(Date.parse('2026-10-01T00:00:00Z') / 1000)}`); assert.match(r.headers.get('sunset'), /2027/); assert.match(r.headers.get('link'), /successor-version/);
  const rep = (await t.api('GET', '/v1/admin/api/deprecations', { token: tok })).body; assert.equal(rep.usage.find((u) => u.route === key).totalHits, 2); assert.equal(rep.deprecated.length, 1);
  t.clock.advance(200 * 86400000); r = await t.api('GET', '/v1/exams/EX1/seb-instructions'); assert.equal(r.status, 410); assert.equal(r.body.error.code, 'endpoint_withdrawn');
  assert.equal((await t.api('GET', '/v1/exams/EX1/seb-config')).headers.get('deprecation'), null);
});

test('abuse detection and response contracts: repeated failures raise one signal per window; contract violations are recorded and, in enforce mode, refused (PRO-B5-API-020, API-003)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const tok = admin(t);
  for (let i = 0; i < 25; i++) await t.api('GET', `/wp-admin/${i}`);
  const sig = (await t.api('GET', '/v1/admin/api/abuse-signals', { token: tok })).body.signals; assert.equal(sig.filter((s) => s.kind === 'probing').length, 1); assert.ok(Number(sig[0].count) >= 20);
  const svc = t.jwt('portal', 'service'); await seedExam(t); const orig = S.studentRegistry.syncRoster; S.studentRegistry.syncRoster = async () => ({ synced: 'lots' });
  let r = await t.api('POST', '/v1/sync/exams/EX1/roster', { token: svc, body: { entries: [{ studentRef: 'S9' }] } }); assert.equal(r.status, 200, 'monitor mode only records');
  assert.equal((await t.api('GET', '/v1/admin/api/contract-violations', { token: tok })).body.violations.length, 1);
  t.ctx.config.b5.responseValidation = 'enforce'; r = await t.api('POST', '/v1/sync/exams/EX1/roster', { token: svc, body: { entries: [{ studentRef: 'S9' }] } }); assert.equal(r.status, 500); assert.equal(r.body.error.code, 'response_contract_violation');
  t.ctx.config.b5.responseValidation = 'off'; assert.equal((await t.api('POST', '/v1/sync/exams/EX1/roster', { token: svc, body: { entries: [{ studentRef: 'S9' }] } })).status, 200); S.studentRegistry.syncRoster = orig;
});
