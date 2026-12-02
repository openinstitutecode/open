import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-004', key: 'b8AdmPolicyEditor', name: "Proctoring Policy Editor", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Edits happen in a draft that remembers the version it started from. If someone else publishes first, the draft can no longer be activated over their change. */
    async start(p, policyId) {
      need(ctx, p, 'policy.edit'); const pol = await one(ctx, 'SELECT * FROM proctoring_policies WHERE id=$1 AND institution_id=$2', [policyId, p.inst]); if (!pol) throw notFound('No such policy'); const open = await one(ctx, "SELECT id FROM b8_policy_drafts WHERE policy_id=$1 AND author=$2 AND status='draft'", [policyId, p.userRef]); if (open) return { id: open.id, resumed: true };
      const id = await put(ctx, 'b8_policy_drafts', { policy_id: policyId, base_version: Number(pol.current_version), settings: pj(pol.settings, {}), note: '', author: p.userRef, status: 'draft', created_at: nowIso(ctx), updated_at: nowIso(ctx) }); return { id, baseVersion: Number(pol.current_version), settings: pj(pol.settings, {}) };
    },
    async save(p, draftId, { settings, note = '' }) {
      need(ctx, p, 'policy.edit'); const d = await one(ctx, "SELECT * FROM b8_policy_drafts WHERE id=$1 AND status='draft'", [draftId]); if (!d || d.author !== p.userRef) throw notFound('No such draft'); if (!settings || typeof settings !== 'object') throw badRequest('settings must be an object');
      const problems = ctx.svc.featureToggles.validate(settings, { partial: true }).filter((q) => q.severity === 'error'); if (problems.length) throw badRequest('Settings are not valid', { problems }, 'invalid_settings');
      await ctx.db.query('UPDATE b8_policy_drafts SET settings=$1, note=$2, updated_at=$3 WHERE id=$4', [j(settings), String(note).slice(0, 300), nowIso(ctx), draftId]); return { id: draftId, saved: true };
    },
    async status(p, draftId) { need(ctx, p, 'policy.edit', 'policy.view'); const d = await one(ctx, 'SELECT d.*, pol.current_version FROM b8_policy_drafts d JOIN proctoring_policies pol ON pol.id=d.policy_id WHERE d.id=$1', [draftId]); if (!d) throw notFound('No such draft'); return { id: d.id, policyId: d.policy_id, baseVersion: Number(d.base_version), currentVersion: Number(d.current_version), behind: Number(d.current_version) > Number(d.base_version), status: d.status, settings: pj(d.settings, {}), note: d.note }; },
    async discard(p, draftId) { need(ctx, p, 'policy.edit'); await ctx.db.query("UPDATE b8_policy_drafts SET status='discarded', updated_at=$1 WHERE id=$2 AND author=$3 AND status='draft'", [nowIso(ctx), draftId, p.userRef]); return { ok: true }; },
  }),
);
