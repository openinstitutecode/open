import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { need, one, rows } from './_util.js';

export default defineService(
  { code: 'PRO-B7-INC-007', key: 'b7ReviewerBalance', name: 'Reviewer Workload Balancing', status: 'built' },
  (ctx) => ({
    /** Ranks the candidate reviewers for a case: excludes anyone with a declared conflict on it and the person who opened it (they must not review their own report), then orders by fewest open cases, then by the longest time since their last assignment. Returns the ranking with reasons; a person still makes the assignment. */
    async suggest(principal, incidentId, pool) {
      need(ctx, principal, 'incident.manage'); if (!Array.isArray(pool) || !pool.length) throw badRequest('pool must be a non-empty list of reviewer ids'); const inc = await one(ctx, 'SELECT id,institution_id,opened_by FROM proctoring_incidents WHERE id=$1', [incidentId]); if (!inc || inc.institution_id !== principal.inst) throw notFound('No such incident');
      const conflicts = new Set((await rows(ctx, 'SELECT reviewer FROM b5_coi_declarations WHERE incident_id=$1 AND has_conflict=1', [incidentId])).map((r) => r.reviewer)); const ranked = [], excluded = [];
      for (const r of [...new Set(pool)]) { if (conflicts.has(r)) { excluded.push({ reviewer: r, reason: 'declared_conflict' }); continue; } if (r === inc.opened_by) { excluded.push({ reviewer: r, reason: 'opened_the_case' }); continue; }
        const open = Number((await one(ctx, "SELECT COUNT(*) AS n FROM proctoring_incidents WHERE assignee=$1 AND status NOT IN ('closed','decided')", [r])).n); const last = (await one(ctx, "SELECT MAX(created_at) AS t FROM proctoring_incident_reviews WHERE kind='assignment' AND outcome=$1", [r]))?.t || null; ranked.push({ reviewer: r, openCases: open, lastAssignedAt: last }); }
      ranked.sort((a, b) => a.openCases - b.openCases || String(a.lastAssignedAt || '').localeCompare(String(b.lastAssignedAt || ''))); return { recommended: ranked[0]?.reviewer || null, ranking: ranked, excluded, spread: ranked.length ? ranked.at(-1).openCases - ranked[0].openCases : 0 };
    },
    /** Current load across a pool: for a supervisor deciding whether to add reviewers. */
    async load(principal, pool) { need(ctx, principal, 'incident.manage'); const out = []; for (const r of pool) out.push({ reviewer: r, openCases: Number((await one(ctx, "SELECT COUNT(*) AS n FROM proctoring_incidents WHERE assignee=$1 AND status NOT IN ('closed','decided')", [r])).n) }); const total = out.reduce((a, x) => a + x.openCases, 0); return { reviewers: out, total, average: out.length ? Math.round((10 * total) / out.length) / 10 : 0, overloaded: out.filter((x) => x.openCases > Math.max(5, (total / out.length) * 1.5)).map((x) => x.reviewer) }; },
  }),
);
