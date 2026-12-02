import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

export const PURPOSES = ['model_training', 'model_evaluation', 'fairness_evaluation', 'threshold_calibration'];

export default defineService(
  { code: 'PRO-B6-AIM-019', key: 'b6DatasetGovernance', name: 'Dataset Access Governance', status: 'built' },
  (ctx) => ({
    async register(principal, { name, sensitivity, purpose, owner }) {
      need(ctx, principal, 'datasets.manage'); if (!/^[a-z0-9._-]{3,80}$/.test(String(name))) throw badRequest('name must be 3-80 characters of a-z 0-9 . _ -'); if (!['synthetic', 'internal', 'restricted'].includes(sensitivity)) throw badRequest('sensitivity must be synthetic, internal or restricted');
      if (!PURPOSES.includes(purpose)) throw badRequest(`purpose must be one of ${PURPOSES.join(', ')}`); const id = uuid();
      try { await ctx.db.query("INSERT INTO b6_datasets (id,name,sensitivity,purpose,owner,status,created_at) VALUES ($1,$2,$3,$4,$5,'active',$6)", [id, name, sensitivity, purpose, clean(owner || principal.userRef, 80), iso(ctx.clock.now())]); } catch (e) { if (ctx.db.isUniqueViolation(e)) throw conflict('dataset name already registered', 'duplicate'); throw e; }
      await auditAs(ctx, principal, 'dataset.register', 'dataset', id, { name, sensitivity }); return { id, name }; },
    /** Restricted datasets (anything derived from real candidates) need a time-boxed grant approved by someone other than the grantee; the grantee must state a purpose the dataset allows. */
    async grant(principal, datasetId, { grantee, purpose, days = 30 }) {
      need(ctx, principal, 'datasets.manage'); const d = (await ctx.db.query("SELECT * FROM b6_datasets WHERE id=$1 AND status='active'", [datasetId])).rows[0]; if (!d) throw notFound('dataset not found'); if (!grantee) throw badRequest('grantee required');
      if (grantee === principal.userRef) throw forbidden('you cannot grant yourself access', 'self_grant'); if (purpose !== d.purpose) throw badRequest(`this dataset may only be used for ${d.purpose}`);
      const d2 = Math.min(Math.max(1, Number(days) || 30), d.sensitivity === 'restricted' ? 90 : 365); const id = uuid(); const now = ctx.clock.now();
      await ctx.db.query('INSERT INTO b6_dataset_grants (id,dataset_id,grantee,purpose,granted_by,expires_at,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, datasetId, grantee, purpose, principal.userRef, iso(now + d2 * 86400000), iso(now)]); await auditAs(ctx, principal, 'dataset.grant', 'dataset', datasetId, { grantee, days: d2 }); return { id, expiresAt: iso(now + d2 * 86400000) }; },
    async revoke(principal, grantId) { need(ctx, principal, 'datasets.manage'); const r = await ctx.db.query('UPDATE b6_dataset_grants SET revoked_at=$1 WHERE id=$2 AND revoked_at IS NULL', [iso(ctx.clock.now()), grantId]); if (!r.rowCount) throw notFound('active grant not found'); await auditAs(ctx, principal, 'dataset.revoke', 'grant', grantId, {}); return { revoked: true }; },
    /** Every access decision is logged, allowed or not. Synthetic data needs no grant. */
    async access(principal, datasetId, action = 'read') {
      const d = (await ctx.db.query('SELECT * FROM b6_datasets WHERE id=$1', [datasetId])).rows[0]; const log = (allowed, reason) => ctx.db.query('INSERT INTO b6_dataset_access_log (id,dataset_id,actor,action,allowed,reason,at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [uuid(), datasetId, principal.userRef, action, allowed ? 1 : 0, reason, iso(ctx.clock.now())]);
      if (!d || d.status !== 'active') { await log(false, 'unknown_or_retired'); throw notFound('dataset not found'); } if (d.sensitivity === 'synthetic') { await log(true, 'synthetic'); return { allowed: true }; }
      const g = (await ctx.db.query('SELECT id FROM b6_dataset_grants WHERE dataset_id=$1 AND grantee=$2 AND revoked_at IS NULL AND expires_at > $3 LIMIT 1', [datasetId, principal.userRef, iso(ctx.clock.now())])).rows[0];
      if (!g) { await log(false, 'no_active_grant'); throw forbidden('no active grant for this dataset', 'dataset_access_denied'); } await log(true, 'grant'); return { allowed: true, grantId: g.id }; },
    async accessLog(datasetId, limit = 200) { return (await ctx.db.query('SELECT actor, action, allowed, reason, at FROM b6_dataset_access_log WHERE dataset_id=$1 ORDER BY at DESC LIMIT $2', [datasetId, limit])).rows; },
    async list() { return (await ctx.db.query('SELECT id, name, sensitivity, purpose, owner, status FROM b6_datasets ORDER BY name')).rows; },
  }),
);
