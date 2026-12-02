import test from 'node:test';
import assert from 'node:assert/strict';
import { boot } from './helpers.js';
import { createResilientDb, classify, isTransient } from '../src/lib/resilient-db.js';
import { adm } from './b8-helpers.js';
import { fakePg } from '../src/services/b9/PRO-B9-DB-020.database-failure-recovery.js';
import { createPgDb } from '../src/kernel/db.js';

const mfa = { amr: ['mfa'] };
test('classification: refused and unresolved connections are safe to retry, dropped ones are unknown, serialization is its own kind, ordinary SQL errors are none (PRO-B9-DB-020)', () => {
  for (const [e, k] of [[{ code: 'ECONNREFUSED' }, 'connect'], [{ message: 'timeout exceeded when trying to connect' }, 'connect'], [{ code: '57P03' }, 'connect'], [{ code: 'ENOTFOUND' }, 'connect'], [{ code: 'ECONNRESET' }, 'midflight'], [{ message: 'Connection terminated unexpectedly' }, 'midflight'], [{ code: '57P01' }, 'midflight'], [{ code: '40001' }, 'serialization'], [{ code: '40P01' }, 'serialization'], [{ code: '23505', message: 'duplicate key' }, 'none'], [{ message: 'syntax error' }, 'none'], [null, 'none']]) assert.equal(classify(e).kind, k, JSON.stringify(e));
  assert.equal(isTransient({ code: 'ECONNREFUSED' }), true); assert.equal(isTransient({ code: '40001' }), false);
});

test('the drill passes through the real server, and the recovery status and history are visible to operators only (PRO-B9-DB-020)', async (x) => {
  const t = await boot({ dbWrap: (db, clock) => createResilientDb(db, { now: () => clock.now() }) }); x.after(t.close); const a = t.jwt('adm1', 'admin', mfa);
  let r = await t.api('POST', '/v1/b9/ops/db-recovery/drill', { token: a }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.ok, true, JSON.stringify(r.body.steps.filter((s) => !s.ok))); assert.ok(r.body.steps.length >= 10);
  r = await t.api('GET', '/v1/b9/ops/db-recovery', { token: a }); assert.equal(r.body.wrapped, true); assert.equal(r.body.state, 'closed'); assert.equal(r.body.probe.ok, true);
  assert.equal((await t.api('GET', '/v1/b9/ops/db-recovery/history', { token: a })).status, 200); assert.equal((await t.api('GET', '/v1/b9/ops/db-recovery', { token: t.jwt('inv1', 'invigilator', mfa) })).status, 403);
});

test('during an outage the server answers 503 with Retry-After and no leak, fails fast once the circuit opens, and serves again after the cool-down (PRO-B9-DB-020)', async (x) => {
  let down = false; let flaky;
  const t = await boot({ dbWrap: (db, clock) => { flaky = { kind: db.kind, query: async (s, p) => { if (down) { const e = new Error('connect ECONNREFUSED 10.0.0.5:5432'); e.code = 'ECONNREFUSED'; throw e; } return db.query(s, p); }, tx: (fn) => db.tx(fn), isUniqueViolation: db.isUniqueViolation, close: () => db.close(), poolStats: () => db.poolStats() }; return createResilientDb(flaky, { now: () => clock.now(), sleep: async (ms) => clock.advance(ms), random: () => 1, retries: 2, baseMs: 10, breakerThreshold: 3, breakerCooldownMs: 2000 }); } }); x.after(t.close);
  const a = t.jwt('adm1', 'admin', mfa); assert.equal((await t.api('GET', '/v1/b9/ops/db-recovery', { token: a })).status, 200);
  down = true; let r = await t.api('GET', '/v1/b9/ops/db-recovery/history', { token: a }); assert.equal(r.status, 503, JSON.stringify(r.body)); assert.equal(r.body.error.code, 'database_unavailable'); assert.ok(Number(r.headers.get('retry-after')) >= 1); assert.ok(!JSON.stringify(r.body).includes('10.0.0.5'), 'the address is not leaked');
  const q = t.ctx.db.recovery.stats(); assert.equal(q.state, 'open'); r = await t.api('GET', '/v1/b9/ops/db-recovery/history', { token: a }); assert.equal(r.status, 503); assert.ok(t.ctx.db.recovery.stats().totals.shed >= 1);
  down = false; t.clock.advance(2500); r = await t.api('GET', '/v1/b9/ops/db-recovery/history', { token: a }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(t.ctx.db.recovery.stats().state, 'closed');
  const stored = (await t.db.query('SELECT failures,recovered FROM b9_db_outages')).rows; assert.equal(stored.length, 1); assert.equal(Number(stored[0].recovered), 1);
});

test('the PostgreSQL adapter: pool options, an idle-connection error is caught, and a connection that broke inside a transaction is destroyed (PRO-B9-DB-020)', async () => {
  const fp = fakePg(); const logged = []; const db = await createPgDb('postgres://u:p@h/db', { pgModule: fp, max: 7, connectionTimeoutMillis: 1234, statementTimeoutMs: 999, onPoolError: (e) => logged.push(e.message) });
  assert.equal(fp.state.pool.options.max, 7); assert.equal(fp.state.pool.options.connectionTimeoutMillis, 1234); assert.equal(fp.state.pool.options.keepAlive, true); assert.equal(fp.state.pool.options.statement_timeout, 999);
  fp.state.pool.emit('error', new Error('terminating connection')); assert.deepEqual(logged, ['terminating connection']);
  const bad = await createPgDb('postgres://u:p@h/db', { pgModule: fakePg(), onPoolError: () => { throw new Error('logger broke'); } }); void bad;
  await db.tx(async () => { await db.query('SELECT 1'); }); assert.equal(fp.state.released.at(-1), 'returned');
  await db.tx(async () => { fp.state.lastClient.emit('error', new Error('Connection terminated')); }); assert.equal(fp.state.released.at(-1), 'destroyed');
  assert.equal(db.poolStats().max, 7);
});

test('write safety and breaker details: a write is retried only when it never reached the server, and the breaker admits one probe at a time (PRO-B9-DB-020)', async () => {
  const T = { now: 0 }; let mode = null; let calls = 0; const inner = { kind: 'x', query: async (sql) => { calls++; if (mode === 'refuse') { const e = new Error('x'); e.code = 'ECONNREFUSED'; throw e; } if (mode === 'reset') { const e = new Error('x'); e.code = 'ECONNRESET'; throw e; } if (/INSERT INTO b9_db_outages/.test(sql)) return { rows: [] }; return { rows: [{ n: 1 }] }; }, tx: (fn) => fn() };
  const W = createResilientDb(inner, { now: () => T.now, sleep: async (ms) => { T.now += ms; }, random: () => 1, retries: 5, baseMs: 5, breakerThreshold: 3, breakerCooldownMs: 1000 });
  mode = 'reset'; await assert.rejects(W.query("UPDATE t SET a=1"), (e) => e.code === 'database_outcome_unknown' && e.details.outcomeUnknown === true); assert.equal(calls, 1, 'one attempt only');
  mode = 'reset'; calls = 0; T.now += 5000; W.recovery.stats(); await assert.rejects(W.query('SELECT 1'), (e) => e.status === 503); assert.ok(calls <= 4, 'a read is retried until the breaker opens');
  assert.equal(W.recovery.stats().state, 'open'); const c0 = calls; await assert.rejects(W.query('SELECT 1'), (e) => e.details.reason === 'circuit_open'); assert.equal(calls, c0);
  T.now += 1100; mode = null; const [a, b] = await Promise.allSettled([W.query('SELECT 1'), W.query('SELECT 2')]); assert.ok([a, b].some((r) => r.status === 'fulfilled')); assert.equal(W.recovery.stats().state, 'closed');
  const ready = await W.recovery.waitUntilReady({ timeoutMs: 100, intervalMs: 10 }); assert.equal(ready.ready, true);
});
