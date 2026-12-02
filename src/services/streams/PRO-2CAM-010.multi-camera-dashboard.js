import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-2CAM-010', key: 'multiCameraDashboard', name: 'Multi-Camera Dashboard', status: 'built', },
  (ctx) => ({
    async forExam(principal, examId) {
      if (!ctx.svc.rbac.hasPermission(principal, 'live.board.view')) throw forbidden('live.board.view required');
      const sessions = (await ctx.db.query("SELECT id, student_ref, state, policy_snapshot FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2 AND state IN ('active','paused','disconnected','locked','admitted')", [examId, principal.inst])).rows;
      const now = ctx.clock.now(); const out = [];
      for (const s of sessions) {
        const st = (await ctx.db.query('SELECT kind, state, last_frame_at FROM proctoring_streams WHERE session_id=$1', [s.id])).rows;
        out.push({ sessionId: s.id, studentRef: s.student_ref, state: s.state, lowBandwidth: !!pj(s.policy_snapshot).lowBandwidth?.forced,
          streams: Object.fromEntries(st.map((r) => [r.kind, { state: r.state, lastFrameAgeMs: r.last_frame_at ? now - ms(r.last_frame_at) : null }])) });
      }
      const problems = out.filter((o) => Object.values(o.streams).some((v) => ['lost', 'expected'].includes(v.state))).length;
      return { examId, sessions: out, summary: { total: out.length, withStreamProblems: problems } };
    },
  }),
);
