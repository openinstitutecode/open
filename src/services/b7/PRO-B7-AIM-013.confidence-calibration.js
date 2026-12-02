import { defineService } from '../../kernel/define.js';
import { need, rows, round } from './_util.js';

export default defineService(
  { code: 'PRO-B7-AIM-013', key: 'b7Calibration', name: 'Confidence Calibration Evaluation', status: 'built' },
  (ctx) => ({
    /** Expected calibration error and a reliability table: for each confidence bin, how often the indicator turned out to be right. pairs = [{ confidence: 0..1, correct: boolean }]. */
    ece(pairs, bins = 10) {
      const valid = pairs.filter((p) => Number.isFinite(p.confidence) && p.confidence >= 0 && p.confidence <= 1); const b = Array.from({ length: bins }, (_, i) => ({ from: i / bins, to: (i + 1) / bins, n: 0, conf: 0, hit: 0 }));
      for (const p of valid) { const i = Math.min(bins - 1, Math.floor(p.confidence * bins)); b[i].n++; b[i].conf += p.confidence; b[i].hit += p.correct ? 1 : 0; } const N = valid.length; let e = 0;
      const table = b.filter((x) => x.n).map((x) => { const c = x.conf / x.n, a = x.hit / x.n; e += (x.n / N) * Math.abs(c - a); return { from: round(x.from, 2), to: round(x.to, 2), count: x.n, meanConfidence: round(c, 3), observedAccuracy: round(a, 3), gap: round(c - a, 3) }; });
      return { samples: N, ece: N ? round(e, 4) : null, level: !N ? 'no_data' : e <= 0.05 ? 'well_calibrated' : e <= 0.12 ? 'acceptable' : 'poorly_calibrated', overconfident: table.filter((t) => t.gap > 0.1).length, table };
    },
    /** Uses reviewer outcomes on real alerts: an alert a reviewer marked "investigate" was right, "dismissed" or "irrelevant" was wrong; inconclusive and unreviewed are left out rather than guessed. */
    async evaluate(principal, { kind = null, minSamples = 30 } = {}) {
      need(ctx, principal, 'ai.eval'); const r = await rows(ctx, `SELECT confidence,status FROM proctoring_alerts WHERE confidence IS NOT NULL AND status IN ('investigate','dismissed','irrelevant') ${kind ? 'AND kind=$1' : ''}`, kind ? [kind] : []);
      const out = this.ece(r.map((x) => ({ confidence: Number(x.confidence), correct: x.status === 'investigate' }))); return { ...out, sufficient: out.samples >= minSamples, note: out.samples < minSamples ? `only ${out.samples} reviewed alerts; at least ${minSamples} are needed before acting on this` : null };
    },
  }),
);
