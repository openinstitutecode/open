import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-AI-009', key: 'explain', name: 'Explainable Alerts', status: 'built' },
  (ctx) => ({
    /** Plain-language account of WHY an alert exists: the rule, each contributing event with its confidence band, and the limits of the evidence. */
    async forAlert(alertId) {
      const a = (await ctx.db.query('SELECT * FROM proctoring_alerts WHERE id=$1', [alertId])).rows[0];
      if (!a) throw notFound('alert not found');
      const exp = pj(a.explanation, {});
      const contributing = [];
      for (const c of exp.contributingEvents || []) {
        const e = (await ctx.db.query('SELECT * FROM proctoring_events WHERE id=$1', [c.id])).rows[0];
        if (!e) continue;
        const ev = { category: e.category, confidence: e.confidence };
        contributing.push({ eventId: e.id, seq: Number(e.seq), type: e.type, at: ms(e.occurred_at), source: e.source, confidenceBand: ctx.svc.confidence.band(ev), confidence: e.confidence, model: pj(e.model_ref), payload: pj(e.payload) });
      }
      const ai = contributing.some((c) => c.confidenceBand !== 'observed');
      return {
        alertId, rule: a.rule_id, kind: a.kind, severity: a.severity, title: a.title, status: a.status, contributing,
        limits: ai ? 'Contains model estimates. They show something may deserve a look; they do not show what happened or why, and can be wrong (lighting, camera angle, disability, shared rooms).' : 'Based on directly observed platform events. A technical problem is not evidence of misconduct.',
        otherExplanationsToConsider: a.kind === 'technical' ? ['network or device fault', 'permissions changed by the system', 'battery/power saving'] : ['candidate looked away to think', 'ambient noise', 'camera angle or lighting', 'assistive technology in use'],
      };
    },
  }),
);
