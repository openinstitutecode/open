import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-LIVE-003', key: 'riskQueue', name: 'Risk-Prioritized Queue', status: 'built' },
  (ctx) => ({
    /**
     * Review queue of sessions with open alerts, highest review-priority first. Strong/observed signals and weak model estimates are
     * counted separately and shown separately; a session with only weak estimates ranks below one with a single observed problem.
     */
    async forExam(principal, examId) {
      const all = ctx.svc.rbac.hasPermission(principal, 'queue.view');
      const sessions = (await ctx.db.query("SELECT * FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2 AND state IN ('active','paused','disconnected','locked','waiting','admitted')", [examId, principal.inst])).rows;
      const out = [];
      for (const s of sessions) {
        if (!all) { const a = await ctx.svc.assignment.current(s.id); if (a?.invigilator !== principal.userRef) continue; }
        const alerts = (await ctx.db.query("SELECT * FROM proctoring_alerts WHERE session_id=$1 AND status='open'", [s.id])).rows;
        if (!alerts.length) continue;
        const rank = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };
        const strong = alerts.filter((a) => a.kind !== 'ai_indicator' || (a.confidence ?? 0) >= 0.85);
        const weak = alerts.filter((a) => !strong.includes(a));
        out.push({
          sessionId: s.id, studentRef: s.student_ref, riskScore: s.risk_score, state: s.state,
          strongSignals: strong.length, weakIndicators: weak.length, topSeverity: alerts.reduce((m, a) => (rank[a.severity] > rank[m] ? a.severity : m), 'info'),
          oldestOpenAgeMs: ctx.clock.now() - Math.min(...alerts.map((a) => ms(a.created_at))),
          alerts: alerts.map((a) => ({ id: a.id, kind: a.kind, severity: a.severity, title: a.title, confidence: a.confidence, tier: weak.includes(a) ? 'weak_indicator' : 'signal' })),
        });
      }
      return out.sort((a, b) => (b.strongSignals > 0) - (a.strongSignals > 0) || rank2(b.topSeverity) - rank2(a.topSeverity) || b.riskScore - a.riskScore || b.oldestOpenAgeMs - a.oldestOpenAgeMs);
    },
  }),
);
const rank2 = (s) => ({ info: 0, low: 1, medium: 2, high: 3, critical: 4 }[s]);
