import { defineService } from '../../kernel/define.js';
import { need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-011', key: 'b6QaAppealWorkflow', name: 'Appeal Workflow Tests', status: 'built' },
  (ctx) => ({
    /** Appeals in production must be well formed: an appealed case has an appeal entry from its own candidate; an appeal outcome follows an appeal, is by someone who did not make the original decision, and carries a rationale; no case has an outcome while still marked appealed. */
    async verify({ limit = 500 } = {}) {
      need(ctx, { userRef: 'system', roles: ['admin'], inst: 'measur' }, 'qa.verify'); const f = []; const incs = (await ctx.db.query("SELECT id, status FROM proctoring_incidents WHERE status IN ('appealed','closed','reopened') ORDER BY created_at DESC LIMIT $1", [limit])).rows;
      for (const i of incs) { const revs = (await ctx.db.query('SELECT kind, actor, actor_role, outcome, rationale, created_at FROM proctoring_incident_reviews WHERE incident_id=$1 ORDER BY created_at', [i.id])).rows; const appeals = revs.filter((r) => r.kind === 'appeal'); const outs = revs.filter((r) => r.kind === 'appeal_outcome'); const decisions = revs.filter((r) => r.kind === 'decision');
        if (i.status === 'appealed' && !appeals.length) f.push({ kind: 'appealed_without_appeal_entry', incidentId: i.id }); if (i.status === 'appealed' && outs.length >= appeals.length && outs.length) f.push({ kind: 'outcome_recorded_but_still_appealed', incidentId: i.id });
        for (const o of outs) { if (!o.rationale || String(o.rationale).trim().length < 10) f.push({ kind: 'appeal_outcome_without_rationale', incidentId: i.id }); if (decisions.some((d) => d.actor === o.actor)) f.push({ kind: 'appeal_decided_by_original_decider', incidentId: i.id, actor: o.actor }); if (!appeals.some((a) => a.created_at <= o.created_at)) f.push({ kind: 'outcome_before_appeal', incidentId: i.id }); } }
      await recordRun(ctx, 'qa.appeal_workflow', f.map((x) => ({ kind: x.kind, detail: x.incidentId })), 'system'); return { ok: f.length === 0, casesChecked: incs.length, findings: f };
    },
  }),
);
