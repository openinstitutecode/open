import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, clean, need, seqId } from './_util.js';

export default defineService(
  { code: 'PRO-B5-AIM-005', key: 'b5ModelRollback', name: 'Model Rollback', status: 'built' },
  (ctx) => ({
    /** Restores the model that was serving before the latest deployment of the workflow — which was approved when it was deployed. The rolled-back model is retired so it cannot be re-pinned without a new approval. */
    async rollback(principal, workflow, reason) {
      need(ctx, principal, 'models.manage'); if (!reason || String(reason).trim().length < 10) throw badRequest('a reason of at least 10 characters is required');
      const last = (await ctx.db.query("SELECT model_id, previous_model_id FROM b5_model_deployments WHERE workflow=$1 AND action='deploy' ORDER BY at DESC, id DESC LIMIT 1", [workflow])).rows[0];
      const cur = await ctx.svc.b5ModelPins.resolve(workflow); if (!last || !last.previous_model_id) throw conflict('there is no earlier approved model to roll back to', 'no_previous_model');
      if (cur?.modelId !== last.model_id) throw conflict('the pinned model is not the latest deployment; resolve manually', 'pin_changed');
      const prev = (await ctx.db.query('SELECT status FROM b5_models WHERE id=$1', [last.previous_model_id])).rows[0]; if (!prev || prev.status === 'retired') throw conflict('the previous model is no longer eligible', 'previous_retired');
      await ctx.db.tx(async () => {
        await ctx.svc.b5ModelPins.set(workflow, last.previous_model_id, principal.userRef);
        await ctx.db.query("UPDATE b5_models SET status='retired' WHERE id=$1", [last.model_id]);
        await ctx.db.query('INSERT INTO b5_model_deployments (id,workflow,model_id,previous_model_id,action,by,reason,at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [seqId(), workflow, last.previous_model_id, last.model_id, 'rollback', principal.userRef, clean(reason, 300), iso(ctx.clock.now())]);
      });
      await auditAs(ctx, principal, 'model.rollback', 'model', last.previous_model_id, { workflow, from: last.model_id }); return { workflow, restoredModelId: last.previous_model_id, retiredModelId: last.model_id };
    },
  }),
);
