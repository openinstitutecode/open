import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';

const STALE_MS = 120000;

export default defineService(
  { code: 'PRO-AI-018', key: 'aiHealth', name: 'Model Failure Handling', status: 'built' },
  (ctx) => ({
    /** A detector (client-side or external service) reports its own health; the report is stored with PRO-CORE-010. */
    async report(model, status, detail = {}) {
      if (!model || !['ok', 'degraded', 'down'].includes(status)) throw badRequest('model and status (ok|degraded|down) required');
      await ctx.svc.health.report(`ai:${model}`, status, detail);
      if (status === 'down') await ctx.svc.opsAlerts.raise('ai_model_down', `ai:${model}`, { model, ...detail });
      else await ctx.svc.opsAlerts.resolve('ai_model_down', `ai:${model}`);
    },
    /**
     * What may be said about AI coverage for a session: a model that reported down/stale is listed as UNAVAILABLE.
     * No detection results are ever synthesised to fill the gap; reviewers see "no AI coverage", not "no problems".
     */
    async coverage() {
      const snap = (await ctx.svc.health.snapshot()).filter((h) => h.service.startsWith('ai:'));
      if (!snap.length) return { available: false, reason: 'no_detector_registered', models: [] };
      const models = snap.map((h) => ({ model: h.service.slice(3), status: ctx.clock.now() - h.checkedAt > STALE_MS ? 'stale' : h.status }));
      return { available: models.some((m) => m.status === 'ok'), models };
    },
  }),
);
