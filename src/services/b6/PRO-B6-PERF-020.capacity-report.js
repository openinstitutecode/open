import { defineService } from '../../kernel/define.js';
import { iso, pj } from '../../kernel/util.js';
import { need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-020', key: 'b6CapacityReport', name: 'Capacity Report Generation', status: 'built' },
  (ctx) => ({
    /** Latest result per test kind, with what each run did and did not measure. A figure is labelled a CAPACITY figure only if the run was PostgreSQL against a real deployment; everything else is labelled indicative. Nothing here is extrapolated. */
    async generate(principal, { sinceDays = 30 } = {}) {
      need(ctx, principal, 'perf.run'); const rows = (await ctx.db.query('SELECT * FROM b6_perf_runs WHERE at >= $1 ORDER BY at DESC', [iso(ctx.clock.now() - sinceDays * 86400000)])).rows; const latest = new Map(); for (const r of rows) if (!latest.has(r.kind)) latest.set(r.kind, r);
      const sections = [...latest.values()].map((r) => { const res = pj(r.results, {}); const env = pj(r.environment, {}); return { kind: r.kind, at: r.at, ok: !!Number(r.ok), basis: Number(r.capacity_claim) ? 'capacity (PostgreSQL, real deployment)' : `indicative (${env.db}${env.isolated ? ', isolated in-memory' : ''}; not a capacity statement)`, environment: env, headline: this._headline(r.kind, res), limitations: res.excludes || res.note || (res.relayCapacityMeasured === false ? 'media relay not measured' : null) }; });
      const bottlenecks = sections.map((s) => ({ kind: s.kind, p95Ms: s.headline?.p95Ms ?? null })).filter((x) => x.p95Ms !== null).sort((a, b) => b.p95Ms - a.p95Ms).slice(0, 3); const failing = sections.filter((s) => !s.ok).map((s) => s.kind); const capacityGrade = sections.filter((s) => s.basis.startsWith('capacity')).length;
      const notRun = ['connection_sizing', 'upload_throughput', 'media_signalling_load', 'ai_intake_capacity', 'dashboard_load', 'index_performance', 'bounded_memory', 'connection_leak', 'stateless_scaling', 'shared_state_consistency', 'cache_correctness', 'failure_under_load', 'load_soak'].filter((k) => !latest.has(k));
      return { generatedAt: iso(ctx.clock.now()), windowDays: sinceDays, runs: rows.length, sections, bottlenecks, failing, capacityGradeResults: capacityGrade, notRunInWindow: notRun, statement: capacityGrade ? 'Contains measurements from a real PostgreSQL deployment.' : 'No capacity-grade measurement exists in this window. Do not quote any figure here as supported concurrency.' };
    },
    _headline(kind, r) { const pick = (x) => (x && typeof x === 'object' ? x : {}); if (kind === 'dashboard_load') return { p95Ms: pick(r.summaryLatencyMs).p95, note: `${r.sessions} sessions, ${r.invigilators} invigilators` }; if (kind === 'upload_throughput') return { mbPerSec: pick(r.write).mbPerSec }; if (kind === 'ai_intake_capacity') return { eventsPerSec: r.eventsPerSec, p95Ms: pick(r.latencyMs).p95 }; if (kind === 'media_signalling_load') return { signalsPerSec: pick(r.signals).perSec, p95Ms: pick(pick(r.signals).latencyMs).p95 }; if (kind === 'load_soak') return { p95Ms: r.latencyMs?.p95, heapGrowthMb: r.heapGrowthMb }; return null; },
  }),
);
