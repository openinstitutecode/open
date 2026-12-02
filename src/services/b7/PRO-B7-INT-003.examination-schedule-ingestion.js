import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { put, one, rows, nowIso } from './_util.js';
import { ms } from '../../kernel/util.js';

const LIVE = "('submitted','closed','terminated','abandoned')";

export default defineService(
  { code: 'PRO-B7-INT-003', key: 'b7ScheduleIngestion', name: 'Examination Schedule Ingestion', status: 'built' },
  (ctx) => ({
    /** Checks one exam without touching the database. */
    check(e) {
      const problems = []; for (const k of ['examId', 'title', 'opensAt', 'closesAt', 'durationMinutes']) if (e?.[k] === undefined || e?.[k] === null || e?.[k] === '') problems.push(`${k} is required`);
      if (problems.length) return problems; const o = ms(e.opensAt), c = ms(e.closesAt); if (!Number.isFinite(o) || !Number.isFinite(c)) problems.push('opensAt and closesAt must be valid dates'); else { if (c <= o) problems.push('closesAt must be after opensAt'); if (Number.isInteger(e.durationMinutes) && e.durationMinutes * 60000 > c - o + 60000) problems.push('durationMinutes is longer than the window the exam is open'); }
      if (!Number.isInteger(e.durationMinutes) || e.durationMinutes < 1 || e.durationMinutes > 720) problems.push('durationMinutes must be a whole number from 1 to 720'); if (!ctx.svc.profiles.names().includes(e.profile || 'continuous_assessment')) problems.push('unknown security profile'); if (!/^[\w.:-]{1,80}$/.test(String(e.examId))) problems.push('examId may contain only letters, digits and . _ : -'); return problems;
    },
    /** Dry-run or apply. Changes that would alter the timing of an exam with live sessions are refused (they would move a deadline under a candidate); other changes apply through the same validated path as the single-exam endpoint. */
    async ingest(principal, exams, { dryRun = true, source = 'portal' } = {}) {
      if (!Array.isArray(exams) || !exams.length) throw badRequest('exams must be a non-empty list'); if (exams.length > 500) throw badRequest('at most 500 exams per call');
      const result = { added: [], changed: [], unchanged: [], rejected: [] }; const seen = new Set();
      for (const e of exams) {
        const id = String(e?.examId ?? ''); if (seen.has(id)) { result.rejected.push({ examId: id, problems: ['duplicate examId in batch'] }); continue; } seen.add(id); const problems = this.check(e); if (problems.length) { result.rejected.push({ examId: id, problems }); continue; }
        const cur = await one(ctx, 'SELECT * FROM portal_exams WHERE exam_id=$1', [id]); if (!cur) { result.added.push({ examId: id }); continue; }
        const diff = []; for (const [k, col, norm] of [['title', 'title', String], ['opensAt', 'opens_at', (v) => ms(v)], ['closesAt', 'closes_at', (v) => ms(v)], ['durationMinutes', 'duration_minutes', Number], ['profile', 'profile', String]]) { const a = norm(e[k] ?? (k === 'profile' ? 'continuous_assessment' : '')); const b = norm(cur[col]); if (a !== b) diff.push(k); }
        if (!diff.length) { result.unchanged.push({ examId: id }); continue; }
        const timing = diff.filter((d) => ['opensAt', 'closesAt', 'durationMinutes', 'profile'].includes(d)); const live = timing.length ? Number((await one(ctx, `SELECT COUNT(*) AS n FROM proctoring_sessions WHERE exam_id=$1 AND state NOT IN ${LIVE}`, [id])).n) : 0;
        if (live) result.rejected.push({ examId: id, problems: [`${live} live session(s): ${timing.join(', ')} cannot change now`] }); else result.changed.push({ examId: id, fields: diff });
      }
      if (!dryRun) for (const x of [...result.added, ...result.changed]) await ctx.svc.examSchedule.upsert(principal, exams.find((e) => String(e.examId) === x.examId));
      await put(ctx, 'b7_schedule_runs', { source: String(source).slice(0, 40), dry_run: dryRun ? 1 : 0, added: result.added.length, changed: result.changed.length, rejected: result.rejected.length, detail: { rejected: result.rejected.slice(0, 50) }, actor: principal.userRef, at: nowIso(ctx) });
      return { dryRun, ...result, summary: { added: result.added.length, changed: result.changed.length, unchanged: result.unchanged.length, rejected: result.rejected.length } };
    },
    async runs(limit = 30) { return (await rows(ctx, 'SELECT id,source,dry_run,added,changed,rejected,actor,at FROM b7_schedule_runs ORDER BY at DESC LIMIT $1', [Math.min(100, limit)])).map((r) => ({ ...r, dry_run: Number(r.dry_run) === 1 })); },
  }),
);
