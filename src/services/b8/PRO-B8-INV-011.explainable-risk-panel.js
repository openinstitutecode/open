import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows } from './_b8.js';
import { pj } from '../../kernel/util.js';

const band = (c) => (c === null || c === undefined ? 'not stated' : c < 0.5 ? 'low confidence' : c < 0.8 ? 'moderate confidence' : 'high confidence');
export default defineService(
  { code: 'PRO-B8-INV-011', key: 'b8InvRisk', name: 'Explainable Risk Panel', status: 'ui_untested', limitations: 'Explanations are built from stored alert data and tested through the API; the panel was NOT opened in a browser. Wording of explanations for real detector output depends on the detectors, which were not run here.' },
  (ctx) => ({
    /** Each indicator is shown with what was observed, how sure the detector was, and what it does not prove. There is deliberately no combined "cheating score" and no verdict. */
    async panel(p, sessionId) {
      need(ctx, p, 'live.board.view'); await oneScoped(ctx, p, sessionId); const alerts = await rows(ctx, "SELECT id,rule_id,kind,severity,title,explanation,confidence,status,created_at FROM proctoring_alerts WHERE session_id=$1 ORDER BY created_at", [sessionId]);
      const items = alerts.map((a) => { const ex = pj(a.explanation, {}) || {}; const facts = Object.entries(ex).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => ({ factor: k.replace(/_/g, ' '), value: v })); return { id: a.id, title: a.title, severity: a.severity, status: a.status, source: a.kind === 'ai_indicator' ? 'automated indicator' : a.kind === 'technical' ? 'technical check' : 'reviewer', observed: facts.length ? facts : [{ factor: 'detail', value: 'No further detail was stored' }], confidence: a.confidence, confidenceBand: band(a.confidence), doesNotShow: a.kind === 'ai_indicator' ? 'This is a prompt to look, not evidence of misconduct. People look away, move and have noise around them for many ordinary reasons.' : 'A technical signal says nothing about what the candidate did.', at: a.created_at }; });
      const bySource = items.reduce((m, i) => ({ ...m, [i.source]: (m[i.source] || 0) + 1 }), {}); return { sessionId, advisoryNotice: 'Indicators help you decide where to look. Only a human review can reach a finding.', combinedScore: null, indicators: items, counts: { total: items.length, open: items.filter((i) => i.status === 'open').length, bySource }, humanActions: ['Watch the live feed or timeline', 'Send a standard message', 'Open an incident if there is a concern'] };
    },
  }),
);
