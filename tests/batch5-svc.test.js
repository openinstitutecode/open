import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boot } from './helpers.js';
import { UNITS } from '../src/lib/service-manifest.js';

const mfa = { amr: ['mfa'] };
const admin = (t) => t.jwt('adm1', 'admin', mfa);

test('inventory, ownership and consistency: units are registered, an owner set by an administrator survives a re-sync, unassigned or undeclared services are reported (PRO-B5-SVC-001, SVC-016, SVC-018)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const tok = admin(t);
  await S.b5Inventory.sync(); let r = await t.api('GET', '/v1/admin/services', { token: tok });
  assert.equal(r.status, 200); assert.equal(r.body.services.length, UNITS.length); assert.ok(r.body.services.every((s) => s.owner === 'UNASSIGNED'));
  assert.deepEqual((await S.b5Ownership.unassigned()).length, UNITS.length);
  assert.equal((await t.api('PUT', '/v1/admin/services/job-worker/ownership', { token: tok, body: { owner: 'UNASSIGNED', escalation: 'ops on-call' } })).status, 400);
  assert.equal((await t.api('PUT', '/v1/admin/services/job-worker/ownership', { token: tok, body: { owner: 'Platform Team', escalation: 'ops-oncall@measur.example' } })).status, 200);
  assert.equal((await t.api('PUT', '/v1/admin/services/nope/ownership', { token: tok, body: { owner: 'Platform Team', escalation: 'ops on-call' } })).status, 404);
  await S.b5Inventory.sync(); const jw = (await S.b5Inventory.list()).find((s) => s.id === 'job-worker'); assert.equal(jw.owner, 'Platform Team'); // manifest never overwrites an administrator's ownership
  assert.equal((await t.api('GET', '/v1/admin/services', { token: t.jwt('inv', 'invigilator', mfa) })).status, 403);
  const c = await S.b5InventoryConsistency.check(); assert.equal(c.ok, true, JSON.stringify(c.findings.filter((f) => f.kind !== 'ownership')));
  assert.ok(c.findings.some((f) => f.kind === 'ownership' && /proctor-api/.test(f.detail)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'svc-')); fs.writeFileSync(path.join(dir, 'PRO-ZZZ-001.stray.js'), 'export default 1;');
  const c2 = await S.b5InventoryConsistency.check({ servicesDir: dir }); assert.ok(c2.findings.some((f) => f.kind === 'unregistered' && /PRO-ZZZ-001/.test(f.detail))); assert.equal(c2.ok, false);
  await t.ctx.db.query("DELETE FROM b5_service_inventory WHERE id='job-worker'"); await t.ctx.db.query("INSERT INTO b5_service_inventory (id,name,version,responsibilities,dependencies,owner,escalation,updated_by,updated_at) VALUES ('retired-svc','x','1','[]','{}','a','b','t','2026-01-01T00:00:00Z')");
  const c3 = await S.b5InventoryConsistency.check(); assert.ok(c3.findings.some((f) => f.kind === 'obsolete' && /retired-svc/.test(f.detail))); assert.ok(c3.findings.some((f) => f.kind === 'unregistered' && /job-worker/.test(f.detail)));
});

test('probes: liveness never touches the database; readiness fails when the database or the volume is unusable; probes answer while draining (PRO-B5-SVC-002, SVC-003, SVC-004)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; await S.b5Inventory.sync();
  let r = await t.api('GET', '/readyz'); assert.equal(r.status, 200); assert.deepEqual(r.body, { ready: true, reasons: [] });
  r = await t.api('GET', '/livez'); assert.equal(r.status, 200); assert.equal(r.body.alive, true);
  const orig = t.ctx.db.query; t.ctx.db.query = async (sql, p) => { if (/^\s*SELECT 1\b/.test(sql)) throw new Error('db down'); return orig(sql, p); };
  r = await t.api('GET', '/readyz'); assert.equal(r.status, 503); assert.ok(r.body.reasons.some((m) => /database/.test(m)));
  assert.equal((await t.api('GET', '/livez')).status, 200, 'a database outage must not make the process look dead');
  const agg = await S.b5DependencyHealth.aggregate(); assert.equal(agg.status, 'down'); assert.equal(agg.dependencies.find((d) => d.name === 'database').status, 'down');
  t.ctx.db.query = orig;
  const ok = await S.b5DependencyHealth.aggregate(); assert.equal(ok.status === 'ok' || ok.status === 'degraded', true);
  for (const cat of ['database', 'queue', 'storage', 'identity', 'media', 'ai']) assert.ok(ok.dependencies.some((d) => d.category === cat), cat);
  assert.ok(ok.dependencies.some((d) => d.category === 'optional-provider'));
  const ev = t.ctx.config.evidenceDir; fs.chmodSync(ev, 0o500);
  if (process.getuid && process.getuid() !== 0) { assert.equal((await S.b5Readiness.check()).ready, false); }
  fs.chmodSync(ev, 0o700);
  assert.equal((await t.api('GET', '/v1/admin/dependencies', { token: admin(t) })).status, 200);
});

test('graceful shutdown: new work is refused with Retry-After, in-flight requests are drained within a bound, cleanup hooks all run even when one fails or hangs (PRO-B5-SVC-006, SVC-014)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc;
  const done = S.b5Shutdown.admit({ url: '/v1/x' }); assert.equal(S.b5Shutdown.inFlight(), 1);
  const order = []; S.b5ShutdownCleanup.register('first', () => { order.push('first'); }); S.b5ShutdownCleanup.register('boom', () => { throw new Error('boom'); }); S.b5ShutdownCleanup.register('hang', () => new Promise(() => {})); S.b5ShutdownCleanup.register('last', () => { order.push('last'); return 'x'; });
  const res = await S.b5ShutdownCleanup.runAll({ perHookTimeoutMs: 40 });
  assert.deepEqual(order, ['last', 'first'], 'reverse registration order, and a failing or hanging hook does not stop the others');
  assert.equal(res.find((r) => r.name === 'boom').ok, false); assert.equal(res.find((r) => r.name === 'hang').error, 'timeout');
  const first = await S.b5Shutdown.begin({ timeoutMs: 40 }); assert.equal(first.drained, false); assert.equal(first.remaining, 1);
  let r = await t.api('GET', '/v1/exams/EX1/seb-instructions'); assert.equal(r.status, 503); assert.equal(r.body.error.code, 'draining'); assert.equal(r.headers.get('retry-after'), '5');
  assert.equal((await t.api('GET', '/livez')).status, 200); assert.equal((await t.api('GET', '/readyz')).status, 503);
  done(); const second = await S.b5Shutdown.begin({ timeoutMs: 40 }); assert.equal(second.drained, true);
  S.b5Shutdown.reset(); assert.equal((await t.api('GET', '/v1/exams/EX1/seb-instructions')).status, 200);
});

test('dependency timeouts and optional-provider degradation: a slow dependency is cut off and recorded; a dead optional provider opens a circuit without touching other providers and recovers (PRO-B5-SVC-007, SVC-009, SVC-017)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc;
  await assert.rejects(S.b5DependencyTimeout.run('slow-dep', () => new Promise((r) => setTimeout(r, 300)), { timeoutMs: 30 }), (e) => e.code === 'timeout');
  assert.equal(S.b5DependencyTimeout.stats()['slow-dep'].timeouts, 1); assert.equal(Number((await t.ctx.db.query("SELECT COUNT(*) AS n FROM b5_dependency_events WHERE dependency='slow-dep' AND kind='timeout'")).rows[0].n), 1);
  let calls = 0; const bad = async () => { calls++; throw new Error('HTTP 503'); };
  for (let i = 0; i < 3; i++) assert.equal((await S.b5OptionalDeps.guard('sms', bad)).degraded, true);
  assert.equal(S.b5OptionalDeps.state().sms.state, 'open'); const before = calls;
  const skipped = await S.b5OptionalDeps.guard('sms', bad); assert.equal(skipped.unavailable, true); assert.equal(calls, before, 'an open circuit does not call the provider');
  assert.equal((await S.b5OptionalDeps.guard('smtp', async () => 'sent')).value, 'sent', 'other providers are unaffected'); assert.equal(S.b5OptionalDeps.state().smtp.state, 'closed');
  assert.equal((await S.b5OptionalDeps.guard('pager', bad, { fallback: async () => 'queued-for-later' })).value, 'queued-for-later');
  t.clock.advance(31000); const rec = await S.b5OptionalDeps.guard('sms', async () => 'ok'); assert.equal(rec.value, 'ok'); assert.equal(S.b5OptionalDeps.state().sms.state, 'closed');
  const kinds = (await t.ctx.db.query("SELECT kind FROM b5_dependency_events WHERE dependency='sms'")).rows.map((r) => r.kind); assert.ok(kinds.includes('degraded') && kinds.includes('recovered'));
  await assert.rejects(S.b5OptionalDeps.guard('nonsense', async () => 1), /unknown optional dependency/);
  // failure isolation of a background unit
  let n = 0; for (let i = 0; i < 3; i++) await S.b5FailureIsolation.run('job:x', async () => { n++; throw new Error('bad'); }, { threshold: 3, cooldownMs: 1000 });
  const q = await S.b5FailureIsolation.run('job:x', async () => { n++; }); assert.equal(q.skipped, true); assert.equal(n, 3); assert.equal((await S.b5FailureIsolation.run('job:y', async () => 'fine')).value, 'fine');
  assert.equal(S.b5FailureIsolation.state()['job:x'].quarantined, true); t.clock.advance(1500); assert.equal((await S.b5FailureIsolation.run('job:x', async () => 'back')).value, 'back');
  assert.equal(Number((await t.ctx.db.query("SELECT COUNT(*) AS n FROM b5_dependency_events WHERE dependency='job:x' AND kind='isolated'")).rows[0].n), 1);
});

test('resource limits: concurrency pools reject excess work with 503 and are released; memory is monitored (PRO-B5-SVC-010)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc;
  S.b5ResourceLimits.setLimit('pool-x', 2); const a = S.b5ResourceLimits.acquire('pool-x'); const b = S.b5ResourceLimits.acquire('pool-x');
  assert.throws(() => S.b5ResourceLimits.acquire('pool-x'), (e) => e.status === 503 && e.code === 'overloaded'); a(); a(); S.b5ResourceLimits.acquire('pool-x')(); b();
  const snap = S.b5ResourceLimits.snapshot(); assert.equal(snap.pools['pool-x'].peak, 2); assert.equal(snap.pools['pool-x'].rejected, 1); assert.equal(snap.pools['pool-x'].current, 0); assert.equal(snap.memory.ok, true);
  S.b5ResourceLimits.setLimit('api', 0); const r = await t.api('GET', '/v1/exams/EX1/seb-instructions'); assert.equal(r.status, 503); assert.equal(r.body.error.code, 'overloaded'); assert.ok(r.headers.get('retry-after'));
  assert.equal((await t.api('GET', '/livez')).status, 200, 'probes bypass the pool'); S.b5ResourceLimits.setLimit('api', 512);
  assert.equal((await t.api('GET', '/v1/exams/EX1/seb-instructions')).status, 200);
  assert.equal((await t.api('GET', '/v1/admin/resources', { token: admin(t) })).status, 200);
});

test('configuration: schema ranges and prohibited production defaults are rejected; startup refuses to listen on invalid configuration (PRO-B5-SVC-005, SVC-011)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const cfg = t.ctx.config;
  assert.deepEqual(S.b5ConfigValidation.validate(cfg).errors, []);
  const prod = S.b5ConfigValidation.validate({ ...cfg, b5: { ...cfg.b5, env: 'production' } }); const text = prod.errors.join('|');
  for (const re of [/localhost/, /PROCTOR_JWT_SECRET/, /DATABASE_URL/]) assert.match(text, re); assert.ok(!prod.errors.some((e) => e.includes('j'.repeat(40))), 'values are never echoed');
  assert.ok(S.b5ConfigValidation.validate({ ...cfg, b5: { ...cfg.b5, env: 'production', responseValidation: 'off' } }).warnings.some((w) => /response contract validation is off/.test(w)));
  assert.ok(S.b5ConfigValidation.validate({ ...cfg, port: 0 }).errors.some((e) => /PORT/.test(e)));
  assert.ok(S.b5ConfigValidation.validate({ ...cfg, corsOrigins: ['*'] }).errors.some((e) => /explicit origins/.test(e)));
  assert.ok(S.b5ConfigValidation.validate({ ...cfg, b5: { ...cfg.b5, supportedApiVersions: [] } }).errors.some((e) => /PROCTOR_API_VERSIONS/.test(e)));
  assert.equal((await S.b5StartupGate.assertStartable()).ok, true);
  const old = cfg.port; cfg.port = 70000; await assert.rejects(S.b5StartupGate.assertStartable(), /Refusing to start[\s\S]*PORT/); cfg.port = old;
  assert.equal((await t.api('GET', '/v1/admin/config-check', { token: admin(t) })).status, 200);
});

test('versions, graph, startup ordering and capabilities (PRO-B5-SVC-008, SVC-012, SVC-013, SVC-015)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; await S.b5Inventory.sync();
  assert.equal((await S.b5VersionCompat.check()).compatible, true);
  await t.ctx.db.query("UPDATE b5_service_inventory SET version='4.2.0' WHERE id='job-worker'"); const bad = await S.b5VersionCompat.check(); assert.equal(bad.compatible, false); assert.ok(bad.issues.some((i) => i.unit === 'job-worker' && /major/.test(i.problem)));
  await t.ctx.db.query("INSERT INTO schema_migrations (name, applied_at) VALUES ('099_future.sql','2026-01-01')"); assert.ok((await S.b5VersionCompat.check()).issues.some((i) => /newer schema/.test(i.problem)));
  assert.equal(S.b5VersionCompat.isApiVersionSupported('1'), true); assert.equal(S.b5VersionCompat.isApiVersionSupported('2'), false);
  const r = await t.api('GET', '/v1/exams/EX1/seb-instructions', { headers: { 'x-proctor-api-version': '2' } }); assert.equal(r.status, 400); assert.equal(r.body.error.code, 'unsupported_api_version');
  assert.equal((await t.api('GET', '/v1/exams/EX1/seb-instructions', { headers: { 'x-proctor-api-version': '1' } })).headers.get('x-proctor-api-version'), '1');
  const g = S.b5DependencyGraph.graph(); assert.deepEqual(g.cycles, []); assert.deepEqual(g.dangling, []); assert.ok(g.startOrder.indexOf('database') < g.startOrder.indexOf('proctor-api')); assert.ok(g.startOrder.indexOf('evidence-store') < g.startOrder.indexOf('evidence-service'));
  assert.deepEqual(S.b5StartupOrder.plan(), g.startOrder);
  const ok = await S.b5StartupOrder.run(); assert.equal(ok.ok, true, JSON.stringify(ok)); assert.equal(ok.initialized.length, UNITS.length);
  const fail = await S.b5StartupOrder.run({ database: () => { throw new Error('no db'); } }); assert.equal(fail.ok, false); assert.equal(fail.failedAt, 'database'); assert.deepEqual(fail.initialized, [], 'nothing starts before a missing mandatory dependency');
  const cap = S.b5Capabilities.declare(); assert.ok(cap.units.find((u) => u.id === 'proctor-api').featureServices > 20); assert.ok(cap.units.find((u) => u.id === 'notification-service').optionalIntegrations.some((o) => o.id === 'smtp' && o.configured === false));
  assert.equal((await t.api('GET', '/v1/services/capabilities', { token: t.jwt('inv', 'invigilator', mfa) })).status, 200);
  assert.equal((await t.api('GET', '/v1/admin/services/graph', { token: admin(t) })).status, 200);
});
