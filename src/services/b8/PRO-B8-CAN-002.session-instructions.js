import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-002', key: 'b8CanInstructions', name: "Session Instructions", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** Plain steps built from the policy that actually applies to this attempt, so the instructions cannot promise what the policy does not require. */
    async instructions(p, sessionId) {
      const s = await candSession(ctx, p, sessionId); const pol = policyOf(s); const ex = await one(ctx, 'SELECT title,duration_minutes FROM portal_exams WHERE exam_id=$1', [s.exam_id]); const steps = []; const on = (m) => m && m !== 'off';
      steps.push('Sit alone in a quiet room with good light, and keep your ID ready if asked.'); if (on(pol.webcam?.mode)) steps.push(pol.webcam.mode === 'required' ? 'Keep your camera on and your face in view for the whole exam.' : 'Your camera may be on during the exam.'); if (on(pol.screen?.mode)) steps.push('You will share your whole screen. Close other programs and notifications first.'); if (on(pol.secondaryCamera?.mode)) steps.push('You will connect a phone as a second camera so your desk and hands can be seen.'); if (on(pol.audio?.mode)) steps.push('Your microphone will be on to detect speech in the room.'); if (pol.lockdown?.mode === 'seb') steps.push('You must use Safe Exam Browser. The exam will not open in an ordinary browser.');
      steps.push('If something goes wrong with your computer or connection, use "I have a problem" in the exam. Your answers are saved as you go.'); const acked = await one(ctx, "SELECT at FROM b8_cand_acks WHERE session_id=$1 AND key='instructions'", [sessionId]); return { sessionId, exam: ex?.title, durationMinutes: ex ? Number(ex.duration_minutes) + Number(s.extra_minutes || 0) : null, steps, acknowledgedAt: acked?.at || null };
    },
    async acknowledge(p, sessionId) { await ctx.svc.rbac.authorizeCandidate(p, sessionId); if (!(await one(ctx, "SELECT 1 AS x FROM b8_cand_acks WHERE session_id=$1 AND key='instructions'", [sessionId]))) await put(ctx, 'b8_cand_acks', { session_id: sessionId, key: 'instructions', at: nowIso(ctx) }); return { acknowledged: true }; },
  }),
);
