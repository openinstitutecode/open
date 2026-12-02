import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { isolatedContext, seedSessions, recordPerf, drive } from './_scenario.js';
import { stats, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-009', key: 'b6DashboardLoad', name: 'Invigilator Dashboard Load Test', status: 'built' },
  (ctx) => ({
    /** Seeds one large exam, then has `invigilators` poll the live summary concurrently, for `rounds` rounds each. Reports latency against the session count: the question is whether a 2,000-candidate exam keeps the wall responsive. */
    async run(principal, { sessions = 500, invigilators = 20, rounds = 5 } = {}) {
      need(ctx, principal, 'perf.run'); if (sessions > 5000) throw badRequest('capped at 5,000 sessions'); const t0 = Date.now(); const iso = await isolatedContext(); try {
        await seedSessions(iso.db, { ctx: iso.ctx, exam: 'BIG', count: sessions }); const P = { userRef: 'inv', roles: ['exam_officer'], inst: 'measur', mfa: true };
        const first = await iso.ctx.svc.dashboard.summary(P, 'BIG'); const r = await drive(invigilators * rounds, invigilators, () => iso.ctx.svc.dashboard.summary(P, 'BIG'));
        const results = { sessions, invigilators, polls: invigilators * rounds, summaryLatencyMs: stats(r.lat), errors: r.errors, errorKinds: r.errs, sessionsReported: first.total ?? first.sessions ?? null, p95UnderOneSecond: (stats(r.lat).p95 ?? Infinity) < 1000 };
        const id = await recordPerf(ctx, { kind: 'dashboard_load', params: { sessions, invigilators, rounds }, results, ok: r.errors === 0, durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await iso.close(); }
    },
  }),
);
