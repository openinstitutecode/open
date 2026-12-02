import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

export default defineService(
  { code: 'PRO-B5-AIM-014', key: 'b5Thresholds', name: 'Threshold Versioning', status: 'built' },
  (ctx) => ({
    /** Alert/confidence thresholds are versioned and need a second person's approval before they become active. Values are fractions between 0 and 1. */
    async propose(principal, { ruleRef, value, reason }) {
      need(ctx, principal, 'models.manage'); if (!/^[a-z0-9._:-]{3,80}$/i.test(String(ruleRef))) throw badRequest('ruleRef is required'); if (typeof value !== 'number' || !(value >= 0 && value <= 1)) throw badRequest('value must be a number between 0 and 1'); if (!reason || String(reason).trim().length < 10) throw badRequest('a reason of at least 10 characters is required');
      const v = Number((await ctx.db.query('SELECT COALESCE(MAX(version),0) AS v FROM b5_threshold_versions WHERE rule_ref=$1', [ruleRef])).rows[0].v) + 1; const id = uuid();
      await ctx.db.query("INSERT INTO b5_threshold_versions (id,rule_ref,version,value,proposed_by,status,reason,created_at) VALUES ($1,$2,$3,$4,$5,'proposed',$6,$7)", [id, ruleRef, v, value, principal.userRef, clean(reason, 300), iso(ctx.clock.now())]);
      await auditAs(ctx, principal, 'threshold.propose', 'threshold', id, { ruleRef, version: v, value }); return { id, ruleRef, version: v, status: 'proposed' };
    },
    async approve(principal, id, { approve = true } = {}) {
      need(ctx, principal, 'models.approve'); const t = (await ctx.db.query('SELECT * FROM b5_threshold_versions WHERE id=$1', [id])).rows[0]; if (!t) throw notFound('threshold version not found'); if (t.status !== 'proposed') throw conflict(`a ${t.status} threshold cannot be decided on`, 'bad_state');
      if (t.proposed_by === principal.userRef) throw forbidden('The proposer cannot approve their own threshold', 'self_approval');
      await ctx.db.tx(async () => {
        if (approve) { await ctx.db.query("UPDATE b5_threshold_versions SET status='superseded' WHERE rule_ref=$1 AND status='active'", [t.rule_ref]); await ctx.db.query("UPDATE b5_threshold_versions SET status='active', approved_by=$1 WHERE id=$2", [principal.userRef, id]); }
        else await ctx.db.query("UPDATE b5_threshold_versions SET status='rejected', approved_by=$1 WHERE id=$2", [principal.userRef, id]);
      });
      await auditAs(ctx, principal, approve ? 'threshold.approve' : 'threshold.reject', 'threshold', id, { ruleRef: t.rule_ref }); return { id, status: approve ? 'active' : 'rejected' };
    },
    /** The value in force (falls back to the supplied default when no approved version exists). */
    async active(ruleRef, fallback = null) { const r = (await ctx.db.query("SELECT value, version FROM b5_threshold_versions WHERE rule_ref=$1 AND status='active'", [ruleRef])).rows[0]; return r ? { value: Number(r.value), version: Number(r.version) } : { value: fallback, version: 0 }; },
    async history(ruleRef) { return (await ctx.db.query('SELECT version, value, status, proposed_by, approved_by, reason, created_at FROM b5_threshold_versions WHERE rule_ref=$1 ORDER BY version DESC', [ruleRef])).rows; },
  }),
);
