import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-LIVE-020', key: 'liveHealth', name: 'Live Service Health', status: 'built' },
  (ctx) => ({
    /** What an invigilator needs to know about the monitoring itself for one exam: stalled heartbeats, missing/lost streams, event-delivery lag, service problems. */
    async forExam(principal, examId) {
      if (!ctx.svc.rbac.hasPermission(principal, 'live.board.view')) throw forbidden('live.board.view required');
      const now = ctx.clock.now();
      const sessions = (await ctx.db.query("SELECT id, student_ref, state, last_heartbeat_at, policy_snapshot FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2 AND state IN ('active','paused','disconnected','locked')", [examId, principal.inst])).rows;
      const problems = [];
      for (const s of sessions) {
        const silent = s.last_heartbeat_at ? now - ms(s.last_heartbeat_at) : null;
        if (s.state === 'disconnected' || (silent !== null && silent > 30000)) problems.push({ sessionId: s.id, kind: 'heartbeat_delayed', silentMs: silent });
        for (const st of await ctx.svc.captureHealth.forSession(s.id)) {
          if (['lost', 'stalling'].includes(st.health)) problems.push({ sessionId: s.id, kind: `stream_${st.health}`, stream: st.kind, lastFrameAgoMs: st.lastFrameAgoMs });
          if (st.health === 'never_started') problems.push({ sessionId: s.id, kind: 'stream_never_started', stream: st.kind });
        }
      }
      const svc = (await ctx.svc.health.snapshot()).filter((h) => h.status !== 'ok').map((h) => ({ service: h.service, status: h.status }));
      const lag = await ctx.db.query("SELECT COUNT(*) AS n FROM integration_outbox WHERE status IN ('pending','failed')");
      return { examId, liveSessions: sessions.length, sessionsWithProblems: new Set(problems.map((p) => p.sessionId)).size, problems, serviceProblems: svc, outboxBacklog: Number(lag.rows[0].n),
        advice: problems.length ? 'Monitoring gaps are technical until a human decides otherwise; do not treat a missing stream as misconduct.' : null };
    },
  }),
);
