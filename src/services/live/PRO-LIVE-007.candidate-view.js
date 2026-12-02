import { defineService } from '../../kernel/define.js';
import { ms, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-LIVE-007', key: 'candidateView', name: 'Individual Candidate View', status: 'built', },
  (ctx) => ({
    async view(principal, sessionId) {
      await ctx.svc.rbac.authorize(principal, 'session.view', { sessionId });
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const settings = pj(s.policy_snapshot);
      const asg = await ctx.svc.assignment.current(sessionId);
      const id = await ctx.svc.identityStatus.satisfied(s);
      return {
        sessionId, examId: s.exam_id, studentRef: s.student_ref, attemptNo: Number(s.attempt_no), state: s.state, profile: s.profile,
        remainingMs: ctx.svc.serverTiming.remaining(s), startedAt: ms(s.started_at), deadlineAt: ms(s.deadline_at), pausesUsed: Number(s.pause_count), riskScore: s.risk_score,
        riskBreakdown: pj(s.risk_breakdown), invigilator: asg?.invigilator ?? null, identity: { ok: id.ok, checks: id.checks },
        devices: await ctx.svc.pairing.devices(sessionId), streams: await ctx.svc.captureHealth.forSession(sessionId),
        openAlerts: await ctx.svc.alertReview.openFor(sessionId), recentEvents: (await ctx.svc.tamperLog.list(sessionId, { limit: 2000 })).slice(-25),
        warnings: await ctx.svc.warnings.history(sessionId), interruptions: await ctx.svc.interruptions.list(sessionId),
        policy: { hash: s.policy_hash, webcam: settings.webcam.mode, secondaryCamera: settings.secondaryCamera.mode, microphone: settings.microphone.mode, screen: settings.screen.mode, lockdown: settings.lockdown.mode },
        accommodationAdjustments: pj(s.policy_sources, {}).adjustments || [],
      };
    },
  }),
);
