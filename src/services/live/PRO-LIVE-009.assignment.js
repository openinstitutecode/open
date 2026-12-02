import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { uuid } from '../../kernel/util.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-LIVE-009', key: 'assignment', name: 'Invigilator Assignment', status: 'built' },
  (ctx) => ({
    /** One active invigilator per session; assigning someone else ends the previous assignment (history is kept). */
    async assign(principal, sessionId, invigilator, { note = null } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'assignment.manage')) throw forbidden('assignment.manage required');
      if (!invigilator) throw badRequest('invigilator required');
      const s = await loadSession(ctx, sessionId);
      if (s.institution_id !== principal.inst) throw forbidden('Session outside your institution');
      if (['closed', 'terminated', 'abandoned'].includes(s.state)) throw conflict(`Session is ${s.state}`);
      const cur = (await ctx.db.query('SELECT * FROM invigilator_assignments WHERE session_id=$1 AND ended_at IS NULL', [sessionId])).rows[0];
      if (cur && cur.invigilator === invigilator) return { id: cur.id, unchanged: true };
      const id = uuid();
      await ctx.db.tx(async () => {
        if (cur) await ctx.db.query('UPDATE invigilator_assignments SET ended_at=$1, handover_note=$2 WHERE id=$3', [ctx.nowIso(), note, cur.id]);
        await ctx.db.query('INSERT INTO invigilator_assignments (id, exam_id, session_id, invigilator, assigned_by, assigned_at) VALUES ($1,$2,$3,$4,$5,$6)', [id, s.exam_id, sessionId, invigilator, principal.userRef, ctx.nowIso()]);
      });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'invigilator.assign', targetType: 'session', targetId: sessionId, details: { invigilator, previous: cur?.invigilator ?? null } });
      await ctx.svc.b6AssignmentNotices?.notify({ invigilator, examId: s.exam_id, sessionId, previous: cur?.invigilator ?? null }).catch(() => {});
      return { id, previous: cur?.invigilator ?? null };
    },
    async forInvigilator(invigilator) {
      return (await ctx.db.query('SELECT a.session_id, a.exam_id FROM invigilator_assignments a WHERE a.invigilator=$1 AND a.ended_at IS NULL', [invigilator])).rows;
    },
    async current(sessionId) {
      return (await ctx.db.query('SELECT invigilator, assigned_at FROM invigilator_assignments WHERE session_id=$1 AND ended_at IS NULL', [sessionId])).rows[0] || null;
    },
  }),
);
