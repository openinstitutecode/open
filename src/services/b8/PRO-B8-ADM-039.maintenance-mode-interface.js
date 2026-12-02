import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-039', key: 'b8AdmMaintenance', name: "Maintenance Mode Interface", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** A window may not overlap a live or imminent exam unless it is marked an emergency with a reason. Overlap is checked against exam opening times and live sessions. */
    async schedule(p, { title, startsAt, minutes, emergency = false, reason = '' }) {
      need(ctx, p, 'ops.manage', 'config.manage'); const v = ctx.svc.b8UxValidation.assert('maintenance', { title, minutes }); const s = ms(startsAt); if (!Number.isFinite(s)) throw badRequest('startsAt is not a date'); if (s < ctx.clock.now() - 60000) throw badRequest('startsAt is in the past'); const e = s + v.minutes * 60000;
      const clash = (await rows(ctx, 'SELECT exam_id,title,opens_at,closes_at FROM portal_exams WHERE institution_id=$1', [p.inst])).filter((x) => x.opens_at && x.closes_at && ms(x.opens_at) < e && ms(x.closes_at) > s); const live = s <= ctx.clock.now() + 60000 ? await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_sessions WHERE institution_id=$1 AND state IN ('admitted','active','paused','locked')", [p.inst]) : 0;
      if ((clash.length || live) && !(emergency && String(reason).trim().length >= 15)) throw conflict('This window overlaps an exam or live sessions; reschedule, or mark it an emergency with a reason', 'overlaps_exam', { exams: clash.map((x) => ({ examId: x.exam_id, title: x.title })), liveSessions: live });
      const id = await put(ctx, 'b6_maintenance', { title: v.title, kind: emergency ? 'emergency' : 'planned', starts_at: iso(s), ends_at: iso(e), effects: { announce: true }, status: 'scheduled', created_by: p.userRef, created_at: nowIso(ctx) }); await audit(ctx, p, 'maintenance.schedule', 'maintenance', id, { emergency, overlaps: clash.length }); return { id, startsAt: iso(s), endsAt: iso(e), overlapsExam: clash.length > 0 };
    },
    async list(p) { need(ctx, p, 'ops.manage', 'admin.console'); return rows(ctx, "SELECT id,title,kind,starts_at,ends_at,status,created_by FROM b6_maintenance WHERE status IN ('scheduled','active') ORDER BY starts_at"); },
    async cancel(p, id) { need(ctx, p, 'ops.manage'); const r = await ctx.db.query("UPDATE b6_maintenance SET status='cancelled' WHERE id=$1 AND status='scheduled'", [id]); if (!r.rowCount) throw conflict('Only a scheduled window can be cancelled', 'not_scheduled'); await audit(ctx, p, 'maintenance.cancel', 'maintenance', id, {}); return { id, status: 'cancelled' }; },
  }),
);
