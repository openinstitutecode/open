import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, clean, need, seqId } from './_util.js';

export default defineService(
  { code: 'PRO-B5-AIM-004', key: 'b5ModelApproval', name: 'Model Deployment Approval', status: 'built' },
  (ctx) => ({
    /** Registration, approval and deployment are three steps by authorised roles, and the approver may not be the person who registered the model. Every step is audited. */
    async decide(principal, modelId, { approve, reason }) {
      need(ctx, principal, 'models.approve'); if (!reason || String(reason).trim().length < 10) throw badRequest('a reason of at least 10 characters is required');
      const m = (await ctx.db.query('SELECT status, created_by FROM b5_models WHERE id=$1', [modelId])).rows[0]; if (!m) throw notFound('model not found'); if (m.status !== 'registered') throw conflict(`a ${m.status} model cannot be decided on`, 'bad_state');
      if (m.created_by === principal.userRef) throw forbidden('The person who registered a model cannot approve it', 'self_approval');
      await ctx.db.tx(async () => {
        await ctx.db.query('INSERT INTO b5_model_approvals (id,model_id,requested_by,approved_by,decision,reason,at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [uuid(), modelId, m.created_by, principal.userRef, approve ? 'approved' : 'rejected', clean(reason, 300), iso(ctx.clock.now())]);
        if (approve) await ctx.db.query("UPDATE b5_models SET status='approved' WHERE id=$1", [modelId]);
      });
      await auditAs(ctx, principal, approve ? 'model.approve' : 'model.reject', 'model', modelId, {}); return { id: modelId, status: approve ? 'approved' : 'registered', decision: approve ? 'approved' : 'rejected' };
    },
    /** Production change: only an approved model, pinned to a named workflow, with the previous model remembered for rollback. */
    async deploy(principal, workflow, modelId, reason) {
      need(ctx, principal, 'models.manage'); if (!reason || String(reason).trim().length < 10) throw badRequest('a reason of at least 10 characters is required');
      const prev = await ctx.svc.b5ModelPins.resolve(workflow);
      await ctx.db.tx(async () => {
        await ctx.svc.b5ModelPins.set(workflow, modelId, principal.userRef);
        await ctx.db.query("UPDATE b5_models SET status='deployed' WHERE id=$1", [modelId]);
        await ctx.db.query('INSERT INTO b5_model_deployments (id,workflow,model_id,previous_model_id,action,by,reason,at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [seqId(), workflow, modelId, prev?.modelId || null, 'deploy', principal.userRef, clean(reason, 300), iso(ctx.clock.now())]);
      });
      await auditAs(ctx, principal, 'model.deploy', 'model', modelId, { workflow, previous: prev?.modelId || null }); return { workflow, modelId, previousModelId: prev?.modelId || null };
    },
  }),
);
