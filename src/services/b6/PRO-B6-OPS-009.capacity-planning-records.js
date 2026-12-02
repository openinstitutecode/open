import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { iso, j, pj, uuid } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-OPS-009', key: 'b6CapacityRecords', name: 'Capacity Planning Records', status: 'built' },
  (ctx) => ({
    /** A plan states the workload we expect (concurrent candidates, invigilators, evidence MB per candidate) and the assumptions behind it; a measured performance run can be attached so the headroom is computed, not guessed. */
    async record(principal, { workload, assumptions, perfRunId = null }) {
      need(ctx, principal, 'perf.run'); const w = workload || {}; for (const k of ['peakConcurrentCandidates', 'invigilators']) if (!Number.isFinite(w[k]) || w[k] <= 0) throw badRequest(`workload.${k} must be a positive number`); if (!Array.isArray(assumptions) || !assumptions.length) throw badRequest('state at least one assumption');
      let headroom = null; if (perfRunId) { const run = (await ctx.db.query('SELECT results, capacity_claim FROM b6_perf_runs WHERE id=$1', [perfRunId])).rows[0]; if (!run) throw notFound('performance run not found'); const res = pj(run.results, {}); if (Number(run.capacity_claim) && Number.isFinite(res.maxSustainedConcurrent)) headroom = Math.round(((res.maxSustainedConcurrent - w.peakConcurrentCandidates) / w.peakConcurrentCandidates) * 1000) / 10; }
      const id = uuid(); await ctx.db.query('INSERT INTO b6_capacity_records (id,workload,assumptions,perf_run_id,headroom_pct,created_by,at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, j(w), j(assumptions.map((a) => String(a).slice(0, 200))), perfRunId, headroom, principal.userRef, iso(ctx.clock.now())]); await auditAs(ctx, principal, 'capacity.record', 'capacity', id, { peak: w.peakConcurrentCandidates });
      return { id, headroomPct: headroom, note: headroom === null ? 'No capacity-grade measurement attached, so no headroom is stated.' : null };
    },
    async list(limit = 50) { return (await ctx.db.query('SELECT * FROM b6_capacity_records ORDER BY at DESC LIMIT $1', [limit])).rows.map((r) => ({ ...r, workload: pj(r.workload, {}), assumptions: pj(r.assumptions, []) })); },
    /** Compares what is stored today with the newest plan's assumed peak: if reality has outgrown the plan, say so. */
    async drift() {
      const plan = (await this.list(1))[0]; if (!plan) return { plan: null }; const now = ctx.clock.now(); const peak = Number((await ctx.db.query("SELECT MAX(c) AS m FROM (SELECT COUNT(*) AS c FROM proctoring_sessions WHERE state IN ('active','paused','disconnected','locked') GROUP BY exam_id) t")).rows[0]?.m || 0);
      return { plan: { id: plan.id, peakConcurrentCandidates: plan.workload.peakConcurrentCandidates }, observedLargestLiveExam: peak, exceedsPlan: peak > plan.workload.peakConcurrentCandidates, at: iso(now) };
    },
  }),
);
