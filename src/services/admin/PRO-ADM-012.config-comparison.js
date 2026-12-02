import { defineService } from '../../kernel/define.js';
import { getPath, leafPaths, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-ADM-012', key: 'configComparison', name: 'Configuration Comparison', status: 'built' },
  (ctx) => ({
    /** Leaf-by-leaf difference of two settings objects. */
    diff(a, b) {
      const paths = new Set([...leafPaths(a), ...leafPaths(b)].map(([p]) => p));
      return [...paths].map((p) => ({ path: p, a: getPath(a, p), b: getPath(b, p) })).filter((d) => JSON.stringify(d.a) !== JSON.stringify(d.b)).sort((x, y) => x.path.localeCompare(y.path));
    },
    /** Compare the policies two exams (or two sessions' frozen snapshots) would run under; flags differences that loosen oversight. */
    async compareExams(institutionId, examA, examB, studentRef = '__none__') {
      const [ra, rb] = await Promise.all([examA, examB].map((e) => ctx.svc.policyInheritance.resolve({ institutionId, examId: e, studentRef })));
      return this.annotate(this.diff(ra.settings, rb.settings));
    },
    async compareSessions(idA, idB) {
      const rows = await Promise.all([idA, idB].map(async (id) => (await ctx.db.query('SELECT policy_snapshot FROM proctoring_sessions WHERE id=$1', [id])).rows[0]));
      return this.annotate(this.diff(pj(rows[0].policy_snapshot), pj(rows[1].policy_snapshot)));
    },
    annotate(diffs) {
      const strict = { 'lockdown.mode': { none: 0, seb: 1 }, 'webcam.mode': { off: 0, optional: 1, required: 2 }, 'microphone.mode': { off: 0, optional: 1, required: 2 }, 'screen.mode': { off: 0, optional: 1, required: 2 }, 'secondaryCamera.mode': { off: 0, optional: 1, required: 2 } };
      return diffs.map((d) => {
        const rank = strict[d.path];
        return { ...d, direction: rank ? (rank[d.b] ?? 0) < (rank[d.a] ?? 0) ? 'b_less_strict' : 'b_stricter' : 'changed' };
      });
    },
  }),
);
