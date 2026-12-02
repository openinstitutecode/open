import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-SES-002', key: 'b8SessionGuard', name: "Idempotent Session Creation Guard", status: 'blackbox', limitations: "The race check is exercised against the real entry path with parallel calls on the single-connection SQLite adapter. PostgreSQL with many connections and real network timing was not exercised." },
  (ctx) => ({

    /** Finds attempts that exist twice for the same candidate and exam, which would let one person hold two live sessions. */
    async duplicates(p) { need(ctx, p, 'admin.console', 'session.view'); return rows(ctx, 'SELECT exam_id,student_ref,attempt_no,COUNT(*) AS n FROM proctoring_sessions WHERE institution_id=$1 GROUP BY exam_id,student_ref,attempt_no HAVING COUNT(*)>1', [p.inst]); },
    /** Fires `parallel` simultaneous entries for one candidate and reports how many sessions came to exist. Not available in production. */
    async race(p, candidate, examId, { parallel = 8 } = {}) {
      need(ctx, p, 'admin.console'); if (ctx.config.env === 'production') throw forbidden('This check creates real sessions and is not available in production', 'not_in_production'); if (!Number.isInteger(parallel) || parallel < 2 || parallel > 32) throw badRequest('parallel must be 2 to 32'); const before = await count(ctx, 'SELECT COUNT(*) AS n FROM proctoring_sessions WHERE exam_id=$1 AND student_ref=$2', [examId, candidate.studentRef]);
      const results = await Promise.allSettled(Array.from({ length: parallel }, () => ctx.svc.waitingRoom.enter(candidate, examId, {}))); const after = await count(ctx, 'SELECT COUNT(*) AS n FROM proctoring_sessions WHERE exam_id=$1 AND student_ref=$2', [examId, candidate.studentRef]); const created = after - before; const ids = new Set(results.filter((r) => r.status === 'fulfilled').map((r) => r.value.sessionId || r.value.id)); const ok = created <= 1 && ids.size <= 1;
      await put(ctx, 'b8_session_creation_checks', { exam_id: examId, student_ref: candidate.studentRef, parallel, sessions_created: created, ok: ok ? 1 : 0, at: nowIso(ctx) }); return { parallel, fulfilled: results.filter((r) => r.status === 'fulfilled').length, refused: results.filter((r) => r.status === 'rejected').length, sessionsCreated: created, distinctSessionIdsReturned: ids.size, ok };
    },
  }),
);
