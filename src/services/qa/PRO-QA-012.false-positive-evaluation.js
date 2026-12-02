import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { record } from './_runs.js';

const MIN_ITEMS = 30, DISPARITY = 1.25;
const rate = (n, d) => (d ? +(n / d).toFixed(4) : null);

export default defineService(
  { code: 'PRO-QA-012', key: 'falsePositiveEval', name: 'False-Positive Evaluation', status: 'built' },
  (ctx) => ({
    confusion(items) {
      let tp = 0, fp = 0, tn = 0, fn = 0;
      for (const i of items) { if (i.predicted && i.actual) tp++; else if (i.predicted && !i.actual) fp++; else if (!i.predicted && !i.actual) tn++; else fn++; }
      return { n: items.length, tp, fp, tn, fn, precision: rate(tp, tp + fp), recall: rate(tp, tp + fn), falsePositiveRate: rate(fp, fp + tn), falseNegativeRate: rate(fn, fn + tp) };
    },
    /**
     * Evaluates a labelled dataset: items {detector, predicted (an alert would be raised), actual (ground truth from an independent reviewer), group?}.
     * Governance is mandatory: a dataset reference, an approval reference and a stated lawful basis; fewer than 30 items per detector is reported as insufficient, not as a score.
     */
    async evaluate(principal, { datasetRef, approvalRef, lawfulBasis, items }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'ai.eval')) throw forbidden('ai.eval required');
      for (const [k, v] of Object.entries({ datasetRef, approvalRef, lawfulBasis })) if (typeof v !== 'string' || v.trim().length < 3) throw badRequest(`${k} is required: evaluation data must be governed`, null, 'dataset_not_governed');
      if (!Array.isArray(items) || !items.length || items.length > 50000) throw badRequest('items must be a list of 1-50000 labelled examples');
      for (const i of items) if (typeof i?.detector !== 'string' || typeof i.predicted !== 'boolean' || typeof i.actual !== 'boolean') throw badRequest('each item needs detector, predicted and actual (booleans)');
      const detectors = {};
      for (const d of [...new Set(items.map((i) => i.detector))]) {
        const mine = items.filter((i) => i.detector === d); const overall = this.confusion(mine);
        const groups = {}; for (const g of [...new Set(mine.map((i) => i.group).filter(Boolean))]) groups[g] = this.confusion(mine.filter((i) => i.group === g));
        const fprs = Object.values(groups).map((g) => g.falsePositiveRate).filter((v) => v !== null && v > 0);
        const worst = fprs.length > 1 ? Math.max(...fprs) / Math.min(...fprs) : null;
        detectors[d] = { ...overall, sufficient: mine.length >= MIN_ITEMS, groups, fprDisparityRatio: worst ? +worst.toFixed(2) : null, disparityFlag: worst !== null && worst > DISPARITY };
      }
      const flags = Object.entries(detectors).flatMap(([d, v]) => [!v.sufficient && `${d}: fewer than ${MIN_ITEMS} labelled items; no score should be quoted`, v.disparityFlag && `${d}: false-positive rate differs ${v.fprDisparityRatio}x between groups`].filter(Boolean));
      const report = { datasetRef, approvalRef, detectors, flags, passed: flags.length === 0 };
      await record(ctx, principal, 'false_positive', { datasetRef }, report.passed ? 'pass' : 'fail', { detectors: Object.keys(detectors), flags });
      return report;
    },
    /** Field signal only (NOT ground truth): how reviewers disposed of alerts per rule. */
    async fieldDispositions(principal, { sinceMs = 0 } = {}) {
      await ctx.svc.rbac.authorize(principal, 'ai.eval');
      const rows = (await ctx.db.query("SELECT a.rule_id, a.status, a.explanation FROM proctoring_alerts a JOIN proctoring_sessions s ON s.id=a.session_id WHERE s.institution_id=$1 AND a.created_at >= $2 AND a.kind='ai_indicator'", [principal.inst, new Date(sinceMs).toISOString()])).rows;
      const by = {}; for (const r of rows) { const b = (by[r.rule_id] ||= { alerts: 0, irrelevant: 0, inconclusive: 0, investigate: 0, open: 0 }); b.alerts++; if (r.status in b) b[r.status]++; else if (r.status === 'open') b.open++; }
      return { basis: 'reviewer dispositions; unverified allegations are not ground truth (PRO-AI-019)', rules: Object.entries(by).map(([rule, b]) => ({ rule, ...b, irrelevantShare: rate(b.irrelevant, b.alerts - b.open) })) };
    },
  }),
);
