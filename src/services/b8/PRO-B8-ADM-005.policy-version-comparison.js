import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-005', key: 'b8AdmPolicyDiff', name: "Policy Version Comparison", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** What changed between two versions of a policy, key by key, with the intrusive changes called out. */
    async compare(p, policyId, a, b) {
      need(ctx, p, 'policy.view', 'policy.edit'); const pol = await one(ctx, 'SELECT id FROM proctoring_policies WHERE id=$1 AND institution_id=$2', [policyId, p.inst]); if (!pol) throw notFound('No such policy'); const get = async (v) => { const r = await one(ctx, 'SELECT version,settings,change_note,created_by,created_at FROM proctoring_policy_versions WHERE policy_id=$1 AND version=$2', [policyId, Number(v)]); if (!r) throw notFound(`No version ${v}`); return r; };
      const A = await get(a), B = await get(b); const sa = pj(A.settings, {}), sb = pj(B.settings, {}); const flat = (o, pre = '') => Object.entries(o || {}).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? flat(v, `${pre}${k}.`) : [[`${pre}${k}`, v]])); const fa = new Map(flat(sa)), fb = new Map(flat(sb));
      const keys = [...new Set([...fa.keys(), ...fb.keys()])].sort(); const changes = keys.filter((k) => JSON.stringify(fa.get(k)) !== JSON.stringify(fb.get(k))).map((k) => ({ key: k, from: fa.get(k) ?? null, to: fb.get(k) ?? null }));
      const INTRUSIVE = /(webcam|secondaryCamera|audio|screen)\.(mode|liveView|record)/; const RANK = { off: 0, false: 0, null: 0, undefined: 0, optional: 1, true: 1, required: 2 }; const rank = (v) => (v in RANK ? RANK[v] : 1); const intrusive = changes.filter((c) => INTRUSIVE.test(c.key) && rank(String(c.to)) > rank(String(c.from))); return { policyId, from: { version: Number(A.version), by: A.created_by, note: A.change_note, at: A.created_at }, to: { version: Number(B.version), by: B.created_by, note: B.change_note, at: B.created_at }, changes, intrusiveIncreases: intrusive, needsImpactAssessment: intrusive.length > 0 };
    },
  }),
);
