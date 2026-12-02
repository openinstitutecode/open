import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-LIVE-018', key: 'handover', name: 'Invigilator Handover', status: 'built' },
  (ctx) => ({
    /**
     * Moves every live session of one invigilator to another with a handover note. Old assignment rows are closed
     * (not deleted) and notes/warnings/alerts stay attached to the sessions, so history is preserved.
     */
    async transfer(principal, { from, to, examId = null, note }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'handover.manage')) throw forbidden('handover.manage required');
      if (!from || !to || from === to) throw badRequest('from and to must be different invigilators');
      if (!note || note.length < 5) throw badRequest('A handover note is required');
      const rows = (await ctx.db.query(
        `SELECT a.session_id FROM invigilator_assignments a JOIN proctoring_sessions s ON s.id=a.session_id
         WHERE a.invigilator=$1 AND a.ended_at IS NULL AND s.institution_id=$2 AND s.state IN ('waiting','admitted','active','paused','disconnected','locked')
         ${examId ? 'AND a.exam_id=$3' : ''}`, examId ? [from, principal.inst, examId] : [from, principal.inst])).rows;
      for (const r of rows) await ctx.svc.assignment.assign(principal, r.session_id, to, { note });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'invigilator.handover', targetType: 'exam', targetId: examId || 'all', details: { from, to, note, sessions: rows.length } });
      return { transferred: rows.map((r) => r.session_id) };
    },
  }),
);
