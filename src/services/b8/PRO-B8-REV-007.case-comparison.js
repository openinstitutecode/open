import { defineService } from '../../kernel/define.js';
import { need, incidentFor, linksOf, rows, jaccard, round, pseudo } from './_b8.js';
import { badRequest } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B8-REV-007', key: 'b8RevCompare', name: 'Case Comparison Interface', status: 'ui_untested', limitations: 'Similarity, difference listing and the inconsistency flag are tested through the API with seeded cases; the comparison page was NOT opened in a browser. Similarity is a transparent overlap of rules and event types, not a judgement of merit.' },
  (ctx) => ({
    /** What a case rests on, as comparable sets. */
    async profile(p, incidentId) {
      const inc = await incidentFor(ctx, p, incidentId); const links = await linksOf(ctx, incidentId); const rules = new Set(); const types = new Set();
      for (const l of links.filter((x) => x.ref_type === 'alert')) { const a = (await rows(ctx, 'SELECT rule_id FROM proctoring_alerts WHERE id=$1', [l.ref_id]))[0]; if (a) rules.add(`rule:${a.rule_id}`); }
      for (const l of links.filter((x) => x.ref_type === 'event')) { const e = (await rows(ctx, 'SELECT type FROM proctoring_events WHERE id=$1', [l.ref_id]))[0]; if (e) types.add(`event:${e.type}`); }
      const d = (await rows(ctx, 'SELECT finding,consequence FROM b5_decisions WHERE incident_id=$1 ORDER BY version DESC LIMIT 1', [incidentId]))[0];
      return { id: inc.id, caseNo: inc.case_no, classification: inc.classification, status: inc.status, finding: d?.finding || inc.finding || null, consequence: d?.consequence || null, signals: [...rules, ...types], evidenceItems: links.filter((x) => x.ref_type === 'evidence').length, candidate: pseudo(ctx, inc.student_ref) };
    },
    async compare(p, aId, bId) {
      need(ctx, p, 'review.workspace'); if (aId === bId) throw badRequest('choose two different cases'); const A = await this.profile(p, aId); const B = await this.profile(p, bId); const sim = round(jaccard(A.signals, B.signals), 2);
      const differences = ['classification', 'finding', 'consequence', 'evidenceItems'].filter((f) => A[f] !== B[f]).map((f) => ({ field: f, a: A[f], b: B[f] }));
      const comparable = A.classification === B.classification && sim >= 0.6 && A.signals.length > 0; const inconsistent = comparable && A.finding && B.finding && (A.finding !== B.finding || A.consequence !== B.consequence);
      return { a: A, b: B, similarity: sim, sharedSignals: A.signals.filter((s) => B.signals.includes(s)), differences, comparable, flag: inconsistent ? 'inconsistent_outcome' : null, note: inconsistent ? 'These cases rest on much the same signals but ended differently. Check that the difference is explained by the facts, not by who decided.' : null };
    },
    /** Closed cases most like this one, to check consistency before deciding. */
    async similar(p, incidentId, { limit = 5 } = {}) {
      need(ctx, p, 'review.workspace'); const base = await this.profile(p, incidentId); const others = await rows(ctx, "SELECT id FROM proctoring_incidents WHERE institution_id=$1 AND status IN ('closed','finding_recorded') AND id<>$2 ORDER BY created_at DESC LIMIT 200", [p.inst, incidentId]); const out = [];
      for (const o of others) { const pr = await this.profile(p, o.id); if (pr.classification !== base.classification) continue; const s = jaccard(base.signals, pr.signals); if (s > 0) out.push({ id: pr.id, caseNo: pr.caseNo, similarity: round(s, 2), finding: pr.finding, consequence: pr.consequence }); }
      return { incidentId, similar: out.sort((x, y) => y.similarity - x.similarity).slice(0, Math.min(20, Math.max(1, Number(limit) || 5))) };
    },
  }),
);
