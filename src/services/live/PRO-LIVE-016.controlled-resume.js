import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-LIVE-016', key: 'controlledResume', name: 'Controlled Session Resume', status: 'built' },
  (ctx) => ({
    /** Resumes a paused or locked session. The time spent stopped is added back to the deadline by the pause service. */
    async resume(principal, sessionId, reason) {
      await ctx.svc.rbac.authorize(principal, 'session.resume', { sessionId });
      if (!reason || reason.trim().length < 5) throw badRequest('reason required');
      const s = await loadSession(ctx, sessionId);
      if (!['paused', 'locked'].includes(s.state)) throw conflict(`Session is ${s.state}, not paused or locked`, 'bad_state');
      if ((s.lock_reason || '').startsWith('emergency:')) throw conflict('Emergency interruptions are resolved by the emergency workflow', 'emergency_active');
      const r = await ctx.svc.pauseRules.end(sessionId, { by: principal.userRef, reason: reason.trim() });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'session.resume', targetType: 'session', targetId: sessionId, details: { reason: reason.trim(), pausedMs: r.pausedMs } });
      return r;
    },
  }),
);
