import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-014', key: 'b8AdmAccommodations', name: "Accommodation Administration", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Accommodations by status with the ones that need action: pending too long, ending soon. Reasons are never shown in this list (a candidate's circumstances are not for a dashboard). */
    async dashboard(p) {
      need(ctx, p, 'accommodation.manage', 'accommodation.approve'); const now = ctx.clock.now(); const all = await rows(ctx, 'SELECT id,student_ref,exam_id,kind,status,valid_from,valid_to,requested_by,approved_by,created_at FROM proctoring_accommodations WHERE institution_id=$1 ORDER BY created_at DESC LIMIT 500', [p.inst]);
      const items = all.map((a) => ({ id: a.id, studentRef: a.student_ref, examId: a.exam_id, kind: a.kind, status: a.status, validTo: a.valid_to, requestedBy: a.requested_by, approvedBy: a.approved_by, pendingDays: a.status === 'pending' ? Math.floor((now - ms(a.created_at)) / DAY) : null, endsInDays: a.valid_to && a.status === 'approved' ? Math.ceil((ms(a.valid_to) - now) / DAY) : null }));
      return { counts: items.reduce((m, i) => ({ ...m, [i.status]: (m[i.status] || 0) + 1 }), {}), needAction: { pendingOver3Days: items.filter((i) => i.pendingDays !== null && i.pendingDays > 3), endingWithin7Days: items.filter((i) => i.endsInDays !== null && i.endsInDays >= 0 && i.endsInDays <= 7) }, items: items.slice(0, 200) };
    },
    /** Four eyes: the approver cannot be the person who requested it. */
    async approve(p, id) { need(ctx, p, 'accommodation.approve'); const a = await one(ctx, 'SELECT requested_by,institution_id FROM proctoring_accommodations WHERE id=$1', [id]); if (!a || a.institution_id !== p.inst) throw notFound('No such accommodation'); if (a.requested_by === p.userRef) throw forbidden('You cannot approve a request you made', 'four_eyes'); return ctx.svc.accommodations.approve(p, id); },
  }),
);
