import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-LIVE-010', key: 'workload', name: 'Workload Balancing', status: 'built' },
  (ctx) => ({
    /** Current load per invigilator (active sessions + open high-severity alerts weigh more). */
    async loads(invigilators) {
      const out = [];
      for (const inv of invigilators) {
        const sessions = (await ctx.db.query("SELECT a.session_id FROM invigilator_assignments a JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.invigilator=$1 AND a.ended_at IS NULL AND s.state IN ('waiting','admitted','active','paused','disconnected','locked')", [inv])).rows;
        let alerts = 0;
        for (const s of sessions) alerts += Number((await ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_alerts WHERE session_id=$1 AND status='open' AND severity IN ('high','critical')", [s.session_id])).rows[0].n);
        out.push({ invigilator: inv, sessions: sessions.length, openHighAlerts: alerts, load: sessions.length + alerts * 2 });
      }
      return out;
    },

    /**
     * Distributes unassigned live sessions of an exam to the available invigilators, always giving the next session
     * to whoever has the lowest current load (ties → fewest sessions → name order). Sessions already assigned are untouched.
     */
    async autoAssign(principal, examId, invigilators) {
      if (!ctx.svc.rbac.hasPermission(principal, 'assignment.manage')) throw forbidden('assignment.manage required');
      if (!Array.isArray(invigilators) || !invigilators.length) throw badRequest('invigilators[] required');
      const sessions = (await ctx.db.query("SELECT s.id FROM proctoring_sessions s WHERE s.exam_id=$1 AND s.institution_id=$2 AND s.state IN ('waiting','admitted','active','paused','disconnected','locked') AND NOT EXISTS (SELECT 1 FROM invigilator_assignments a WHERE a.session_id=s.id AND a.ended_at IS NULL) ORDER BY s.created_at", [examId, principal.inst])).rows;
      const loads = new Map((await this.loads(invigilators)).map((l) => [l.invigilator, { ...l }]));
      const result = [];
      for (const s of sessions) {
        const next = [...loads.values()].sort((a, b) => a.load - b.load || a.sessions - b.sessions || a.invigilator.localeCompare(b.invigilator))[0];
        await ctx.svc.assignment.assign(principal, s.id, next.invigilator);
        next.load += 1; next.sessions += 1;
        result.push({ sessionId: s.id, invigilator: next.invigilator });
      }
      return { assigned: result, finalLoads: [...loads.values()].map(({ invigilator, sessions: n }) => ({ invigilator, sessions: n })) };
    },
  }),
);
