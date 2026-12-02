import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-AI-020', key: 'aiAudit', name: 'AI Audit Trail', status: 'built' },
  (ctx) => ({
    /** Everything AI-derived about one session: indicator events with model provenance, alerts they raised, what reviewers did with them, and the score with its breakdown. */
    async forSession(principal, sessionId) {
      await ctx.svc.rbac.authorize(principal, 'session.view', { sessionId });
      const events = (await ctx.svc.tamperLog.list(sessionId, { limit: 5000 })).filter((e) => e.category === 'ai').map((e) => ({ id: e.id, type: e.type, at: e.occurredAt, confidence: e.confidence, modelRef: e.modelRef, source: e.source }));
      const alerts = (await ctx.db.query("SELECT id, rule_id, kind, severity, confidence, status, created_at, resolved_by, resolved_at, resolution_note FROM proctoring_alerts WHERE session_id=$1 AND kind='ai_indicator'", [sessionId])).rows
        .map((a) => ({ id: a.id, rule: a.rule_id, severity: a.severity, confidence: a.confidence, status: a.status, raisedAt: ms(a.created_at), reviewedBy: a.resolved_by, reviewedAt: ms(a.resolved_at), note: a.resolution_note }));
      const s = (await ctx.db.query('SELECT risk_score, risk_breakdown FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      return { events, alerts, riskScore: s.risk_score, riskBreakdown: pj(s.risk_breakdown), conclusions: 'none: AI output is advisory; findings are made only by human reviewers (see case history)' };
    },
    /** Changes to scoring/threshold/severity rules and AI settings, from the audit log. */
    async ruleChanges(principal, { limit = 200 } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'audit.view')) throw forbidden('audit.view required');
      const rows = (await ctx.db.query("SELECT * FROM proctoring_audit_logs WHERE action LIKE 'policy.%' ORDER BY seq DESC LIMIT $1", [limit])).rows;
      return rows.filter((r) => /rules|"ai"|riskWeights|severityOverrides|minConfidence/.test(JSON.stringify(pj(r.details)) + '')).map((r) => ({ seq: Number(r.seq), at: ms(r.at), actor: r.actor, action: r.action, target: r.target_id, details: pj(r.details) }));
    },
  }),
);
