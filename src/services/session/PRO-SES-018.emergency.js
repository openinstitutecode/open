import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { j, ms, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SES-018', key: 'emergency', name: 'Emergency Interruption', status: 'built' },
  (ctx) => ({
    /**
     * Institution-wide incident (power cut, network outage, evacuation) for one exam. All live sessions are paused
     * together WITHOUT consuming anyone's pause allowance; their deadlines extend by the outage when it is resolved.
     */
    async declare(principal, examId, reason) {
      if (!ctx.svc.rbac.hasPermission(principal, 'emergency.manage')) throw forbidden('emergency.manage required');
      if (!reason || reason.length < 10) throw badRequest('reason (min 10 chars) required');
      const rows = (await ctx.db.query("SELECT id FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2 AND state IN ('active','disconnected')", [examId, principal.inst])).rows;
      const affected = [];
      for (const r of rows) {
        await ctx.svc.pauseRules.begin(r.id, { kind: 'welfare', countAgainstLimit: false });
        await ctx.db.query("UPDATE proctoring_sessions SET lock_reason=$1 WHERE id=$2", [`emergency:${reason.slice(0, 80)}`, r.id]);
        await ctx.record(r.id, { type: 'emergency_interruption', payload: { reason, declaredBy: principal.userRef } });
        affected.push(r.id);
      }
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'emergency.declare', targetType: 'exam', targetId: examId, details: { reason, affected: affected.length } });
      return { affected };
    },

    /** Resumes every emergency-paused session of the exam; each deadline grows by that session's pause time. */
    async resolve(principal, examId, note) {
      if (!ctx.svc.rbac.hasPermission(principal, 'emergency.manage')) throw forbidden('emergency.manage required');
      const rows = (await ctx.db.query("SELECT id, lock_reason FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2 AND state='paused'", [examId, principal.inst])).rows;
      const resumed = [];
      for (const r of rows) {
        if (!(r.lock_reason || '').startsWith('emergency:')) continue;
        await ctx.db.query('UPDATE proctoring_sessions SET lock_reason=NULL WHERE id=$1', [r.id]);
        await ctx.svc.pauseRules.end(r.id, { by: principal.userRef, reason: `emergency resolved${note ? ': ' + note : ''}` });
        resumed.push(r.id);
      }
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'emergency.resolve', targetType: 'exam', targetId: examId, details: { note, resumed: resumed.length } });
      return { resumed };
    },
  }),
);
