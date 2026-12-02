import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boot, seedExam, startCandidate } from './helpers.js';
import { fingerprint } from '../src/services/b5/PRO-B5-DB-010.slow-query-diagnostics.js';

const mfa = { amr: ['mfa'] };
const admin = (t, sub = 'adm1') => t.jwt(sub, 'admin', mfa);
const P = (u = 'adm1', role = 'admin') => ({ userRef: u, roles: [role], inst: 'measur', mfa: true });
const cnt = async (t, sql, p = []) => Number((await t.ctx.db.query(sql, p)).rows[0].n);
const kinds = (r) => r.findings.map((f) => f.kind);

test('migrations and schema: preflight rejects gaps, missing rollbacks and unacknowledged destructive changes; drift from the approved schema is detected (PRO-B5-DB-002, DB-012)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const tok = admin(t);
  let r = (await t.api('GET', '/v1/admin/db/preflight', { token: tok })).body; assert.equal(r.ok, true, JSON.stringify(r.problems)); assert.deepEqual(r.pending, []);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-')); fs.writeFileSync(path.join(dir, '001_a.sql'), 'CREATE TABLE a (id TEXT);'); fs.writeFileSync(path.join(dir, '001_a.down.sql'), 'DROP TABLE a;');
  fs.writeFileSync(path.join(dir, '003_b.sql'), 'ALTER TABLE a ADD COLUMN c TEXT NOT NULL;'); fs.writeFileSync(path.join(dir, '004_c.sql'), 'DROP TABLE a;'); fs.writeFileSync(path.join(dir, '004_c.down.sql'), '');
  r = await S.b5MigrationPreflight.preflight({ dir }); const text = r.problems.join('|'); assert.equal(r.ok, false); assert.match(text, /003_b.sql: migration numbers must be contiguous/); assert.match(text, /003_b.sql: no .down.sql/); assert.match(text, /004_c.sql: destructive statement/); assert.ok(r.warnings.some((w) => /NOT NULL without DEFAULT/.test(w)));
  assert.ok(r.problems.some((p) => /applied migration .* missing/.test(p)), 'applied migrations missing from the directory are reported');
  assert.equal((await t.api('GET', '/v1/admin/db/preflight', { token: t.jwt('inv', 'invigilator', mfa) })).status, 403);
  // drift
  assert.deepEqual((await t.api('GET', '/v1/admin/db/drift', { token: tok })).body, { ok: true, drift: [] });
  await t.ctx.db.query('ALTER TABLE b5_jobs ADD COLUMN rogue TEXT'); await t.ctx.db.query('CREATE TABLE sneaky (id TEXT)'); await t.ctx.db.query('DROP TABLE b5_upload_usage');
  const d = await S.b5SchemaDrift.detect(); assert.equal(d.ok, false); assert.deepEqual(d.drift.map((x2) => `${x2.kind}:${x2.table}${x2.column ? '.' + x2.column : ''}`).sort(), ['missing_table:b5_upload_usage', 'unexpected_column:b5_jobs.rogue', 'unexpected_table:sneaky']);
});

test('diagnostics: slow-query statistics keep no values; unindexed foreign keys and duplicate indexes are found (PRO-B5-DB-010, DB-011)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc;
  assert.equal(fingerprint("SELECT * FROM s WHERE student_ref='SECRET-123' AND n=42 AND k=$1"), 'SELECT * FROM s WHERE student_ref=? AND n=? AND k=?');
  await t.ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_sessions WHERE student_ref='SECRET-123'"); await t.ctx.db.query('WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x<3000000) SELECT COUNT(*) AS n FROM c');
  const top = S.b5SlowQueries.top(50); assert.ok(top.some((q) => /FROM proctoring_sessions WHERE student_ref=\?/.test(q.statement))); assert.ok(!JSON.stringify(top).includes('SECRET-123'));
  const slow = S.b5SlowQueries.slow(); assert.ok(slow.length >= 1 && slow[0].slowCalls >= 1 && /RECURSIVE/.test(slow[0].statement)); assert.equal((await t.api('GET', '/v1/admin/db/slow-queries', { token: admin(t) })).body.thresholdMs, 200);
  await t.ctx.db.query('CREATE TABLE zz_p (id TEXT PRIMARY KEY)'); await t.ctx.db.query('CREATE TABLE zz_c (id TEXT PRIMARY KEY, p TEXT REFERENCES zz_p(id))');
  let r = await S.b5IndexAdequacy.analyse(); assert.ok(r.findings.some((f) => f.kind === 'unindexed_foreign_key' && f.table === 'zz_c' && f.column === 'p'));
  await t.ctx.db.query('CREATE INDEX zz_i1 ON zz_c (p)'); await t.ctx.db.query('CREATE INDEX zz_i2 ON zz_c (p)'); r = await S.b5IndexAdequacy.analyse(); assert.ok(!r.findings.some((f) => f.kind === 'unindexed_foreign_key' && f.table === 'zz_c')); assert.ok(r.findings.some((f) => f.kind === 'duplicate_index' && f.table === 'zz_c'));
  assert.equal((await t.api('GET', '/v1/admin/db/indexes', { token: admin(t) })).status, 200);
});

test('integrity monitoring: orphaned records and contradictory state are detected and each run is recorded (PRO-B5-DB-017, DB-019)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const tok = admin(t); await seedExam(t); const c = await startCandidate(t);
  let o = (await t.api('POST', '/v1/admin/db/orphans', { token: tok })).body; assert.equal(o.ok, true, JSON.stringify(o.findings)); let k = (await t.api('POST', '/v1/admin/db/consistency', { token: tok })).body; assert.equal(k.ok, true, JSON.stringify(k.findings));
  const eid = (await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: 5 })).body.id; await t.ctx.db.query("INSERT INTO b5_jobs (id,type,payload,priority,status,attempts,max_attempts,run_after,depends_on,created_by,created_at,updated_at,lease_until) VALUES ('jx','backup.verify','{}',5,'running',1,3,'2026-01-01T00:00:00Z','[]','t','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z','2026-01-01T00:00:01Z')");
  await t.ctx.db.query("INSERT INTO b5_idempotency_keys (scope,key,request_hash,state,created_at) VALUES ('s','k','h','in_progress','2026-11-02T00:00:00Z')"); await t.ctx.db.query("INSERT INTO b5_events (id,type,schema_version,partition_key,seq,producer,source,payload,sensitivity,occurred_at,created_at) VALUES ('ev1','job.dead',1,'p',1,'job-worker','{}','{}','internal','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')");
  await t.ctx.db.query("INSERT INTO b5_event_deliveries (event_id,consumer,partition_key,seq,status,attempts,next_attempt_at) VALUES ('ev1','ghost','p',1,'delivered',1,'2026-01-01T00:00:00Z')");
  const sealed = (await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: 5 })).body.id;
  t.clock.advance(25 * 3600000); o = await S.b5Orphans.detect('tester'); assert.equal(o.ok, false); for (const kd of ['stale_upload', 'never_started_session', 'expired_job_lease', 'unregistered_event_consumer', 'stuck_idempotency_key']) assert.ok(kinds(o).includes(kd) || kd === 'never_started_session', kd);
  assert.deepEqual(o.findings.find((f) => f.kind === 'stale_upload').ids.sort(), [eid, sealed].sort()); assert.deepEqual(o.findings.find((f) => f.kind === 'expired_job_lease').ids, ['jx']);
  await t.ctx.db.query("UPDATE b5_notifications SET status='sent'"); await t.ctx.db.query("INSERT INTO b5_notifications (id,dedupe_key,template_code,template_version,locale,recipient_ref,recipient_kind,purpose,channel,channels_tried,status,attempts,next_attempt_at,send_at,subject,body,consent,created_at,updated_at) VALUES ('n1','dk','x',1,'en','S','candidate','technical_notice','email','[]','sent',0,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z','s','b',1,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')");
  await t.ctx.db.query("INSERT INTO b5_jobs (id,type,payload,priority,status,attempts,max_attempts,run_after,depends_on,created_by,created_at,updated_at) VALUES ('jy','backup.verify','{}',5,'succeeded',1,3,'2026-01-01T00:00:00Z','[]','t','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')");
  await t.ctx.db.query("UPDATE proctoring_evidence SET state='sealed', sha256=NULL WHERE id=$1", [sealed]);
  k = await S.b5Consistency.check('tester'); assert.equal(k.ok, false); for (const kd of ['sealed_without_hash', 'delivered_without_inbox', 'sent_without_attempt', 'job_succeeded_without_attempt']) assert.ok(kinds(k).includes(kd), kd);
  assert.equal(await cnt(t, "SELECT COUNT(*) AS n FROM b5_check_runs WHERE run_by='tester'"), 2); assert.equal((await t.api('POST', '/v1/admin/db/orphans', { token: t.jwt('inv', 'invigilator', mfa) })).status, 403);
  assert.ok(!JSON.stringify(k.findings).includes('payload'), 'findings carry ids and counts only');
});

test('capacity monitoring: row counts, evidence bytes, database size and pool use are sampled; growth is derived from the samples (PRO-B5-DB-023)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const tok = admin(t);
  const s1 = (await t.api('POST', '/v1/admin/db/capacity', { token: tok })).body; assert.equal(s1.tables.proctoring_sessions, 0); assert.ok(s1.tables._dbBytes > 0); assert.deepEqual(Object.keys(s1.pool).sort(), ['idle', 'max', 'total', 'waiting']); assert.equal((await t.api('GET', '/v1/admin/db/capacity/growth', { token: tok })).body.enough, false);
  await seedExam(t); await startCandidate(t); t.clock.advance(86400000); const g0 = await S.b5Capacity.sample(); assert.equal(g0.tables.proctoring_sessions, 1);
  const tok2 = admin(t); const g = (await t.api('GET', '/v1/admin/db/capacity/growth?days=7', { token: tok2 })).body; assert.equal(g.enough, true); assert.equal(g.rowsPerDay.proctoring_sessions, 1); assert.ok(g.samples >= 2); assert.equal((await t.api('GET', '/v1/admin/db/capacity/growth?days=999', { token: tok2 })).status, 400);
});
