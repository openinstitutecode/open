import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';

/** Wilson 95% interval for a proportion. */
export function wilson(k, n, z = 1.96) {
  if (!n) return { low: 0, high: 1 };
  const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return { low: Math.max(0, (c - m) / d), high: Math.min(1, (c + m) / d) };
}
const bucket = (c) => (c === null || c === undefined ? 'unknown' : c < 0.7 ? '<0.70' : c < 0.85 ? '0.70-0.85' : '>=0.85');

export default defineService(
  { code: 'PRO-AI-013', key: 'modelEvaluation', name: 'Model Performance Evaluation', status: 'built' },
  (ctx) => ({
    /**
     * Per-rule and per-confidence-bucket false-positive rates from human-labelled alerts (PRO-AI-019 labels: only closed human processes count),
     * with a Wilson interval and an explicit "insufficient data" verdict below `minSamples`. Output informs a governed threshold review; nothing is tuned automatically.
     */
    async report(principal, { minSamples = 20 } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'report.view')) throw forbidden('report.view required');
      const labels = await ctx.svc.reviewerFeedback.labels(principal);
      const group = (key) => {
        const by = {};
        for (const l of labels) { const g = (by[key(l)] ||= { n: 0, falsePositive: 0 }); g.n++; if (l.label === 'false_positive') g.falsePositive++; }
        return Object.fromEntries(Object.entries(by).map(([k, g]) => {
          const ci = wilson(g.falsePositive, g.n);
          return [k, { ...g, falsePositiveRate: g.n ? +(g.falsePositive / g.n).toFixed(3) : null, ci95: { low: +ci.low.toFixed(3), high: +ci.high.toFixed(3) }, verdict: g.n < minSamples ? 'insufficient_data' : ci.low > 0.5 ? 'review_threshold' : 'acceptable' }];
        }));
      };
      return { labelled: labels.length, minSamples, byRule: group((l) => l.rule), byConfidence: group((l) => bucket(l.confidence)), note: 'False positives only; recall cannot be measured because unflagged misconduct is never labelled. Advisory input to a governed review.' };
    },
  }),
);
