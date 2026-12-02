import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, put, rows, nowIso } from './_util.js';

/** PROCTOR_AI_RATES = {"model-name": {"perCallMicro": 40, "perUnitMicro": 0}, "default": {...}} in millionths of the currency unit. */
const rates = () => { try { return JSON.parse(process.env.PROCTOR_AI_RATES || '{}'); } catch { return {}; } };

export default defineService(
  { code: 'PRO-B7-AIM-025', key: 'b7AiCost', name: 'AI Cost Attribution', status: 'built' },
  (ctx) => ({
    rateFor(model) { const r = rates(); const x = r[model] || r.default || null; return x ? { perCallMicro: Number(x.perCallMicro) || 0, perUnitMicro: Number(x.perUnitMicro) || 0, known: true } : { perCallMicro: 0, perUnitMicro: 0, known: false }; },
    /** One inference attributed to a model, capability, exam and session. Units are model-specific (frames, seconds of audio). Without a configured rate the usage is still recorded at zero cost and flagged, never invented. */
    async record({ model, capability, examId = null, sessionId = null, units = 1 }) {
      if (!model || !capability) throw badRequest('model and capability required'); if (!Number.isInteger(units) || units < 1) throw badRequest('units must be a positive integer'); const r = this.rateFor(model); const cost = r.perCallMicro + r.perUnitMicro * units;
      await put(ctx, 'b7_ai_usage', { model: String(model).slice(0, 80), capability: String(capability).slice(0, 60), exam_id: examId, session_id: sessionId, units, cost_micro: cost, at: nowIso(ctx) }); return { costMicro: cost, rateKnown: r.known };
    },
    async report(principal, { by = 'exam', sinceIso = null } = {}) {
      need(ctx, principal, 'report.view'); const col = { exam: 'exam_id', model: 'model', capability: 'capability' }[by]; if (!col) throw badRequest('by must be exam, model or capability');
      const r = await rows(ctx, `SELECT ${col} AS key, COUNT(*) AS calls, SUM(units) AS units, SUM(cost_micro) AS cost FROM b7_ai_usage ${sinceIso ? 'WHERE at >= $1' : ''} GROUP BY ${col} ORDER BY SUM(cost_micro) DESC`, sinceIso ? [sinceIso] : []);
      return { by, rows: r.map((x) => ({ key: x.key, calls: Number(x.calls), units: Number(x.units), cost: Number(x.cost) / 1e6 })), total: r.reduce((a, x) => a + Number(x.cost), 0) / 1e6, ratesConfigured: Object.keys(rates()).length > 0 };
    },
  }),
);
