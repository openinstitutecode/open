import { defineService } from '../../kernel/define.js';
import { need, recordRun } from './_util.js';

/** Legal status moves of a case. Anything else found in a case's history is a defect or tampering. */
export const GRAPH = { open: ['assigned', 'under_review', 'awaiting_candidate', 'closed'], assigned: ['open', 'under_review', 'awaiting_candidate', 'finding_recorded', 'escalated'], under_review: ['assigned', 'awaiting_candidate', 'finding_recorded', 'escalated', 'closed'], awaiting_candidate: ['under_review', 'assigned', 'finding_recorded', 'escalated'], finding_recorded: ['under_review', 'escalated', 'closed'], escalated: ['assigned', 'under_review', 'closed'], closed: ['appealed', 'reopened'], appealed: ['closed', 'under_review'], reopened: ['assigned', 'under_review', 'closed'] };

export default defineService(
  { code: 'PRO-B6-QA-010', key: 'b6QaIncidentWorkflow', name: 'Incident Workflow Tests', status: 'built' },
  (ctx) => ({
    /** Replays every case's recorded status changes against the legal graph; checks closed cases have a recorded decision with a rationale, and that nobody both recorded the finding and took the decision (separation of duties). */
    async verify({ limit = 500 } = {}) {
      need(ctx, { userRef: 'system', roles: ['admin'], inst: 'measur' }, 'qa.verify'); const f = []; const incs = (await ctx.db.query('SELECT id, status FROM proctoring_incidents ORDER BY created_at DESC LIMIT $1', [limit])).rows;
      for (const i of incs) {
        const revs = (await ctx.db.query("SELECT kind, actor, outcome, rationale, created_at FROM proctoring_incident_reviews WHERE incident_id=$1 ORDER BY created_at", [i.id])).rows; let cur = 'open';
        const steps = revs.filter((x) => x.kind === 'status' && Object.hasOwn(GRAPH, x.outcome)).map((x, k) => ({ x, k })).sort((a, b) => (a.x.created_at === b.x.created_at ? (a.x.outcome === 'open' ? -1 : b.x.outcome === 'open' ? 1 : a.k - b.k) : a.k - b.k)).map((e) => e.x);
        for (const r of steps) { const to = r.outcome; if (to === cur) continue; if (!GRAPH[cur]?.includes(to)) f.push({ kind: 'illegal_transition', incidentId: i.id, from: cur, to }); cur = to; }
        if (i.status === 'finding_recorded' && !revs.some((x) => x.kind === 'finding')) f.push({ kind: 'finding_status_without_finding', incidentId: i.id });
        if (i.status === 'appealed' && !revs.some((x) => x.kind === 'appeal')) f.push({ kind: 'appealed_status_without_appeal', incidentId: i.id });
        if (i.status === 'closed' && !revs.some((x) => x.kind === 'decision' && x.rationale && String(x.rationale).trim().length >= 10)) f.push({ kind: 'closed_without_reasoned_decision', incidentId: i.id });
        const reviewers = revs.filter((x) => x.kind === 'finding').map((x) => x.actor); for (const d of revs.filter((x) => x.kind === 'decision')) if (reviewers.includes(d.actor)) f.push({ kind: 'decided_by_the_reviewer_of_the_finding', incidentId: i.id, actor: d.actor });
      }
      await recordRun(ctx, 'qa.incident_workflow', f.map((x) => ({ kind: x.kind, detail: x.incidentId })), 'system'); return { ok: f.length === 0, casesChecked: incs.length, findings: f };
    },
    graph() { return GRAPH; },
  }),
);
