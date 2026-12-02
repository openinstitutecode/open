import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';
import { registerConsumer } from '../src/services/b5/_util.js';

const mfa = { amr: ['mfa'] };
const admin = (t, sub = 'adm1') => t.jwt(sub, 'admin', mfa);
const cnt = async (t, sql, p = []) => Number((await t.ctx.db.query(sql, p)).rows[0].n);

async function bus(x, { handler, types = ['test.thing'], clearance = 'internal', name = 'test-consumer' } = {}) {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const seen = [];
  S.b5EventSchemas.set('test.thing', { version: 1, required: { id: 'string' }, optional: { n: 'number' }, sensitivity: 'internal' }); S.b5EventProducerAuth.allow('tester', 'test.thing');
  S.b5EventSchemas.set('test.secret', { version: 1, required: { id: 'string' }, optional: {}, sensitivity: 'restricted' }); S.b5EventProducerAuth.allow('tester', 'test.secret');
  registerConsumer(t.ctx, { name, eventTypes: types, maxSensitivity: clearance, handler: handler || (async (ev) => { seen.push(ev); }) });
  await S.b5EventDelivery.ensureConsumers(); const pub = (id, partitionKey = 'p1', extra = {}) => S.b5EventOutbox.publish({ type: 'test.thing', producer: 'tester', partitionKey, payload: { id, ...extra } });
  return { t, S, seen, pub };
}

test('publishing: envelope, schema and producer checks; the event commits or rolls back with the state change; per-partition ordering; provenance (PRO-B5-EVT-001, EVT-002, EVT-005, EVT-006, EVT-011, EVT-014)', async (x) => {
  const { t, S, pub } = await bus(x); const tok = admin(t);
  const a = await pub('e1'); assert.deepEqual(a.consumers, ['test-consumer']); assert.equal(a.seq, 1); assert.equal((await pub('e2')).seq, 2); assert.equal((await pub('o1', 'other')).seq, 1, 'sequences are per partition');
  await assert.rejects(S.b5EventOutbox.publish({ type: 'test.thing', producer: 'tester', partitionKey: 'p1', payload: {} }), (e) => e.code === 'invalid_event' && e.details.problems.some((p) => /missing required field id/.test(p)));
  await assert.rejects(S.b5EventOutbox.publish({ type: 'test.thing', producer: 'tester', partitionKey: 'p1', payload: { id: 5 } }), (e) => e.code === 'invalid_event');
  await assert.rejects(S.b5EventOutbox.publish({ type: 'nope.event', producer: 'tester', partitionKey: 'p1', payload: {} }), (e) => e.code === 'invalid_event');
  await assert.rejects(S.b5EventOutbox.publish({ type: 'test.thing', producer: 'job-worker', partitionKey: 'p1', payload: { id: 'x' } }), (e) => e.status === 403 && e.code === 'producer_not_authorized');
  await assert.rejects(S.b5EventOutbox.publish({ type: 'test.thing', producer: 'tester', partitionKey: '', payload: { id: 'x' } }), (e) => e.code === 'invalid_event');
  const env = S.b5EventEnvelope.build({ type: 'test.thing', producer: 'tester', partitionKey: 'p1', payload: { id: 's' } }); assert.deepEqual(S.b5EventEnvelope.validate(env), []); assert.ok(S.b5EventEnvelope.validate({ ...env, id: 'x', type: 'Bad Type', sensitivity: 'secret' }).length >= 3);
  const sig = S.b5EventProducerAuth.sign(env); assert.equal(S.b5EventProducerAuth.verify(env, sig), true); assert.equal(S.b5EventProducerAuth.verify({ ...env, payload: { id: 'tampered' } }, sig), false); assert.equal(S.b5EventProducerAuth.verify({ ...env, producer: 'other' }, sig), false);
  await assert.rejects(S.b5EventOutbox.publish({ type: 'test.thing', producer: 'tester', partitionKey: 'p9', payload: { id: 'x' }, signature: 'f'.repeat(64) }), (e) => e.code === 'bad_event_signature');
  const before = await cnt(t, 'SELECT COUNT(*) AS n FROM b5_events');
  await assert.rejects(t.ctx.db.tx(async () => { await pub('rolled-back', 'p7'); throw new Error('state change failed'); }), /state change failed/); assert.equal(await cnt(t, 'SELECT COUNT(*) AS n FROM b5_events'), before, 'no event without its state change');
  await t.ctx.db.tx(async () => { await pub('committed', 'p7'); }); assert.equal(await cnt(t, 'SELECT COUNT(*) AS n FROM b5_events'), before + 1);
  const r = await t.api('GET', `/v1/admin/events/${(await t.ctx.db.query("SELECT id FROM b5_events WHERE partition_key='p7'")).rows[0].id}`, { token: tok }); assert.equal(r.status, 200); assert.equal(r.body.event.producer, 'tester'); assert.equal(r.body.event.sensitivity, 'internal'); assert.equal(r.body.deliveries[0].consumer, 'test-consumer');
  assert.equal((await t.api('GET', '/v1/admin/events/schemas', { token: tok })).body.schemas.some((s) => s.type === 'session.submitted'), true); assert.equal((await t.api('GET', '/v1/admin/events/consumers', { token: t.jwt('inv', 'invigilator', mfa) })).status, 403);
});

test('delivery: acknowledged only after the consumer succeeds (its effects roll back on failure), in order per partition, retried with backoff, duplicates ignored, poison events parked without blocking (PRO-B5-EVT-003, EVT-004, EVT-007, EVT-008, EVT-009, EVT-011)', async (x) => {
  let mode = 'ok'; const log = [];
  const { t, S, pub } = await bus(x, { handler: async (ev) => { if (ev.payload.id === 'bad' && mode === 'fail') { await t.ctx.db.query("INSERT INTO b5_check_runs (id,kind,ok,findings,run_by,at) VALUES ($1,'effect',1,'[]','t','2026-01-01T00:00:00Z')", ['fx-' + log.length]); throw new Error('consumer broke'); } if (ev.payload.id === 'poison') { const e = new Error('cannot ever work'); e.permanent = true; throw e; } log.push(ev.payload.id); } });
  await pub('bad', 'pA'); await pub('after-bad', 'pA'); await pub('other', 'pB'); mode = 'fail'; let r = await S.b5EventDelivery.dispatchDue();
  assert.deepEqual(log, ['other'], 'the failing event holds back only its own partition'); assert.equal(r.retried, 1); assert.equal(r.blockedByOrder, 1); assert.equal(r.delivered, 1);
  assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM b5_check_runs WHERE kind='effect'"), 0, "the consumer's partial effects were rolled back");
  const d = (await t.ctx.db.query("SELECT status, attempts, last_error, next_attempt_at FROM b5_event_deliveries d JOIN b5_events e ON e.id=d.event_id WHERE e.partition_key='pA' AND e.seq=1")).rows[0]; assert.equal(d.status, 'pending'); assert.equal(Number(d.attempts), 1); assert.match(d.last_error, /consumer broke/); assert.ok(d.next_attempt_at > new Date(t.clock.now()).toISOString());
  assert.deepEqual((await S.b5EventDelivery.dispatchDue()).delivered, 0, 'not before the backoff'); mode = 'ok'; t.clock.advance(3000); r = await S.b5EventDelivery.dispatchDue(); assert.equal(r.delivered, 2, 'once the earlier event succeeds the held-back one follows in the same pass'); t.clock.advance(1000); await S.b5EventDelivery.dispatchDue(); assert.deepEqual(log, ['other', 'bad', 'after-bad'], 'order within the partition is preserved across the retry');
  assert.equal(await cnt(t, 'SELECT COUNT(*) AS n FROM b5_event_inbox'), 3);
  // duplicate delivery
  const ev = (await t.ctx.db.query("SELECT d.event_id FROM b5_event_deliveries d JOIN b5_events e ON e.id=d.event_id WHERE e.partition_key='pB'")).rows[0].event_id; await t.ctx.db.query("UPDATE b5_event_deliveries SET status='pending', started_at=NULL WHERE event_id=$1", [ev]);
  r = await S.b5EventDelivery.dispatchDue(); assert.equal(r.duplicate, 1); assert.equal(log.filter((i) => i === 'other').length, 1, 'the handler did not run twice'); assert.ok(S.b5EventMetrics.snapshot().deduplicated >= 1);
  // retry budget then poison; the next event of the partition is delivered
  mode = 'fail'; log.length = 0; await pub('bad', 'pC'); await pub('behind-poison', 'pC'); for (let i = 0; i < 6; i++) { t.clock.advance(400000); await S.b5EventDelivery.dispatchDue(); }
  const dead = (await t.ctx.db.query("SELECT d.status, d.attempts FROM b5_event_deliveries d JOIN b5_events e ON e.id=d.event_id WHERE e.partition_key='pC' AND e.seq=1")).rows[0]; assert.equal(dead.status, 'dead'); assert.equal(Number(dead.attempts), 5);
  assert.deepEqual(log, ['behind-poison'], 'a dead event does not block the partition'); assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM ops_alerts WHERE kind='event_poison'"), 1);
  await pub('poison', 'pD'); await S.b5EventDelivery.dispatchDue(); assert.equal((await t.ctx.db.query("SELECT d.attempts, d.status FROM b5_event_deliveries d JOIN b5_events e ON e.id=d.event_id WHERE e.partition_key='pD'")).rows[0].status, 'dead', 'a permanent failure is parked at once');
  const dl = await t.api('GET', '/v1/admin/events/dead', { token: admin(t) }); assert.equal(dl.body.items.length, 2); assert.ok(dl.body.items.every((i) => i.consumer === 'test-consumer'));
  assert.deepEqual(S.b5EventRetry.nextAttemptAt(5, new Error('x')), null); assert.equal(S.b5EventRetry.nextAttemptAt(1, Object.assign(new Error('x'), { permanent: true })), null); assert.ok(S.b5EventRetry.nextAttemptAt(2, new Error('x')));
  const m = S.b5EventMetrics.snapshot(); assert.ok(m.published >= 6 && m.delivered >= 4 && m.retried >= 1 && m.dead >= 2); assert.ok(m.latencyMs.samples >= 4);
});

test('authorisation boundaries: a consumer without clearance never receives restricted events; raising clearance is audited and admin-only (PRO-B5-EVT-018)', async (x) => {
  const { t, S, seen } = await bus(x, { types: ['test.thing', 'test.secret'], clearance: 'internal' });
  const r1 = await S.b5EventOutbox.publish({ type: 'test.secret', producer: 'tester', partitionKey: 's1', payload: { id: 'a' } }); assert.deepEqual(r1.consumers, [], 'no delivery row is even created');
  await S.b5EventOutbox.publish({ type: 'test.thing', producer: 'tester', partitionKey: 's1', payload: { id: 'b' } }); await S.b5EventDelivery.dispatchDue(); assert.deepEqual(seen.map((e) => e.payload.id), ['b']);
  const tok = admin(t); assert.equal((await t.api('PUT', '/v1/admin/events/consumers/test-consumer/clearance', { token: t.jwt('inv', 'invigilator', mfa), body: { maxSensitivity: 'restricted' } })).status, 403);
  assert.equal((await t.api('PUT', '/v1/admin/events/consumers/test-consumer/clearance', { token: tok, body: { maxSensitivity: 'top' } })).status, 400); assert.equal((await t.api('PUT', '/v1/admin/events/consumers/test-consumer/clearance', { token: tok, body: { maxSensitivity: 'restricted' } })).status, 200);
  const r2 = await S.b5EventOutbox.publish({ type: 'test.secret', producer: 'tester', partitionKey: 's1', payload: { id: 'c' } }); assert.deepEqual(r2.consumers, ['test-consumer']); await S.b5EventDelivery.dispatchDue(); assert.deepEqual(seen.map((e) => e.payload.id), ['b', 'c']);
  assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM proctoring_audit_logs WHERE action='event.consumer.clearance'"), 1);
  await t.ctx.db.query("UPDATE b5_event_consumers SET max_sensitivity='internal' WHERE name='test-consumer'"); const r3 = await S.b5EventOutbox.publish({ type: 'test.secret', producer: 'tester', partitionKey: 's2', payload: { id: 'd' } }); assert.deepEqual(r3.consumers, []);
  await t.ctx.db.query("INSERT INTO b5_event_deliveries (event_id,consumer,partition_key,seq,status,attempts,next_attempt_at) SELECT id,'test-consumer',partition_key,seq,'pending',0,'2026-01-01T00:00:00Z' FROM b5_events WHERE partition_key='s2'");
  assert.equal((await S.b5EventDelivery.dispatchDue()).notAllowed, 1, 'clearance is re-checked at delivery time'); assert.deepEqual(seen.map((e) => e.payload.id), ['b', 'c']);
});

test('replay, lag, retention, evolution and reconciliation (PRO-B5-EVT-010, EVT-012, EVT-013, EVT-015, EVT-016, EVT-017)', async (x) => {
  const { t, S, seen, pub } = await bus(x); const tok = admin(t); const a = await pub('r1', 'q1'); await S.b5EventDelivery.dispatchDue(); assert.equal(seen.length, 1);
  assert.equal((await t.api('POST', `/v1/admin/events/${a.id}/replay`, { token: tok, body: { consumer: 'test-consumer', reason: 'short' } })).status, 400); assert.equal((await t.api('POST', `/v1/admin/events/${a.id}/replay`, { token: t.jwt('inv', 'invigilator', mfa), body: { consumer: 'test-consumer', reason: 'consumer lost its data' } })).status, 403);
  assert.equal((await t.api('POST', `/v1/admin/events/${a.id}/replay`, { token: tok, body: { consumer: 'nobody', reason: 'consumer lost its data' } })).status, 404);
  assert.equal((await t.api('POST', `/v1/admin/events/${a.id}/replay`, { token: tok, body: { consumer: 'test-consumer', reason: 'consumer lost its data' } })).status, 200); await S.b5EventDelivery.dispatchDue(); assert.equal(seen.length, 2, 'the replay re-applied the effect on purpose');
  assert.equal(await cnt(t, 'SELECT COUNT(*) AS n FROM b5_event_replays'), 1); assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM proctoring_audit_logs WHERE action='event.replay'"), 1);
  // lag
  await pub('lagging', 'q2'); t.clock.advance(120000); await t.ctx.db.query("UPDATE b5_event_deliveries SET next_attempt_at='2999-01-01T00:00:00Z' WHERE status='pending'"); const lag = (await t.api('GET', '/v1/admin/events/lag', { token: tok })).body.consumers.find((c) => c.consumer === 'test-consumer'); assert.equal(lag.status, 'lagging'); assert.ok(lag.oldestPendingAgeSec >= 120); assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM ops_alerts WHERE kind='event_consumer_lag'"), 1);
  // retention
  await t.ctx.db.query("UPDATE b5_event_deliveries SET next_attempt_at='2000-01-01T00:00:00Z'"); await S.b5EventDelivery.dispatchDue(); await t.ctx.db.query("UPDATE b5_event_deliveries SET status='dead' WHERE event_id=(SELECT id FROM b5_events WHERE partition_key='q2')"); await pub('fresh-pending', 'q3');
  t.clock.advance(31 * 86400000); await t.ctx.db.query("UPDATE b5_event_deliveries SET status='pending' WHERE event_id IN (SELECT id FROM b5_events WHERE partition_key='q3')"); const p1 = await S.b5EventRetention.purge(P(t)); assert.equal(p1.deleted, 1, 'delivered events past 30 days are removed; dead and pending ones are kept');
  assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM b5_events WHERE partition_key='q2'"), 1); t.clock.advance(151 * 86400000); await t.ctx.db.query("UPDATE b5_event_deliveries SET status='delivered' WHERE event_id IN (SELECT id FROM b5_events WHERE partition_key='q3')"); const p2 = await S.b5EventRetention.purge(P(t)); assert.equal(p2.deleted, 2); assert.equal(await cnt(t, 'SELECT COUNT(*) AS n FROM b5_event_deliveries'), 0, 'deliveries cascade');
  // evolution (EVT-016)
  const E = S.b5EventEvolution; const v1 = { version: 1, required: { id: 'string' }, optional: { n: 'number' }, sensitivity: 'internal' };
  assert.equal(E.evolve('test.thing', { ...v1, optional: { n: 'number', note: 'string' } }).ok, true); assert.deepEqual(E.evolve('test.thing', { ...v1, required: { id: 'string', must: 'string' } }).problems, ['new required field must breaks old producers']);
  assert.ok(E.evolve('test.thing', { ...v1, required: { id: 'number' } }).problems.some((p) => /changed type/.test(p))); assert.ok(E.evolve('test.thing', { version: 1, required: {}, optional: {}, sensitivity: 'internal' }).problems.some((p) => /removed/.test(p)));
  assert.ok(E.evolve('test.thing', { ...v1, version: 2 }).problems[0].includes('no upcaster')); assert.equal(E.evolve('test.thing', { ...v1, version: 0 }).ok, false);
  const old = await pub('evolving', 'q4', { n: 7 }); E.addUpcaster('test.thing', 1, (p) => ({ ...p, id: p.id, count: p.n })); assert.equal(E.evolve('test.thing', { version: 2, required: { id: 'string' }, optional: { count: 'number' }, sensitivity: 'internal' }).ok, true);
  seen.length = 0; await S.b5EventDelivery.dispatchDue(); assert.equal(seen[0].payload.count, 7, 'an old stored event is upcast before the consumer sees it'); assert.equal(seen[0].schemaVersion, 1); assert.equal(old.seq, 1);
  assert.deepEqual(S.b5EventSchemas.validate('test.thing', 3, { id: 'x' }), ['schema version 3 is newer than supported 2']);
});

test('reconciliation and the real publishers: submission, evidence seal and incident events are published with their state change and missing ones are found and repaired (PRO-B5-EVT-015, EVT-002)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const tok = admin(t); await seedExam(t); const c = await startCandidate(t);
  const data = Buffer.from('{"z":1}'); const eid = (await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: data.length })).body.id; await c.live('PUT', `/v1/live/evidence/${eid}?offset=0`, null, { rawBody: data }); await c.live('POST', `/v1/live/evidence/${eid}/seal`, {});
  assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM b5_events WHERE type='evidence.sealed' AND partition_key=$1", [`session:${c.sid}`]), 1);
  const sup = t.jwt('sup1', 'supervisor', mfa); const ev = (await t.ctx.record(c.sid, { type: 'integrity_failure', payload: { check: 'test' } })).id;
  const inc = await t.api('POST', '/v1/incidents', { token: sup, body: { sessionId: c.sid, summary: 'Integrity check failed once during the exam', eventIds: [ev] } }); assert.equal(inc.status, 200, JSON.stringify(inc.body));
  const ie = (await t.ctx.db.query("SELECT sensitivity, payload FROM b5_events WHERE type='incident.opened'")).rows; assert.equal(ie.length, 1); assert.equal(ie[0].sensitivity, 'restricted'); assert.equal(JSON.parse(ie[0].payload).incidentId, inc.body.id);
  assert.equal((await c.live('POST', '/v1/live/submit', {})).status, 200);
  const se = (await t.ctx.db.query("SELECT payload FROM b5_events WHERE type='session.submitted'")).rows; assert.equal(se.length, 1); const pl = JSON.parse(se[0].payload); assert.equal(pl.sessionId, c.sid); assert.ok(pl.receipt);
  let rec = (await t.api('POST', '/v1/admin/events/reconcile', { token: tok, body: {} })).body; assert.deepEqual(rec.missingEvents, []);
  await t.ctx.db.query("DELETE FROM b5_events WHERE type='session.submitted'"); rec = (await t.api('POST', '/v1/admin/events/reconcile', { token: tok, body: {} })).body; assert.deepEqual(rec.missingEvents, [{ type: 'session.submitted', ref: c.sid }]); assert.equal(rec.repaired, 0);
  rec = (await t.api('POST', '/v1/admin/events/reconcile', { token: tok, body: { repair: true } })).body; assert.equal(rec.repaired, 1); assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM b5_events WHERE type='session.submitted' AND producer='reconciler'"), 1);
  assert.deepEqual((await t.api('POST', '/v1/admin/events/reconcile', { token: tok, body: {} })).body.missingEvents, []); assert.equal((await t.api('POST', '/v1/admin/events/reconcile', { token: t.jwt('inv', 'invigilator', mfa), body: {} })).status, 403);
});

const P = () => ({ userRef: 'adm1', roles: ['admin'], inst: 'measur', mfa: true });
