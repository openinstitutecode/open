import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-007', key: 'b8AdmPolicyActivation', name: "Policy Activation and Rollback", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Activation publishes a draft as the next version, refusing if the policy moved on since the draft began. Rollback never rewrites history: it publishes the old settings as a new version. Both need a typed confirmation. */
    async activate(p, draftId, confirmationId) {
      need(ctx, p, 'policy.edit'); const d = await one(ctx, "SELECT * FROM b8_policy_drafts WHERE id=$1 AND status='draft'", [draftId]); if (!d || d.author !== p.userRef) throw notFound('No such draft'); await ctx.svc.b8UxConfirm.assertConfirmed(p, confirmationId, 'policy.rollback', d.policy_id);
      const pol = await one(ctx, 'SELECT * FROM proctoring_policies WHERE id=$1', [d.policy_id]); if (Number(pol.current_version) !== Number(d.base_version)) throw conflict('The policy changed after your draft began; start a new draft', 'policy_moved_on', { currentVersion: Number(pol.current_version) });
      if (!String(d.note || '').trim()) throw badRequest('A change note is required before activation', null, 'note_required');
      const r = await ctx.svc.configManagement.upsert(p, { level: pol.scope_level, scopeRef: pol.scope_ref, name: pol.name, settings: pj(d.settings, {}), changeNote: d.note, expectedVersion: Number(d.base_version) }); await ctx.db.query("UPDATE b8_policy_drafts SET status='activated', updated_at=$1 WHERE id=$2", [nowIso(ctx), draftId]); await put(ctx, 'b8_admin_changes', { actor: p.userRef, area: 'policy', target: d.policy_id, before: { version: Number(d.base_version) }, after: { version: r.version ?? Number(d.base_version) + 1 }, note: d.note, at: nowIso(ctx) }); return r;
    },
    async rollback(p, policyId, toVersion, confirmationId, note) {
      need(ctx, p, 'policy.edit'); await ctx.svc.b8UxConfirm.assertConfirmed(p, confirmationId, 'policy.rollback', policyId); const pol = await one(ctx, 'SELECT * FROM proctoring_policies WHERE id=$1 AND institution_id=$2', [policyId, p.inst]); if (!pol) throw notFound('No such policy'); const old = await one(ctx, 'SELECT settings FROM proctoring_policy_versions WHERE policy_id=$1 AND version=$2', [policyId, Number(toVersion)]); if (!old) throw notFound('No such version'); if (Number(toVersion) === Number(pol.current_version)) throw conflict('That is already the current version', 'already_current'); if (String(note || '').trim().length < 10) throw badRequest('Say why you are rolling back (at least 10 characters)');
      const r = await ctx.svc.configManagement.upsert(p, { level: pol.scope_level, scopeRef: pol.scope_ref, name: pol.name, settings: pj(old.settings, {}), changeNote: `Rollback to version ${toVersion}: ${String(note).trim()}`, expectedVersion: Number(pol.current_version) }); await put(ctx, 'b8_admin_changes', { actor: p.userRef, area: 'policy', target: policyId, before: { version: Number(pol.current_version) }, after: { restoredFrom: Number(toVersion) }, note, at: nowIso(ctx) }); return r;
    },
  }),
);
