import { defineService } from '../../kernel/define.js';
import { ms, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-KSK-013', key: 'kioskReport', name: 'Kiosk Session Report for Reviewers', status: 'built' },
  (ctx) => ({
    /** Everything the kiosk recorded for a session, grouped for a reviewer. These are signals to look at, not findings of misconduct. */
    async forSession(principal, sessionId) {
      await ctx.svc.rbac.authorize(principal, 'session.view', { sessionId });
      const instances = (await ctx.db.query('SELECT instance_id, version, platform, arch, first_seen_at, last_seen_at, ended_at, end_reason, capabilities FROM kiosk_instances WHERE session_id=$1 ORDER BY ordinal', [sessionId])).rows.map((r) => ({ ...r, capabilities: pj(r.capabilities) }));
      const events = (await ctx.db.query("SELECT type, severity, occurred_at FROM proctoring_events WHERE session_id=$1 AND type LIKE 'kiosk%' ORDER BY occurred_at", [sessionId])).rows;
      const byType = {};
      for (const e of events) { const b = (byType[e.type] ||= { type: e.type, count: 0, severity: e.severity, first: e.occurred_at, last: e.occurred_at }); b.count += 1; b.last = e.occurred_at; }
      const alerts = (await ctx.db.query('SELECT reason, received_at FROM kiosk_watchdog_alerts WHERE session_id=$1 ORDER BY received_at', [sessionId])).rows;
      const pre = (await ctx.db.query('SELECT verdict, created_at FROM kiosk_preflight_reports WHERE session_id=$1 ORDER BY created_at DESC LIMIT 1', [sessionId])).rows[0];
      const chain = await ctx.svc.kioskChain.audit(sessionId);
      const notable = Object.values(byType).filter((b) => ['medium', 'high', 'critical'].includes(b.severity)).sort((a, b) => b.count - a.count);
      return {
        sessionId, instances, relaunches: Math.max(0, instances.length - 1), watchdogAlerts: alerts, chain,
        lastPreflight: pre ? { at: pre.created_at, verdict: pj(pre.verdict) } : null,
        eventSummary: Object.values(byType).sort((a, b) => ms(a.first) - ms(b.first)), notable,
        caution: 'Each item is a signal recorded by the kiosk or derived by the server. None is a finding of misconduct; a person decides what, if anything, it means.',
      };
    },
  }),
);
