import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-AIM-002', key: 'b5ModelPins', name: 'Model Version Pinning', status: 'built', limitations: 'Pins are stored and resolvable, and set by deploy/rollback. Since Batch 9 every detector sample is checked against its pin and stamped with it (PRO-B9-AIM-002); the pin cannot see which model a browser really ran, only what the device reports.' },
  (ctx) => ({
    /** Internal: only the deploy/rollback services change pins (approved models only). */
    async set(workflow, modelId, by) {
      if (!/^[a-z0-9._-]{3,60}$/.test(workflow)) throw badRequest('workflow must be 3-60 characters of a-z 0-9 . _ -');
      const m = (await ctx.db.query('SELECT status FROM b5_models WHERE id=$1', [modelId])).rows[0]; if (!m) throw notFound('model not found'); if (!['approved', 'deployed'].includes(m.status)) throw badRequest('only an approved model can be pinned', undefined, 'model_not_approved');
      const ex = (await ctx.db.query('SELECT workflow FROM b5_model_pins WHERE workflow=$1', [workflow])).rows[0];
      if (ex) await ctx.db.query('UPDATE b5_model_pins SET model_id=$1, pinned_by=$2, pinned_at=$3 WHERE workflow=$4', [modelId, by, iso(ctx.clock.now()), workflow]); else await ctx.db.query('INSERT INTO b5_model_pins (workflow,model_id,pinned_by,pinned_at) VALUES ($1,$2,$3,$4)', [workflow, modelId, by, iso(ctx.clock.now())]);
    },
    async resolve(workflow) { const r = (await ctx.db.query('SELECT m.id, m.name, m.version, m.artifact_sha256, p.pinned_at FROM b5_model_pins p JOIN b5_models m ON m.id=p.model_id WHERE p.workflow=$1', [workflow])).rows[0]; return r ? { modelId: r.id, name: r.name, version: r.version, artifactSha256: r.artifact_sha256, pinnedAt: r.pinned_at } : null; },
    async list() { return (await ctx.db.query('SELECT p.workflow, m.name, m.version, p.pinned_by, p.pinned_at FROM b5_model_pins p JOIN b5_models m ON m.id=p.model_id ORDER BY p.workflow')).rows; },
  }),
);
