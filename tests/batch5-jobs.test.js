import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boot, seedExam, startCandidate } from './helpers.js';
import { registerHandler, JobCancelled } from '../src/services/b5/_util.js';
import { backupEvidence } from '../src/lib/backup.js';

const mfa = { amr: ['mfa'] };
const admin = (t, sub = 'adm1') => t.jwt(sub, 'admin', mfa);
const P = (userRef, role = 'admin') => ({ userRef, roles: [role], inst: 'measur', mfa: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const job = async (t, id) => (await t.ctx.db.query('SELECT * FROM b5_jobs WHERE id=$1', [id])).rows[0];
const drain = async (t, n = 20) => { for (let i = 0; i < n; i++) { const r = await t.ctx.svc.b5JobQueue.runOnce({ worker: 'w-test' }); if (!r.claimed) break; } };

test('durable queue: jobs are persisted, run by priority, one per type at a time, wait for prerequisites, and are never duplicated by an idempotency key (PRO-B5-JOB-001, JOB-003, JOB-009, JOB-010, JOB-021, JOB-022)', async (x) => {
  const t = await boot(); x.after(t.close); const Q = t.ctx.svc.b5JobQueue; const order = []; let running = 0; let maxRunning = 0;
  registerHandler(t.ctx, { type: 'test.echo', concurrency: 1, fn: async (p) => { running++; maxRunning = Math.max(maxRunning, running); await sleep(5); order.push(p.n); running--; return { n: p.n }; } });
  const sys = P('a'); const low = await Q.enqueue(sys, { type: 'test.echo', payload: { n: 'low' }, priority: 'low' }); const hi = await Q.enqueue(sys, { type: 'test.echo', payload: { n: 'high' }, priority: 'high' }); const crit = await Q.enqueue(sys, { type: 'test.echo', payload: { n: 'critical' }, priority: 'critical' });
  assert.equal((await job(t, low.id)).status, 'queued', 'persisted before anything runs');
  await drain(t); assert.deepEqual(order, ['critical', 'high', 'low']); assert.equal(maxRunning, 1); assert.equal((await job(t, crit.id)).status, 'succeeded'); assert.equal(Number((await job(t, crit.id)).progress), 100);
  const a = await Q.enqueue(sys, { type: 'test.echo', payload: { n: 'k' }, idempotencyKey: 'once-1' }); const b = await Q.enqueue(sys, { type: 'test.echo', payload: { n: 'k2' }, idempotencyKey: 'once-1' }); assert.equal(b.duplicate, true); assert.equal(b.id, a.id);
  const [r1, r2] = await Promise.all([Q.enqueue(sys, { type: 'test.echo', idempotencyKey: 'race' }), Q.enqueue(sys, { type: 'test.echo', idempotencyKey: 'race' })]); assert.equal(r1.id, r2.id); assert.equal(Number((await t.ctx.db.query("SELECT COUNT(*) AS n FROM b5_jobs WHERE idempotency_key='race'")).rows[0].n), 1);
  await assert.rejects(Q.enqueue(sys, { type: 'no.such' }), (e) => e.code === 'unknown_job_type'); await assert.rejects(Q.enqueue(sys, { type: 'test.echo', priority: 99 }), /priority/);
  // prerequisites
  await drain(t); order.length = 0; const first = await Q.enqueue(sys, { type: 'test.echo', payload: { n: 'first' }, runAfter: new Date(t.clock.now() + 60000).toISOString() }); const second = await Q.enqueue(sys, { type: 'test.echo', payload: { n: 'second' }, priority: 'critical', dependsOn: [first.id] });
  await drain(t); assert.deepEqual(order, [], 'neither runs: the prerequisite is not due and the dependent waits for it'); t.clock.advance(61000); await drain(t); assert.deepEqual(order, ['first', 'second']);
  await assert.rejects(Q.enqueue(sys, { type: 'test.echo', dependsOn: ['does-not-exist'] }), (e) => e.code === 'bad_dependency');
  registerHandler(t.ctx, { type: 'test.boom', maxAttempts: 1, fn: async () => { throw new Error('x'); } }); const boom = await Q.enqueue(sys, { type: 'test.boom' }); const child = await Q.enqueue(sys, { type: 'test.echo', dependsOn: [boom.id] }); await drain(t);
  assert.equal((await job(t, boom.id)).status, 'dead'); assert.equal((await job(t, child.id)).status, 'blocked'); assert.match((await job(t, child.id)).last_error, /dead/);
  // capacity / backpressure
  t.ctx.config.b5.queueMaxQueued = 10; registerHandler(t.ctx, { type: 'test.crit', sessionCritical: true, fn: async () => 1 }); registerHandler(t.ctx, { type: 'test.defer', fn: async () => 1 });
  await t.ctx.db.query("DELETE FROM b5_jobs WHERE status IN ('queued','blocked')"); for (let i = 0; i < 10; i++) await Q.enqueue(sys, { type: 'test.defer', payload: { i } });
  await assert.rejects(Q.enqueue(sys, { type: 'test.defer' }), (e) => e.status === 503 && e.code === 'queue_full'); assert.equal((await Q.enqueue(sys, { type: 'test.crit', priority: 'deferred' })).priority, 3, 'session-critical work is never starved or deprioritised');
  const cap = await t.ctx.svc.b5JobCapacity.stats(); assert.ok(cap.total >= 10 && cap.utilisation >= 100);
});

test('retries, dead letters, timeouts, progress and execution audit (PRO-B5-JOB-004, JOB-005, JOB-008, JOB-011, JOB-014)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const Q = S.b5JobQueue; const sys = P('a'); let calls = 0;
  registerHandler(t.ctx, { type: 'test.flaky', maxAttempts: 3, retryBaseMs: 1000, fn: async () => { calls++; throw new Error(`bad ${calls}`); } });
  const pol = S.b5JobRetry.policyFor('test.flaky'); const b1 = S.b5JobRetry.backoffMs('j', 1, pol); const b2 = S.b5JobRetry.backoffMs('j', 2, pol); assert.ok(b2 > b1); assert.equal(S.b5JobRetry.backoffMs('j', 1, pol), b1, 'deterministic'); assert.ok(S.b5JobRetry.backoffMs('j', 40, pol) <= pol.capMs);
  const j = await Q.enqueue(sys, { type: 'test.flaky' }); await Q.runOnce({ worker: 'w1' }); let row = await job(t, j.id); assert.equal(row.status, 'queued'); assert.equal(Number(row.attempts), 1); assert.ok(row.run_after > new Date(t.clock.now()).toISOString());
  assert.equal((await Q.runOnce({ worker: 'w1' })).claimed, 0, 'not retried before its backoff has elapsed'); t.clock.advance(5000); await Q.runOnce({ worker: 'w1' }); t.clock.advance(60000); await Q.runOnce({ worker: 'w1' });
  row = await job(t, j.id); assert.equal(row.status, 'dead'); assert.equal(calls, 3); assert.equal(Number(row.attempts), 3);
  const log = await S.b5JobAudit.history(j.id); assert.equal(log.length, 3); assert.ok(log.every((a) => a.outcome === 'failed' && a.worker === 'w1')); assert.match(log[2].error, /bad 3/);
  assert.equal(Number((await t.ctx.db.query("SELECT COUNT(*) AS n FROM ops_alerts WHERE kind='job_dead'")).rows[0].n), 1);
  const ev = (await t.ctx.db.query("SELECT type, payload FROM b5_events WHERE type='job.dead'")).rows; assert.equal(ev.length, 1); assert.ok(!ev[0].payload.includes('bad 3'), 'events carry ids, not error text');
  assert.equal((await S.b5JobDeadLetter.list({ limit: 10, offset: 0 })).length, 1);
  let sawAbort = false; registerHandler(t.ctx, { type: 'test.hang', timeoutMs: 40, maxAttempts: 1, fn: async (_p, api) => { await new Promise((r) => { api.signal.addEventListener('abort', () => { sawAbort = true; r(); }); }); } });
  const h = await Q.enqueue(sys, { type: 'test.hang' }); const out = await Q.runOnce({ worker: 'w1' }); assert.deepEqual(out.outcomes, ['timeout']); assert.equal(sawAbort, true); assert.equal((await job(t, h.id)).status, 'dead'); assert.equal((await S.b5JobAudit.history(h.id))[0].outcome, 'timeout');
  let seen; registerHandler(t.ctx, { type: 'test.prog', fn: async (_p, api) => { await api.progress(50, 'half'); await api.progress(20, 'backwards?'); seen = Number((await job(t, api.jobId)).progress); await api.progress(150); return 'done'; } });
  const pr = await Q.enqueue(sys, { type: 'test.prog' }); await Q.runOnce({}); assert.equal(seen, 50, 'progress never goes backwards'); row = await job(t, pr.id); assert.equal(row.status, 'succeeded'); assert.equal(Number(row.progress), 100);
  const once = []; registerHandler(t.ctx, { type: 'test.effect', maxAttempts: 3, retryBaseMs: 1, fn: async (_p, api) => { await api.once('send-mail', async () => { once.push('mail'); }); if (once.length < 5 && (await job(t, api.jobId)).attempts < 2) throw new Error('crash after the side effect'); return 'ok'; } });
  const ef = await Q.enqueue(sys, { type: 'test.effect' }); await Q.runOnce({}); t.clock.advance(10000); await Q.runOnce({}); assert.equal((await job(t, ef.id)).status, 'succeeded'); assert.deepEqual(once, ['mail'], 'the side effect happened once despite the retry');
  const eff = await S.b5JobIdempotency.once('k', 'e1', async () => { throw new Error('effect failed'); }).catch((e) => e.message); assert.equal(eff, 'effect failed'); assert.equal((await S.b5JobIdempotency.once('k', 'e1', async () => 'second try')).value, 'second try', 'a failed effect may be retried');
});

test('leases, shutdown recovery, cancellation, replay authorisation and stuck-job detection (PRO-B5-JOB-006, JOB-007, JOB-012, JOB-013, JOB-020)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const Q = S.b5JobQueue; const sys = P('a'); const tok = admin(t); let ran = 0;
  registerHandler(t.ctx, { type: 'test.work', timeoutMs: 1000, expectedMs: 1000, maxAttempts: 2, fn: async () => { ran++; return 1; } });
  const j1 = await Q.enqueue(sys, { type: 'test.work' }); const [c1] = await Q.claim('crashing-worker'); assert.equal(c1.id, j1.id); assert.equal((await job(t, j1.id)).status, 'running');
  assert.deepEqual(await S.b5JobLeases.reapExpired(), { requeued: 0, dead: 0 }, 'a live lease is respected'); assert.equal(await S.b5JobLeases.renew(j1.id, 'someone-else'), false); assert.equal(await S.b5JobLeases.renew(j1.id, 'crashing-worker', 5000), true);
  t.clock.advance(60000); assert.deepEqual(await S.b5JobLeases.reapExpired(), { requeued: 1, dead: 0 }); assert.equal((await S.b5JobAudit.history(j1.id))[0].outcome, 'abandoned'); await Q.runOnce({}); assert.equal((await job(t, j1.id)).status, 'succeeded'); assert.equal(ran, 1);
  const j2 = await Q.enqueue(sys, { type: 'test.work' }); await Q.claim('w'); t.clock.advance(60000); await S.b5JobLeases.reapExpired(); await Q.claim('w'); t.clock.advance(60000); assert.deepEqual(await S.b5JobLeases.reapExpired(), { requeued: 0, dead: 1 }); assert.equal((await job(t, j2.id)).status, 'dead', 'abandoned too often → dead-letter queue');
  const j3 = await Q.enqueue(sys, { type: 'test.work' }); await Q.claim('shutting-down'); assert.ok(S.b5ShutdownCleanup.list().includes('release-job-leases'));
  assert.deepEqual(await S.b5JobShutdownRecovery.release('shutting-down'), { released: 1 }); row: { const r = await job(t, j3.id); assert.equal(r.status, 'queued'); assert.equal(Number(r.attempts), 0, 'a shutdown does not consume an attempt'); assert.equal(r.lease_owner, null); }
  // cancellation
  const q1 = await Q.enqueue(sys, { type: 'test.work', runAfter: new Date(t.clock.now() + 3600000).toISOString() }); await assert.rejects(S.b5JobCancel.cancel(sys, q1.id, 'no'), /reason/);
  assert.deepEqual(await S.b5JobCancel.cancel(sys, q1.id, 'not needed any more'), { status: 'cancelled' }); await assert.rejects(S.b5JobCancel.cancel(sys, q1.id, 'again please'), (e) => e.code === 'not_cancellable');
  registerHandler(t.ctx, { type: 'test.coop', timeoutMs: 5000, fn: async (_p, api) => { for (let i = 0; i < 200; i++) { if (await api.cancelled()) throw new JobCancelled(); await sleep(10); } return 'finished'; } });
  const co = await Q.enqueue(sys, { type: 'test.coop' }); const running = Q.runOnce({ worker: 'w' }); await sleep(60); assert.deepEqual(await S.b5JobCancel.cancel(sys, co.id, 'operator asked to stop'), { status: 'cancel_requested' }); await running;
  assert.equal((await job(t, co.id)).status, 'cancelled'); assert.equal((await S.b5JobAudit.history(co.id))[0].outcome, 'cancelled');
  assert.equal((await t.api('POST', `/v1/admin/jobs/${co.id}/cancel`, { token: t.jwt('inv', 'invigilator', mfa), body: { reason: 'long enough reason' } })).status, 403);
  // replay
  const rep = await t.api('POST', `/v1/admin/jobs/${j2.id}/replay`, { token: tok, body: { reason: 'too short' } }); assert.equal(rep.status, 400);
  const ok = await t.api('POST', `/v1/admin/jobs/${j2.id}/replay`, { token: tok, body: { reason: 'dependency was fixed, rerunning' } }); assert.equal(ok.status, 200); assert.equal(ok.body.status, 'requeued'); assert.equal((await job(t, j2.id)).status, 'queued');
  assert.equal((await t.api('POST', `/v1/admin/jobs/${j2.id}/replay`, { token: tok, body: { reason: 'cannot replay a queued job' } })).status, 409);
  const ret = await Q.enqueue(sys, { type: 'retention.sweep' }); await t.ctx.db.query("UPDATE b5_jobs SET status='dead' WHERE id=$1", [ret.id]);
  const req = await t.api('POST', `/v1/admin/jobs/${ret.id}/replay`, { token: tok, body: { reason: 'sweep failed on a transient error' } }); assert.equal(req.body.status, 'awaiting_approval'); assert.equal((await job(t, ret.id)).status, 'dead');
  const self = await t.api('POST', `/v1/admin/job-replays/${req.body.requestId}/approve`, { token: tok }); assert.equal(self.status, 403); assert.equal(self.body.error.code, 'self_approval');
  const appr = await t.api('POST', `/v1/admin/job-replays/${req.body.requestId}/approve`, { token: admin(t, 'adm2') }); assert.equal(appr.status, 200); assert.equal((await job(t, ret.id)).status, 'queued');
  assert.equal((await t.api('POST', `/v1/admin/job-replays/${req.body.requestId}/approve`, { token: admin(t, 'adm3') })).status, 409);
  assert.ok(Number((await t.ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_audit_logs WHERE action LIKE 'job.replay%'")).rows[0].n) >= 3);
  // stuck
  await t.ctx.db.query("DELETE FROM b5_jobs WHERE status IN ('queued','dead')"); const sj = await Q.enqueue(sys, { type: 'test.work' }); await Q.claim('slow'); const wj = await Q.enqueue(sys, { type: 'test.work', runAfter: new Date(t.clock.now() + 1000).toISOString() });
  t.clock.advance(20 * 60000); const st = (await t.api('GET', '/v1/admin/jobs/stuck', { token: tok })).body.stuck; assert.ok(st.some((s) => s.id === sj.id && s.kind === 'running_too_long')); assert.ok(st.some((s) => s.id === wj.id && s.kind === 'waiting_too_long'));
  assert.ok(Number((await t.ctx.db.query("SELECT COUNT(*) AS n FROM ops_alerts WHERE kind='job_stuck'")).rows[0].n) >= 2);
});

test('schedules and built-in jobs: slots are enqueued once even with concurrent ticks; evidence reconciliation, expired-session cleanup, retention and backup verification do real work (PRO-B5-JOB-002, JOB-015, JOB-016, JOB-018, JOB-019)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; let tok = admin(t); await S.b5JobSchedules.ensureDefaults();
  let sch = (await t.api('GET', '/v1/admin/job-schedules', { token: tok })).body.schedules; assert.deepEqual(sch.map((s) => s.name).sort(), ['backup-verify', 'evidence-abuse-scan', 'evidence-reconcile', 'latency-rollup', 'media-cleanup', 'notification-retry', 'resource-sample', 'retention', 'session-cleanup', 'tls-check'] /* Batch 6 added five default schedules */);
  await S.b5JobSchedules.ensureDefaults(); assert.equal((await S.b5JobSchedules.inspect()).length, 10, 'defaults are created once');
  await Promise.all([S.b5JobSchedules.tick(), S.b5JobSchedules.tick()]); assert.equal(Number((await t.ctx.db.query("SELECT COUNT(*) AS n FROM b5_jobs WHERE idempotency_key LIKE 'sched:%'")).rows[0].n), 10, 'exactly one job per schedule slot');
  assert.deepEqual(await S.b5JobSchedules.tick(), [], 'not due again yet'); t.clock.advance(3600000 * 7); assert.equal((await S.b5JobSchedules.tick()).length, 9, 'a long gap yields one catch-up run per schedule, not a backlog');
  tok = admin(t); assert.equal((await t.api('PUT', '/v1/admin/job-schedules/retention', { token: tok, body: { jobType: 'retention.sweep', everyMs: 10 } })).status, 400); assert.equal((await t.api('PUT', '/v1/admin/job-schedules/custom-x', { token: tok, body: { jobType: 'nope', everyMs: 60000 } })).status, 400);
  assert.equal((await t.api('PUT', '/v1/admin/job-schedules/retention', { token: tok, body: { jobType: 'retention.sweep', everyMs: 7200000, enabled: false } })).status, 200); assert.equal((await S.b5JobSchedules.inspect()).find((s) => s.name === 'retention').enabled, false);
  await t.ctx.db.query("DELETE FROM b5_jobs");
  // evidence reconciliation (JOB-016)
  await seedExam(t); const c = await startCandidate(t); const data = Buffer.from('{"k":1}'); let r = await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: data.length }); const sealed = r.body.id;
  await c.live('PUT', `/v1/live/evidence/${sealed}?offset=0`, null, { rawBody: data }); assert.equal((await c.live('POST', `/v1/live/evidence/${sealed}/seal`, {})).status, 200);
  const stale = (await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: 10 })).body.id; t.clock.advance(2 * 3600000);
  fs.rmSync(t.ctx.config.evidenceDir, { recursive: true, force: true }); fs.mkdirSync(t.ctx.config.evidenceDir);
  const ej = await S.b5JobQueue.enqueue(P('a'), { type: 'evidence.reconcile' }); await S.b5JobQueue.runOnce({}); let res = JSON.parse((await job(t, ej.id)).result);
  assert.ok(res.missingFiles >= 1); assert.equal(res.incompleteUploads, 1); assert.deepEqual(res.incompleteUploadIds, [stale]); assert.equal(Number((await t.ctx.db.query("SELECT COUNT(*) AS n FROM ops_alerts WHERE kind='evidence_reconciliation'")).rows[0].n), 1);
  // expired session cleanup (JOB-018): finalises overdue sessions and never touches a final state
  const sid = c.sid || (await t.ctx.db.query("SELECT id FROM proctoring_sessions WHERE state='active'")).rows[0].id; t.clock.advance(3 * 3600000);
  const cj = await S.b5JobQueue.enqueue(P('a'), { type: 'session.cleanup', payload: { graceMs: 0 } }); await S.b5JobQueue.runOnce({}); res = JSON.parse((await job(t, cj.id)).result); assert.equal(res.finalised, 1);
  const after = (await t.ctx.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [sid])).rows[0].state; assert.ok(['submitted', 'closed'].includes(after), after); const rc = (await t.ctx.db.query('SELECT reason FROM proctoring_submissions WHERE session_id=$1', [sid])).rows[0]; assert.equal(rc.reason, 'deadline');
  const cj2 = await S.b5JobQueue.enqueue(P('a'), { type: 'session.cleanup', payload: { graceMs: 0 } }); await S.b5JobQueue.runOnce({}); res = JSON.parse((await job(t, cj2.id)).result); assert.equal(res.finalised, 0); assert.equal((await t.ctx.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [sid])).rows[0].state, after, 'a final state is never overwritten');
  // retention (JOB-015)
  const rj = await S.b5JobQueue.enqueue(P('a'), { type: 'retention.sweep' }); await S.b5JobQueue.runOnce({}); assert.equal((await job(t, rj.id)).status, 'succeeded'); assert.equal(S.b5JobRetention.type, 'retention.sweep');
  // backup verification (JOB-019)
  const bj = async () => { const j = await S.b5JobQueue.enqueue(P('a'), { type: 'backup.verify', idempotencyKey: `bv-${Math.random()}` }); await S.b5JobQueue.runOnce({}); return JSON.parse((await job(t, j.id)).result); };
  res = await bj(); assert.equal(res.ok, false); assert.match(res.reason, /not configured/);
  fs.mkdirSync(path.join(t.ctx.config.evidenceDir, 'x'), { recursive: true }); fs.writeFileSync(path.join(t.ctx.config.evidenceDir, 'x', 'f.bin'), 'data'); const out = fs.mkdtempSync(path.join(os.tmpdir(), 'bk-')); backupEvidence(t.ctx.config.evidenceDir, out, { now: () => new Date(t.clock.now()) });
  t.ctx.config.b5.backupDir = out; res = await bj(); assert.equal(res.ok, true); assert.ok(res.fileCount >= 1);
  fs.appendFileSync(path.join(out, 'evidence', 'x', 'f.bin'), 'tamper'); res = await bj(); assert.equal(res.ok, false); assert.ok(res.problems.length >= 1);
  fs.writeFileSync(path.join(out, 'evidence', 'x', 'f.bin'), 'data'); t.clock.advance(30 * 3600000); res = await bj(); assert.equal(res.ok, false); assert.equal(res.stale, true);
  assert.ok(Number((await t.ctx.db.query("SELECT COUNT(*) AS n FROM ops_alerts WHERE kind='backup_verification'")).rows[0].n) >= 1);
});
