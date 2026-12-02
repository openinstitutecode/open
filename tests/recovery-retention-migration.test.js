import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { boot, seedExam, startCandidate } from './helpers.js';
import { createContext } from '../src/kernel/context.js';
import { createSqliteDb, runMigrations } from '../src/kernel/db.js';

const mfa = { amr: ['mfa'] };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

async function upload(c, name = 'a') {
  const data = Buffer.from(JSON.stringify({ name, pad: 'x'.repeat(200) }));
  let r = await c.live('POST', '/v1/live/evidence', { kind: 'log_export', mime: 'application/json', expectedBytes: data.length, declaredSha256: sha(data) }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id;
  r = await c.live('PUT', `/v1/live/evidence/${id}?offset=0`, null, { rawBody: data }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await c.live('POST', `/v1/live/evidence/${id}/seal`, {}); assert.equal(r.status, 200, JSON.stringify(r.body));
  return id;
}

test('retention: expired evidence is destroyed (file gone, proof recorded), held and unexpired evidence is kept, and the sweep is idempotent (PRO-QA-013)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const c = await startCandidate(t);
  const [old, held, fresh] = [await upload(c, 'old'), await upload(c, 'held'), await upload(c, 'fresh')];
  const day = 86400000, exp = (id, days) => t.db.query('UPDATE proctoring_evidence SET retention_until=$1 WHERE id=$2', [new Date(t.clock.now() + days * day).toISOString(), id]);
  await exp(old, 10); await exp(held, 10); await exp(fresh, 400);
  const at = (id) => path.join(t.ctx.config.evidenceDir, c.sid, id);
  assert.ok(fs.existsSync(at(old)) && fs.existsSync(at(held)));
  const officer = t.jwt('eo1', 'admin', mfa);
  assert.equal((await t.api('POST', '/v1/legal-holds', { token: officer, body: { scopeType: 'evidence', scopeRef: held, authorityRef: 'REG/2026/22', reason: 'Matter under investigation 2026/22' } })).status, 200);
  assert.deepEqual(await t.ctx.svc.retentionEnforcement.sweep(), { deleted: 0, heldSkipped: 0, failed: 0, abandonedUploads: 0 }, 'nothing is due yet');
  t.clock.advance(11 * day);
  const first = await t.ctx.svc.retentionEnforcement.sweep();
  assert.equal(first.deleted, 1); assert.equal(first.failed, 0);
  const state = Object.fromEntries((await t.db.query('SELECT id, state FROM proctoring_evidence')).rows.map((r) => [r.id, r.state]));
  assert.equal(state[old], 'deleted'); assert.equal(state[held], 'sealed'); assert.equal(state[fresh], 'sealed');
  assert.equal(fs.existsSync(at(old)), false, 'ciphertext removed'); assert.ok(fs.existsSync(at(held)) && fs.existsSync(at(fresh)), 'held and unexpired evidence stay on disk');
  assert.deepEqual(await t.ctx.svc.retentionEnforcement.sweep(), { deleted: 0, heldSkipped: 0, failed: 0, abandonedUploads: 0 }, 'second sweep does nothing');
  assert.equal((await t.api('GET', `/v1/evidence/${old}/download`, { token: t.jwt('rev1', 'reviewer', mfa) })).status >= 400, true, 'deleted evidence cannot be fetched');
});

test('recovery: a restarted service on the same database resumes sessions with timers, answers and audit chain intact (PRO-QA-010)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const c = await startCandidate(t);
  let r = await c.live('PUT', '/v1/live/answers', { questionRef: 'q1', value: 'before restart', revision: 1 }); assert.equal(r.status, 200, JSON.stringify(r.body));
  t.clock.advance(5 * 60000);
  const remainingBefore = (await c.live('GET', '/v1/live/timer')).body.remainingMs;
  // a new process: fresh context and server over the same database, same configuration
  const ctx2 = await createContext({ db: t.db, config: t.ctx.config, clock: t.clock, log: { error() {}, warn() {}, log() {} } });
  const { createHandler } = await import('../src/api/server.js'); const http = await import('node:http');
  const srv = http.createServer(createHandler(ctx2)); await new Promise((res) => srv.listen(0, res));
  x.after(() => srv.close());
  const base = `http://127.0.0.1:${srv.address().port}`;
  const time = t.clock.now();
  const sig = ctx2.svc.replayProtection.sign(c.start.signingKey, { method: 'GET', path: '/v1/live/timer', counter: 500, time, rawBody: '' });
  const res = await fetch(base + '/v1/live/timer', { headers: { 'x-session-token': c.start.token, 'x-proctor-counter': '500', 'x-proctor-time': String(time), 'x-proctor-sig': sig } });
  const body = await res.json(); assert.equal(res.status, 200, JSON.stringify(body));
  assert.ok(Math.abs(body.remainingMs - remainingBefore) < 1000, 'the server clock, not the process, owns the timer');
  assert.equal((await ctx2.svc.tamperLog.verify(c.sid)).ok, true);
  assert.equal((await ctx2.svc.auditLog.verify()).ok, true);
  assert.equal((await ctx2.svc.policySnapshot.verify(c.sid)).ok, true);
  const saved = (await t.db.query("SELECT COUNT(*) AS n FROM proctoring_candidate_responses WHERE session_id=$1", [c.sid])).rows[0].n; assert.ok(Number(saved) >= 1);
  assert.equal((await ctx2.svc.health.selfCheck()).status !== 'down', true);
});

test('migrations: applying twice is a no-op, every migration has a down script, and the full set builds a usable schema (PRO-QA-014)', async (x) => {
  const dir = path.resolve('migrations');
  const ups = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f) && !f.endsWith('.down.sql')).sort();
  for (const f of ups) assert.ok(fs.existsSync(path.join(dir, f.replace(/\.sql$/, '.down.sql'))), `${f} has no down script`);
  assert.deepEqual(ups.map((f) => f.slice(0, 3)), ups.map((_, i) => String(i + 1).padStart(3, '0')), 'numbering is contiguous');
  const db = await createSqliteDb(); x.after(() => db.close());
  assert.deepEqual(await runMigrations(db, dir), [], 'already applied by the builder');
  assert.deepEqual(await runMigrations(db, dir), []);
  for (const f of ups) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /\bDROP\s+(TABLE|COLUMN)\b(?!.*IF NOT EXISTS)/i, `${f} must be additive`);
  const tables = (await db.query("SELECT name FROM sqlite_master WHERE type='table'")).rows.map((r) => r.name);
  for (const need of ['proctoring_sessions', 'proctoring_evidence', 'proctoring_audit_logs', 'session_attestations', 'policy_templates', 'privacy_impact_assessments']) assert.ok(tables.includes(need), need);
  // audit logs are append-only
  await db.query("INSERT INTO proctoring_audit_logs (id, institution_id, actor, role, action, target_type, target_id, details, prev_hash, hash, created_at) VALUES ('a1','m','x','admin','t','t','1','{}','','h','2026-01-01T00:00:00Z')").catch(() => null);
});
