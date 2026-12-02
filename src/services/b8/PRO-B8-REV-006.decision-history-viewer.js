import { defineService } from '../../kernel/define.js';
import { need, incidentFor, rows } from './_b8.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';

const FIELDS = ['finding', 'consequence', 'rationale'];
export default defineService(
  { code: 'PRO-B8-REV-006', key: 'b8RevDecisions', name: 'Decision History Viewer', status: 'ui_untested', limitations: 'Version chain, diffs and reversal marking are tested through the API; the viewer page was NOT opened in a browser.' },
  (ctx) => ({
    async history(p, incidentId) {
      need(ctx, p, 'review.workspace'); await incidentFor(ctx, p, incidentId);
      const v = await rows(ctx, 'SELECT * FROM b5_decisions WHERE incident_id=$1 ORDER BY version', [incidentId]); const reopen = await rows(ctx, 'SELECT reopened_by,authority_ref,reason,prior_status,at FROM b5_case_reopenings WHERE incident_id=$1 ORDER BY at', [incidentId]);
      const versions = v.map((d, i) => { const prev = v[i - 1]; const changed = prev ? FIELDS.filter((f) => (prev[f] ?? null) !== (d[f] ?? null)) : FIELDS; return { version: Number(d.version), finding: d.finding, consequence: d.consequence, rationale: d.rationale, decidedBy: d.decided_by, supersedes: d.supersedes, changeReason: d.change_reason, at: ms(d.created_at), changed, reversal: !!prev && prev.finding !== d.finding, harsher: !!prev && d.consequence !== prev.consequence && prev.consequence === 'none' }; });
      return { incidentId, current: versions.length ? versions[versions.length - 1].version : null, versions, reopenings: reopen, reversals: versions.filter((x) => x.reversal).length, unexplainedChanges: versions.filter((x) => x.version > 1 && !x.changeReason).map((x) => x.version) };
    },
    async compare(p, incidentId, a, b) {
      const h = await this.history(p, incidentId); const A = h.versions.find((x) => x.version === Number(a)); const B = h.versions.find((x) => x.version === Number(b)); if (!Number.isInteger(Number(a)) || !Number.isInteger(Number(b))) throw badRequest('versions must be integers'); if (!A || !B) throw notFound('No such decision version');
      return { incidentId, from: A.version, to: B.version, differences: FIELDS.filter((f) => A[f] !== B[f]).map((f) => ({ field: f, before: A[f], after: B[f] })) };
    },
  }),
);
