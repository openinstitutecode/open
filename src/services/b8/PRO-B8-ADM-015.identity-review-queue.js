import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-015', key: 'b8AdmIdentityQueue', name: "Identity Review Queue", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async queue(p, q = {}) {
      need(ctx, p, 'identity.review', 'identity.override'); const pg = pageOf(q); const now = ctx.clock.now(); const list = await rows(ctx, "SELECT c.id,c.session_id,c.method,c.status,c.reviewer,c.created_at,s.exam_id,s.student_ref,s.state FROM identity_checks c JOIN proctoring_sessions s ON s.id=c.session_id WHERE s.institution_id=$1 AND c.status IN ('pending','failed')", [p.inst]);
      const items = list.map((c) => { const waiting = now - ms(c.created_at); const live = ['active', 'admitted', 'waiting'].includes(c.state); return { id: c.id, sessionId: c.session_id, examId: c.exam_id, studentRef: c.student_ref, method: c.method, status: c.status, sessionState: c.state, waitingMs: waiting, blocking: live, overdue: live && waiting > 10 * 60000, claimedBy: c.reviewer }; }).sort((a, b) => Number(b.blocking) - Number(a.blocking) || b.waitingMs - a.waitingMs); const f = q.status ? items.filter((i) => i.status === q.status) : items; return { counts: { pending: items.filter((i) => i.status === 'pending').length, failed: items.filter((i) => i.status === 'failed').length, blocking: items.filter((i) => i.blocking).length, overdue: items.filter((i) => i.overdue).length }, ...paged(f, pg) };
    },
  }),
);
