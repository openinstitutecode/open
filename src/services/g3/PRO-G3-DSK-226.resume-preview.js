import { defineService } from '../../kernel/define.js';
import {
  need,
  oneScoped,
  put,
  nowIso,
  text,
  conflict,
  ms,
  minutesOf,
  policyOf,
  one,
} from './_g3.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-226',
    key: 'g3DskResumePreview',
    name: 'Resume with Time-Credit Preview',
    status: 'ui_untested',
    limitations:
      'The preview uses the same arithmetic as the pause service (the paused time is added to the deadline). If the clock moves between preview and resume, the figures shown can be a few seconds out.',
  },
  (ctx) => ({
    async preview(p, sessionId) {
      need(ctx, p, 'live.board.view');
      const s = await oneScoped(ctx, p, sessionId);
      if (!['paused', 'locked'].includes(s.state))
        throw conflict(`The session is ${s.state}, so there is nothing to resume.`, 'not_paused');
      const emergency = String(s.lock_reason || '').startsWith('emergency');
      const now = ctx.clock.now();
      const pausedMs = s.paused_at ? now - ms(s.paused_at) : 0;
      const maxMin = policyOf(s).session?.maxPauseMinutes ?? null;
      const newDeadline = s.deadline_at
        ? new Date(ms(s.deadline_at) + pausedMs).toISOString()
        : null;
      const leftNow =
        s.deadline_at && s.paused_at ? Math.max(0, ms(s.deadline_at) - ms(s.paused_at)) : null;
      const open = await one(
        ctx,
        "SELECT COUNT(*) AS n FROM pause_requests WHERE session_id=$1 AND status='pending'",
        [sessionId],
      );
      return {
        sessionId,
        state: s.state,
        lockReason: s.lock_reason || null,
        canResume: !emergency,
        blockedBecause: emergency
          ? 'An emergency interruption ends through the emergency workflow, not here.'
          : null,
        pausedMinutes: minutesOf(pausedMs),
        credit: {
          minutes: minutesOf(pausedMs),
          explanation:
            'The time the exam was stopped is added to the end, so the candidate loses no exam time.',
        },
        deadline: { before: s.deadline_at, after: newDeadline },
        timeLeftOnResumeMinutes: leftNow === null ? null : minutesOf(leftNow),
        overPauseLimit: maxMin !== null && minutesOf(pausedMs) > maxMin,
        pauseLimitMinutes: maxMin,
        otherPendingRequests: Number(open?.n || 0),
        checklist: [
          'Is the problem fixed?',
          'Has the candidate confirmed they are ready?',
          'Are camera, microphone and screen sending again?',
        ],
      };
    },

    async resume(p, sessionId, { reason } = {}) {
      const pre = await this.preview(p, sessionId);
      if (!pre.canResume) throw conflict(pre.blockedBecause, 'emergency_lock');
      const why = text(reason, 'reason', { min: 5, max: 300 });
      const out = await ctx.svc.b8InvPause.resume(p, sessionId, why);
      const after = await oneScoped(ctx, p, sessionId);
      await put(ctx, 'g3_resume_log', {
        session_id: sessionId,
        actor: p.userRef,
        paused_ms: pre.pausedMinutes * 60000,
        new_deadline: after.deadline_at,
        reason: why,
        at: nowIso(ctx),
      });
      return { ...out, creditedMinutes: pre.credit.minutes, newDeadline: after.deadline_at };
    },
  }),
);
