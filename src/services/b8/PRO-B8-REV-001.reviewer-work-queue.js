import { defineService } from '../../kernel/define.js';
import { need, rows, pageOf, paged, DAY } from './_b8.js';
import { ms, iso } from '../../kernel/util.js';

export const SLA_DAYS = { default: 5, appealed: 10 };
const OPEN = ['open', 'assigned', 'under_review', 'awaiting_candidate', 'escalated', 'appealed'];

export default defineService(
  { code: 'PRO-B8-REV-001', key: 'b8RevQueue', name: 'Reviewer Work Queue', status: 'ui_untested', limitations: 'The queue (independence exclusions, due dates, ordering, filters) is tested through the API; the reviewer page (public/app/review.html) was NOT opened in a browser.' },
  (ctx) => ({
    /** Cases a reviewer may take. A case is hidden from you (and counted under "excluded") when you declared a conflict, opened it, or were an invigilator on that session: independence is decided by the record, not by the reviewer's own judgement. */
    async list(p, q = {}) {
      need(ctx, p, 'review.workspace'); const pg = pageOf(q); const now = ctx.clock.now();
      const inc = await rows(ctx, `SELECT i.id,i.case_no,i.status,i.classification,i.assignee,i.opened_by,i.explanation_due_at,i.appeal_due_at,i.created_at,i.session_id,s.exam_id FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.institution_id=$1 AND i.status IN (${OPEN.map((x) => `'${x}'`).join(',')})`, [p.inst]);
      const conflicts = new Set((await rows(ctx, 'SELECT incident_id FROM b5_coi_declarations WHERE reviewer=$1 AND has_conflict=1', [p.userRef])).map((r) => r.incident_id));
      const mySessions = new Set((await rows(ctx, 'SELECT session_id FROM invigilator_assignments WHERE invigilator=$1', [p.userRef])).map((r) => r.session_id));
      const excluded = { declared_conflict: 0, opened_by_you: 0, invigilated_by_you: 0 }; const items = [];
      for (const i of inc) {
        if (conflicts.has(i.id)) { excluded.declared_conflict++; continue; } if (i.opened_by === p.userRef) { excluded.opened_by_you++; continue; } if (mySessions.has(i.session_id)) { excluded.invigilated_by_you++; continue; }
        if (q.status && i.status !== q.status) continue; if (q.classification && i.classification !== q.classification) continue; if (q.mine === 'true' && i.assignee !== p.userRef) continue;
        const sla = (i.status === 'appealed' ? SLA_DAYS.appealed : SLA_DAYS.default) * DAY; const due = i.status === 'awaiting_candidate' && i.explanation_due_at ? ms(i.explanation_due_at) : ms(i.created_at) + sla;
        items.push({ id: i.id, caseNo: i.case_no, status: i.status, classification: i.classification, examId: i.exam_id, assignee: i.assignee, mine: i.assignee === p.userRef, dueAt: iso(due), slaRemainingMs: due - now, overdue: due < now, waitingOnCandidate: i.status === 'awaiting_candidate' });
      }
      items.sort((a, b) => Number(b.overdue) - Number(a.overdue) || Number(a.waitingOnCandidate) - Number(b.waitingOnCandidate) || a.slaRemainingMs - b.slaRemainingMs);
      return { ...paged(items, pg), excluded, total: items.length };
    },
  }),
);
