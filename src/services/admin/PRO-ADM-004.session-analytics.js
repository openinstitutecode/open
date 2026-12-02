import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';
import { examFilter, pct, requireReport } from './_report.js';

export default defineService(
  { code: 'PRO-ADM-004', key: 'sessionAnalytics', name: 'Session Analytics', status: 'built' },
  (ctx) => ({
    async report(principal, { examId = null } = {}) {
      requireReport(ctx, principal);
      const f = examFilter(examId);
      const rows = (await ctx.db.query(`SELECT s.id, s.state, s.started_at, s.submitted_at, s.pause_count, s.profile FROM proctoring_sessions s WHERE s.institution_id=$1${f.sql}`, [principal.inst, ...f.params])).rows;
      const started = rows.filter((r) => r.started_at);
      const completed = started.filter((r) => ['submitted', 'closed'].includes(r.state) && r.submitted_at);
      const ids = new Set(rows.map((r) => r.id));
      const interruptions = (await ctx.db.query(`SELECT i.session_id, i.kind, i.duration_ms FROM session_interruptions i JOIN proctoring_sessions s ON s.id=i.session_id WHERE s.institution_id=$1${f.sql}`, [principal.inst, ...f.params])).rows.filter((i) => ids.has(i.session_id));
      const byKind = {};
      for (const i of interruptions) { const k = (byKind[i.kind] ||= { count: 0, totalMs: 0 }); k.count++; k.totalMs += Number(i.duration_ms || 0); }
      const dur = completed.map((r) => ms(r.submitted_at) - ms(r.started_at)).filter((x) => x > 0).sort((a, b) => a - b);
      return {
        sessions: rows.length, started: started.length, completed: completed.length, completionRatePct: pct(completed.length, started.length),
        byState: rows.reduce((m, r) => ((m[r.state] = (m[r.state] || 0) + 1), m), {}), byProfile: rows.reduce((m, r) => ((m[r.profile] = (m[r.profile] || 0) + 1), m), {}),
        sessionsWithInterruption: new Set(interruptions.map((i) => i.session_id)).size, interruptionsByKind: byKind,
        medianDurationMs: dur.length ? dur[Math.floor(dur.length / 2)] : null, pausesUsed: rows.reduce((a, r) => a + Number(r.pause_count), 0),
      };
    },
  }),
);
