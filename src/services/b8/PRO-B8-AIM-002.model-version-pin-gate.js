import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-AIM-002', key: 'b8ModelPinGate', name: "Model Version Pin Gate", status: 'built', limitations: "The gate (pin match, digest match, approval present, every decision recorded) is tested. Since Batch 9 the inference path calls the equivalent check itself (PRO-B9-AIM-002); this service remains for callers that run a model by id." },
  (ctx) => ({

    /** The question to ask before any model runs for a workflow: is this exactly the version that was pinned and approved, and is the file on disk the one that was approved? Every answer is recorded. */
    async check(workflow, modelId, { artifactSha256 = null } = {}) {
      let allowed = false; let reason; const pin = await ctx.svc.b5ModelPins.resolve(workflow); if (!pin) reason = 'No model is pinned for this workflow'; else if (pin.modelId !== modelId) reason = `Pinned model is ${pin.name} ${pin.version}, not the one requested`; else if (artifactSha256 && pin.artifactSha256 && artifactSha256 !== pin.artifactSha256) reason = 'The model file does not match the approved digest'; else if (!pin.artifactSha256) reason = 'The pinned model has no recorded digest to check against'; else { const ap = await one(ctx, 'SELECT decision FROM b5_model_approvals WHERE model_id=$1 ORDER BY at DESC LIMIT 1', [modelId]); if (!ap || ap.decision !== 'approved') reason = 'The pinned model has no approval on record'; else { allowed = true; reason = 'Pinned, approved and matching'; } }
      await put(ctx, 'b8_model_pin_checks', { workflow, model_id: modelId || null, allowed: allowed ? 1 : 0, reason, at: nowIso(ctx) }); return { workflow, modelId, allowed, reason };
    },
    async assertAllowed(workflow, modelId, opts) { const r = await this.check(workflow, modelId, opts); if (!r.allowed) throw forbidden(`Model not allowed for ${workflow}: ${r.reason}`, 'model_not_pinned'); return r; },
    async report(p, { days = 7 } = {}) { need(ctx, p, 'models.manage', 'admin.console'); const rows2 = await rows(ctx, 'SELECT workflow,allowed,reason,at FROM b8_model_pin_checks WHERE at>=$1', [iso(ctx.clock.now() - Math.min(90, Math.max(1, Number(days) || 7)) * DAY)]); const by = {}; for (const r of rows2) { const w = (by[r.workflow] ||= { allowed: 0, refused: 0, reasons: {} }); if (Number(r.allowed)) w.allowed++; else { w.refused++; w.reasons[r.reason] = (w.reasons[r.reason] || 0) + 1; } } return { days, workflows: by, pins: await ctx.svc.b5ModelPins.list() }; },
  }),
);
