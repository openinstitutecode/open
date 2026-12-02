import { defineService } from '../../kernel/define.js';
import { need, rows, round } from './_util.js';

export const MIN_GROUP = 20;

export default defineService(
  { code: 'PRO-B7-AIM-026', key: 'b7ModelFairness', name: 'Model Fairness Evaluation', status: 'built' },
  (ctx) => ({
    /** For each group, the share of reviewed alerts that reviewers dismissed as irrelevant (the false-positive rate). A group whose rate is more than 1.25 times the best-performing group's is flagged; groups under 20 reviewed alerts are reported but never judged. rowsIn = [{ group, falsePositive }]. */
    disparity(rowsIn) {
      const g = new Map(); for (const r of rowsIn) { const o = g.get(r.group) || { n: 0, fp: 0 }; o.n++; o.fp += r.falsePositive ? 1 : 0; g.set(r.group, o); }
      const groups = [...g.entries()].map(([group, o]) => ({ group, reviewed: o.n, falsePositiveRate: round(o.fp / o.n, 3), judged: o.n >= MIN_GROUP })); const judged = groups.filter((x) => x.judged); const best = judged.length ? Math.min(...judged.map((x) => x.falsePositiveRate)) : null;
      const out = groups.map((x) => ({ ...x, ratioToBest: x.judged && best !== null ? (best === 0 ? (x.falsePositiveRate === 0 ? 1 : null) : round(x.falsePositiveRate / best, 2)) : null })).map((x) => ({ ...x, flagged: x.judged && (x.ratioToBest === null || x.ratioToBest > 1.25) }));
      return { groups: out, flagged: out.filter((x) => x.flagged).map((x) => x.group), sufficientData: judged.length >= 2 };
    },
    /** Compares false-positive rates between candidates with an approved accommodation and those without, and across security profiles, using real reviewer outcomes. */
    async evaluate(principal, { kind = null } = {}) {
      need(ctx, principal, 'ai.eval'); const base = "SELECT a.status st, s.profile profile, (SELECT COUNT(*) FROM proctoring_accommodations c WHERE c.student_ref=s.student_ref AND c.status='approved' AND (c.exam_id IS NULL OR c.exam_id=s.exam_id)) acc FROM proctoring_alerts a JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.status IN ('investigate','dismissed','irrelevant')";
      const r = await rows(ctx, base + (kind ? ' AND a.kind=$1' : ''), kind ? [kind] : []); const fp = (x) => x.st !== 'investigate';
      return { byAccommodation: this.disparity(r.map((x) => ({ group: Number(x.acc) > 0 ? 'with_accommodation' : 'without_accommodation', falsePositive: fp(x) }))), byProfile: this.disparity(r.map((x) => ({ group: x.profile, falsePositive: fp(x) }))), note: 'Advisory indicators only; a flagged group means reviewers should look at the thresholds, not that anyone did anything wrong.' };
    },
  }),
);
