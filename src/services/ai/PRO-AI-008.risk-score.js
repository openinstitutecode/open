import { defineService } from '../../kernel/define.js';
import { EVENTS, severityRank } from '../../kernel/events.js';
import { clamp, j, pj } from '../../kernel/util.js';

/** Documented default weights per severity; exams may override via policy rules.riskWeights. */
export const DEFAULT_WEIGHTS = { info: 0, low: 1, medium: 3, high: 8, critical: 15 };
const TECH_DISCOUNT = 0.25; // technical events add little to review priority (PRO-RUL-005/015)

export default defineService(
  { code: 'PRO-AI-008', key: 'riskScore', name: 'Configurable Risk Score', status: 'built' },
  (ctx) => ({
    /**
     * Review-PRIORITY score 0-100 from stored events: Σ weight(severity) × confidence-weight × category factor,
     * with per-type diminishing returns (the 5th identical event adds less than the 1st) and a hard cap. It orders the
     * review queue; it is NOT a finding and has no effect on results (PRO-AI-014 / PRO-INTG-008).
     * Returns the breakdown so every point of the score is explainable (PRO-AI-009).
     */
    async compute(sessionId) {
      const s = (await ctx.db.query('SELECT policy_snapshot FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const weights = { ...DEFAULT_WEIGHTS, ...(pj(s.policy_snapshot).rules?.riskWeights || {}) };
      const events = await ctx.svc.tamperLog.list(sessionId, { limit: 5000 });
      const seen = {};
      const parts = [];
      let total = 0;
      for (const e of events) {
        const base = weights[e.severity] ?? 0;
        if (!base) continue;
        seen[e.type] = (seen[e.type] || 0) + 1;
        const diminishing = 1 / Math.sqrt(seen[e.type]);
        const cat = e.category === 'technical' ? TECH_DISCOUNT : 1;
        const pts = base * ctx.svc.confidence.weight(e) * cat * diminishing;
        total += pts;
        parts.push({ type: e.type, severity: e.severity, band: ctx.svc.confidence.band(e), points: Math.round(pts * 100) / 100 });
      }
      const score = Math.round(clamp(total, 0, 100) * 10) / 10;
      const top = Object.entries(parts.reduce((m, p) => { m[p.type] = (m[p.type] || 0) + p.points; return m; }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([type, points]) => ({ type, points: Math.round(points * 100) / 100 }));
      const breakdown = { score, rawTotal: Math.round(total * 100) / 100, eventCount: events.length, contributors: top, weights, advisory: 'review_priority_only_not_a_finding' };
      await ctx.db.query('UPDATE proctoring_sessions SET risk_score=$1, risk_breakdown=$2 WHERE id=$3', [score, j(breakdown), sessionId]);
      return breakdown;
    },
    /** Recompute for all live sessions (scheduler). */
    async recomputeLive() {
      const rows = (await ctx.db.query("SELECT id FROM proctoring_sessions WHERE state IN ('active','paused','disconnected','locked')")).rows;
      for (const r of rows) await this.compute(r.id);
      return { updated: rows.length };
    },
  }),
);
