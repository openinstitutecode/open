import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-030', key: 'b8CanAppealStatus', name: "Appeal Status", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** Shows the candidate where the appeal stands. The reasons for the outcome are shown only once it is decided; nothing about who is hearing it. */
    async status(p, incidentId) { const inc = await one(ctx, 'SELECT i.id,s.student_ref,i.status,i.appeal_due_at FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.id=$1 AND i.institution_id=$2', [incidentId, p.inst]); if (!inc || inc.student_ref !== p.studentRef) throw notFound('No such case'); const ap = await one(ctx, "SELECT created_at FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind='appeal' ORDER BY created_at DESC LIMIT 1", [incidentId]); const out = await one(ctx, "SELECT outcome,rationale,created_at FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind='appeal_outcome' ORDER BY created_at DESC LIMIT 1", [incidentId]); const stage = !ap ? 'none' : out ? 'decided' : 'received'; const days = ap ? Math.floor((ctx.clock.now() - ms(ap.created_at)) / DAY) : null;
      return { incidentId, stage, receivedAt: ap?.created_at || null, daysSinceReceived: days, expectedWithinDays: 10, overdue: stage === 'received' && days > 10, outcome: stage === 'decided' ? { result: out.outcome, reasons: out.rationale, at: out.created_at } : null, message: stage === 'none' ? 'You have not appealed.' : stage === 'received' ? 'Your appeal has been received and is waiting to be heard.' : 'A decision has been made on your appeal.' }; },
  }),
);
