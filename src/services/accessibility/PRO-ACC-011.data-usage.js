import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-ACC-011', key: 'dataUsage', name: 'Data Usage Indicator', status: 'built' },
  (ctx) => ({
    /** Actual bytes received by the server per channel (measured at ingestion), plus evidence stored. Candidates see their own; staff need session.view. */
    async forSession(principal, sessionId) {
      const s = (await ctx.db.query('SELECT student_ref, institution_id FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      if (!s || s.institution_id !== principal.inst) throw forbidden('Not available');
      if (principal.roles.includes('candidate')) { if (s.student_ref !== principal.studentRef) throw forbidden('Not your session'); }
      else await ctx.svc.rbac.authorize(principal, 'session.view', { sessionId });
      const streams = (await ctx.db.query('SELECT kind, bytes_total FROM proctoring_streams WHERE session_id=$1', [sessionId])).rows;
      const ev = (await ctx.db.query("SELECT COALESCE(SUM(size_bytes),0) AS b FROM proctoring_evidence WHERE session_id=$1 AND state='sealed'", [sessionId])).rows[0];
      const total = streams.reduce((a, r) => a + Number(r.bytes_total), 0) + Number(ev.b);
      return { channels: Object.fromEntries(streams.map((r) => [r.kind, Number(r.bytes_total)])), evidenceBytes: Number(ev.b), totalBytes: total, totalMB: Math.round((total / 1048576) * 10) / 10, basis: 'bytes counted by the server on receipt; excludes protocol overhead and any media sent to a separate media server' };
    },
  }),
);
