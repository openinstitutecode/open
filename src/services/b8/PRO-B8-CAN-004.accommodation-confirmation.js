import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-004', key: 'b8CanAccommodation', name: "Accommodation Confirmation", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** Tells the candidate, in plain words and without any reason, what has been arranged for this exam, and records that they have seen it. */
    async confirm(p, sessionId) {
      const s = await candSession(ctx, p, sessionId); const acc = await rows(ctx, "SELECT kind,params FROM proctoring_accommodations WHERE institution_id=$1 AND student_ref=$2 AND status='approved' AND (exam_id=$3 OR exam_id IS NULL) AND (valid_to IS NULL OR valid_to>=$4)", [p.inst, s.student_ref, s.exam_id, nowIso(ctx)]); const arranged = []; if (Number(s.extra_minutes) > 0) arranged.push(`${s.extra_minutes} extra minutes`);
      for (const a of acc) { const pr = pj(a.params, {}) || {}; if (a.kind === 'extra_time' && Number(s.extra_minutes) > 0) continue; arranged.push(a.kind === 'extra_time' ? `Extra time: ${pr.extraMinutes ?? pr.minutes ?? ''} minutes`.trim() : a.kind === 'rest_breaks' ? `Rest breaks: up to ${pr.breaks ?? 'agreed'} of ${pr.minutes ?? 'agreed'} minutes` : a.kind === 'alternative_route' ? 'You will sit the exam at the supervised venue' : a.kind.replace(/_/g, ' ')); } const unique = [...new Set(arranged)]; if (unique.length && !(await one(ctx, "SELECT 1 AS x FROM b8_cand_acks WHERE session_id=$1 AND key='accommodation'", [sessionId]))) await put(ctx, 'b8_cand_acks', { session_id: sessionId, key: 'accommodation', at: nowIso(ctx) });
      return { sessionId, arrangements: unique, none: unique.length === 0, message: unique.length ? 'These arrangements apply to this exam. If something is missing, tell the examinations office before you start.' : 'No special arrangements are recorded for this exam. If you expected some, tell the examinations office before you start.' };
    },
  }),
);
