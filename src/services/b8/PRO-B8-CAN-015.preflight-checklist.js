import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-015', key: 'b8CanPreflight', name: "Preflight Checklist", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** Everything between the candidate and the exam starting, in order, each with its state and what to do about it. */
    async checklist(p, sessionId) {
      const s = await candSession(ctx, p, sessionId); const items = []; const add = (id, label, done, action) => items.push({ id, label, done: !!done, action: done ? null : action });
      const ack = async (k) => !!(await one(ctx, 'SELECT 1 AS x FROM b8_cand_acks WHERE session_id=$1 AND key=$2', [sessionId, k])); add('notice', 'You have read and accepted the notice', await one(ctx, 'SELECT 1 AS x FROM consents WHERE session_id=$1 LIMIT 1', [sessionId]), 'open_disclosure'); add('instructions', 'You have read the instructions', await ack('instructions'), 'open_instructions');
      const acc = await rows(ctx, "SELECT 1 AS x FROM proctoring_accommodations WHERE institution_id=$1 AND student_ref=$2 AND status='approved' AND (exam_id=$3 OR exam_id IS NULL)", [p.inst, s.student_ref, s.exam_id]); if (acc.length || Number(s.extra_minutes)) add('accommodation', 'You have checked your arrangements', await ack('accommodation'), 'open_accommodation');
      const wr = await ctx.svc.waitingRoom.requirements(s); for (const r of wr.items) if (!['notice_acknowledged', 'consent'].includes(r.id)) add(`req_${r.id}`, r.label || r.id, r.ok, r.id);
      const left = items.filter((i) => !i.done); return { sessionId, items, remaining: left.length, ready: left.length === 0, next: left[0] ? left[0].action : 'wait_for_start' };
    },
  }),
);
