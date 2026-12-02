import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { need, one } from './_util.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-QA-030', key: 'b7RegressionComparison', name: 'Regression Comparison', status: 'built' },
  (ctx) => ({
    /** Compares two recorded runs by test name: tests that passed before and now fail (regressions), tests that vanished (removed or renamed: never assumed harmless), new tests, tests fixed, and whether the source tree changed. */
    async compare(principal, fromId, toId) {
      need(ctx, principal, 'qa.verify'); if (!fromId || !toId) throw badRequest('fromId and toId required'); const [a, b] = await Promise.all([fromId, toId].map((id) => one(ctx, 'SELECT * FROM b7_test_runs WHERE id=$1', [id]))); if (!a || !b) throw notFound('Unknown test run');
      const ap = new Set(pj(a.passed_names, [])), af = new Set(pj(a.failed_names, [])), bp = new Set(pj(b.passed_names, [])), bf = new Set(pj(b.failed_names, [])); const all = new Set([...ap, ...af]); const now = new Set([...bp, ...bf]);
      const regressions = [...ap].filter((n) => bf.has(n)), fixed = [...af].filter((n) => bp.has(n)), removed = [...all].filter((n) => !now.has(n)), added = [...now].filter((n) => !all.has(n));
      return { from: { id: a.id, at: a.at, passed: Number(a.passed), failed: Number(a.failed) }, to: { id: b.id, at: b.at, passed: Number(b.passed), failed: Number(b.failed) }, sourceChanged: a.tree_hash !== b.tree_hash, regressions, fixed, removed, added, verdict: regressions.length ? 'regressed' : removed.length ? 'tests_removed' : bf.size ? 'still_failing' : 'ok' };
    },
    async latestPair(principal) { need(ctx, principal, 'qa.verify'); const r = (await ctx.db.query('SELECT id FROM b7_test_runs ORDER BY at DESC LIMIT 2')).rows; if (r.length < 2) return { note: 'need at least two recorded runs' }; return this.compare(principal, r[1].id, r[0].id); },
  }),
);
