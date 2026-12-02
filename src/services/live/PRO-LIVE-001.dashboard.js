import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-LIVE-001', key: 'dashboard', name: 'Live Examination Dashboard', status: 'built', },
  (ctx) => ({
    async summary(principal, examId) {
      const rows = await ctx.svc.statusBoard.forExam(principal, examId);
      const by = (f) => rows.reduce((m, r) => { const k = f(r); m[k] = (m[k] || 0) + 1; return m; }, {});
      const degraded = rows.filter((r) => r.streams.some((s) => ['lost', 'stalling'].includes(s.health))).length;
      return {
        examId, total: rows.length, byStatus: by((r) => r.status), identity: by((r) => (r.identity === 'verified' ? 'verified' : 'pending')),
        monitoringDegraded: degraded, withOpenHighAlerts: rows.filter((r) => (r.openAlerts.high || 0) + (r.openAlerts.critical || 0) > 0).length,
        minRemainingMs: rows.filter((r) => r.remainingMs !== null && ['active', 'paused'].includes(r.state)).reduce((m, r) => Math.min(m, r.remainingMs), Infinity),
        sessions: rows,
      };
    },
  }),
);
