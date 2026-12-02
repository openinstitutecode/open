import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B6-INC-023', key: 'b6ReviewerDisagreement', name: 'Reviewer Disagreement Analytics', status: 'built' },
  (ctx) => ({
    /**
     * Aggregate view for process review, not for judging individuals: how often independent findings on the same case differ, how often decisions are changed on appeal,
     * and which reviewer pairs/classes disagree most. Groups under `minCases` are withheld so a rate over two cases is never reported as a pattern.
     */
    async report(principal, { sinceDays = 180, minCases = 5 } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'incident.govern')) throw forbidden('incident.govern required'); const since = iso(ctx.clock.now() - sinceDays * 86400000);
      const rows = (await ctx.db.query("SELECT r.incident_id, r.kind, r.actor, r.outcome, r.created_at, i.classification FROM proctoring_incident_reviews r JOIN proctoring_incidents i ON i.id=r.incident_id WHERE r.kind IN ('finding','appeal_outcome','decision') AND r.created_at >= $1 AND i.institution_id=$2 ORDER BY r.created_at", [since, principal.inst])).rows;
      const byCase = new Map(); for (const r of rows) { const c = byCase.get(r.incident_id) || { classification: r.classification, findings: [], appeal: null, decisions: [] }; if (r.kind === 'finding') c.findings.push(r); else if (r.kind === 'appeal_outcome') c.appeal = r.outcome; else c.decisions.push(r); byCase.set(r.incident_id, c); }
      const pairs = new Map(); const cls = new Map(); let multi = 0; let differ = 0; let appealed = 0; let overturned = 0;
      for (const c of byCase.values()) {
        const latest = new Map(); for (const f of c.findings) latest.set(f.actor, f); const fs = [...latest.values()]; const k = cls.get(c.classification) || { cases: 0, multi: 0, differ: 0, appealed: 0, overturned: 0 }; k.cases++;
        if (fs.length >= 2) { multi++; k.multi++; const outs = new Set(fs.map((f) => f.outcome)); if (outs.size > 1) { differ++; k.differ++; } for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) { const key = [fs[i].actor, fs[j].actor].sort().join(' | '); const p = pairs.get(key) || { cases: 0, differ: 0 }; p.cases++; if (fs[i].outcome !== fs[j].outcome) p.differ++; pairs.set(key, p); } }
        if (c.appeal) { appealed++; k.appealed++; if (c.appeal === 'upheld' || c.appeal === 'referred_back') { overturned++; k.overturned++; } } cls.set(c.classification, k);
      }
      const rate = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
      const flags = []; const overall = rate(differ, multi); if (multi >= minCases && overall >= 25) flags.push({ kind: 'high_disagreement', detail: `${overall}% of double-reviewed cases ended with different findings`, suggests: 'review the finding guidance and calibrate with joint case reviews' });
      const ov = rate(overturned, appealed); if (appealed >= minCases && ov >= 30) flags.push({ kind: 'high_overturn_rate', detail: `${ov}% of appealed cases were upheld or referred back`, suggests: 'check evidence standards and rationale quality at first decision' });
      for (const [key, p] of pairs) if (p.cases >= minCases && p.differ / p.cases >= 0.4) flags.push({ kind: 'reviewer_pair_disagreement', detail: `a reviewer pair differed on ${p.differ} of ${p.cases} shared cases`, pair: key, suggests: 'joint calibration session; this is a process signal, not a performance finding' });
      return { sinceDays, cases: byCase.size, doubleReviewed: multi, disagreementRatePct: multi >= minCases ? overall : null, appealed, overturnRatePct: appealed >= minCases ? ov : null,
        byClassification: Object.fromEntries([...cls].map(([k, v]) => [k, { cases: v.cases, disagreementRatePct: v.multi >= minCases ? rate(v.differ, v.multi) : null, overturnRatePct: v.appealed >= minCases ? rate(v.overturned, v.appealed) : null }])),
        pairs: [...pairs].filter(([, p]) => p.cases >= minCases).map(([pair, p]) => ({ pair, cases: p.cases, disagreementRatePct: rate(p.differ, p.cases) })), flags, withheldBelow: minCases };
    },
  }),
);
