import os from 'node:os';
import crypto from 'node:crypto';
import { iso, j, uuid } from '../../kernel/util.js';
import { isolatedContext } from './_util.js';
export { isolatedContext };

/** Inserts an exam and `count` sessions straight into the isolated database (the scenario, not the candidate flow, is what is being measured). */
export async function seedSessions(db, { exam = 'PX1', count = 10, state = 'active', start = Date.now(), prefix = 'S', ctx = null, policyPatch = null } = {}) {
  const t = iso(start); const ex = (await db.query('SELECT exam_id FROM portal_exams WHERE exam_id=$1', [exam])).rows[0];
  if (!ex) await db.query("INSERT INTO portal_exams (exam_id,institution_id,title,profile,opens_at,closes_at,duration_minutes,attempt_limit,status,synced_at) VALUES ($1,'measur','Scenario exam','continuous_assessment',$2,$3,60,1,'open',$2)", [exam, iso(start - 60000), iso(start + 7200000)]);
  const snap = ctx ? await ctx.svc.policySnapshot.build({ institutionId: 'measur', examId: exam, studentRef: 'seed' }) : null; if (snap && policyPatch) { const merge = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(a[k] && typeof a[k] === 'object' ? a[k] : {}, v) : v; return a; }; merge(snap.settings, policyPatch); } const ids = []; for (let i = 0; i < count; i++) { const id = `${prefix}-${exam}-${i}-${crypto.randomBytes(3).toString('hex')}`; ids.push(id);
    await db.query('INSERT INTO proctoring_sessions (id,institution_id,exam_id,student_ref,attempt_no,state,profile,policy_snapshot,policy_hash,policy_sources,started_at,deadline_at,last_heartbeat_at,created_at,updated_at) VALUES ($1,$2,$3,$4,1,$5,$6,$7,$8,$9,$10,$11,$10,$10,$10)', [id, 'measur', exam, `${prefix}${i}-${crypto.randomBytes(2).toString('hex')}`, state, snap?.profile || 'continuous_assessment', snap ? j(snap.settings) : '{}', snap?.hash || 'h', snap ? j(snap.sources) : '[]', t, iso(start + 3600000)]); }
  return ids;
}

export const environment = (ctx, isolated = true) => ({ db: ctx.db.kind || 'sqlite', node: process.version, cores: os.cpus().length, totalMemMb: Math.round(os.totalmem() / 1048576), isolated, platform: process.platform });
/** Only a PostgreSQL run against a real deployment (not an isolated in-memory database) can be quoted as capacity. */
export const claimsCapacity = (ctx, isolated) => ctx.db.kind === 'postgres' && !isolated;

export async function recordPerf(ctx, { kind, params, results, ok, isolated = true, durationMs, runBy }) {
  const id = uuid(); await ctx.db.query('INSERT INTO b6_perf_runs (id,kind,params,results,ok,environment,capacity_claim,duration_ms,run_by,at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [id, kind, j(params), j(results), ok ? 1 : 0, j(environment(ctx, isolated)), claimsCapacity(ctx, isolated) ? 1 : 0, Math.round(durationMs), runBy, iso(ctx.clock.now())]);
  return id;
}

/** Runs `fn(i)` for i in 0..n-1 with at most `concurrency` in flight; returns per-call latencies and errors. */
export async function drive(n, concurrency, fn) {
  const lat = []; let errors = 0; let next = 0; const errs = {}; const worker = async () => { for (;;) { const i = next++; if (i >= n) return; const t0 = process.hrtime.bigint(); try { await fn(i); } catch (e) { errors++; const k = String(e.code || e.message).slice(0, 50); errs[k] = (errs[k] || 0) + 1; } lat.push(Number(process.hrtime.bigint() - t0) / 1e6); } };
  const t0 = Date.now(); await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, n)) }, worker)); const wall = Date.now() - t0; return { lat, errors, errs, wallMs: wall, throughput: wall ? Math.round((n / wall) * 10000) / 10 : null };
}

/** Two application instances over ONE database (what a second server process behind a load balancer looks like): same secrets, same keys, separate in-process state. */
export async function twoInstances() {
  const a = await isolatedContext(); const { createContext } = await import('../../kernel/context.js');
  const b = await createContext({ db: a.db, config: a.ctx.config, clock: a.ctx.clock, log: { error() {}, warn() {}, log() {} } }); return { a: a.ctx, b, db: a.db, close: a.close };
}

/** Writes a real sealed evidence item (encrypted file + row) into a context, bypassing the upload protocol. */
export async function insertEvidence(ctx, sessionId, bytes, { kind = 'snapshot', mime = 'image/jpeg', retentionUntil = null, legalHold = 0 } = {}) {
  const S = ctx.svc.evidenceCrypto; const id = uuid(); const km = S.newKeyMaterial(); S.writeChunk(km.dek, sessionId, id, 0, bytes); const sha = crypto.createHash('sha256').update(bytes).digest('hex'); const t = iso(Date.now());
  await ctx.db.query("INSERT INTO proctoring_evidence (id,session_id,kind,source,mime,expected_bytes,received_bytes,size_bytes,sha256,storage_key,enc_key_id,wrapped_dek,state,policy_hash,retention_class,retention_until,legal_hold,captured_at,created_at) VALUES ($1,$2,$3,'client',$4,$5,$5,$5,$6,'k',$7,$8,'sealed','h','standard',$9,$10,$11,$11)", [id, sessionId, kind, mime, bytes.length, sha, km.keyId, km.wrappedDek, retentionUntil || iso(Date.now() + 365 * 86400000), legalHold, t]); return { id, sha, dek: km.dek };
}
