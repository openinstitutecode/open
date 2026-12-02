import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';

/** Maps the stored state machine to the board's candidate-facing statuses. */
export const BOARD_STATUS = { waiting: 'waiting', admitted: 'admitted', active: 'active', paused: 'paused', locked: 'locked', disconnected: 'disconnected', submitted: 'submitted', closed: 'submitted', abandoned: 'abandoned', terminated: 'terminated' };

export default defineService(
  { code: 'PRO-LIVE-002', key: 'statusBoard', name: 'Candidate Status Board', status: 'built' },
  (ctx) => ({
    /**
     * One row per session of an exam with state, time remaining, identity/admission status, stream health and open
     * alert counts. Invigilators see only their assigned sessions; supervisors/officers see all.
     */
    async forExam(principal, examId) {
      const all = ctx.svc.rbac.hasPermission(principal, 'session.view');
      if (!all) await ctx.svc.rbac.authorize(principal, 'live.board.view');
      const sessions = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2 ORDER BY created_at', [examId, principal.inst])).rows;
      const rows = [];
      for (const s of sessions) {
        const asg = await ctx.svc.assignment.current(s.id);
        if (!all && asg?.invigilator !== principal.userRef) continue;
        const id = await ctx.svc.identityStatus.satisfied(s);
        const streams = await ctx.svc.captureHealth.forSession(s.id);
        const alerts = (await ctx.db.query("SELECT severity, COUNT(*) AS n FROM proctoring_alerts WHERE session_id=$1 AND status='open' GROUP BY severity", [s.id])).rows;
        rows.push({
          sessionId: s.id, studentRef: s.student_ref, status: BOARD_STATUS[s.state], state: s.state, remainingMs: ctx.svc.serverTiming.remaining(s),
          identity: id.ok ? 'verified' : `pending:${id.missing.join('+')}`, riskScore: s.risk_score, invigilator: asg?.invigilator ?? null,
          streams: streams.map((x) => ({ kind: x.kind, health: x.health })), openAlerts: Object.fromEntries(alerts.map((a) => [a.severity, Number(a.n)])),
          lastHeartbeatAgoMs: s.last_heartbeat_at ? ctx.clock.now() - ms(s.last_heartbeat_at) : null,
        });
      }
      return rows;
    },
  }),
);
