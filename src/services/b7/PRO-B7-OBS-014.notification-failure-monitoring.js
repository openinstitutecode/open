import { defineService } from '../../kernel/define.js';
import { need, rows, one, pct } from './_util.js';
import { iso, ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-OBS-014', key: 'b7NotificationMonitoring', name: 'Notification Failure Monitoring', status: 'built' },
  (ctx) => ({
    /** Delivery outcome by channel, the share that failed or died, the oldest message still waiting, and the commonest provider errors. Raises an alert when a channel's failure share is at least 20% over 10 or more messages, or a message has waited more than 30 minutes. */
    async report(principal, { windowMs = 24 * 3600000 } = {}) {
      need(ctx, principal, 'notifications.manage'); const since = iso(ctx.clock.now() - windowMs); const by = await rows(ctx, 'SELECT channel, status, COUNT(*) AS n FROM b5_notifications WHERE created_at >= $1 GROUP BY channel, status', [since]); const ch = {};
      for (const r of by) { const c = (ch[r.channel] ||= { total: 0, ok: 0, bad: 0, queued: 0 }); const n = Number(r.n); c.total += n; if (['sent', 'delivered'].includes(r.status)) c.ok += n; else if (['failed', 'dead'].includes(r.status)) c.bad += n; else if (['queued', 'sending'].includes(r.status)) c.queued += n; }
      const channels = Object.entries(ch).map(([channel, c]) => ({ channel, ...c, failurePercent: pct(c.bad, c.ok + c.bad) })); const oldest = await one(ctx, "SELECT MIN(created_at) AS t FROM b5_notifications WHERE status IN ('queued','sending')"); const waitMin = oldest?.t ? Math.round((ctx.clock.now() - ms(oldest.t)) / 60000) : 0;
      const errs = await rows(ctx, "SELECT last_error AS e, COUNT(*) AS n FROM b5_notifications WHERE created_at >= $1 AND last_error IS NOT NULL GROUP BY last_error ORDER BY COUNT(*) DESC LIMIT 5", [since]); const alerts = [];
      for (const c of channels) if (c.ok + c.bad >= 10 && c.failurePercent >= 20) alerts.push({ kind: 'channel_failing', channel: c.channel, failurePercent: c.failurePercent }); if (waitMin > 30) alerts.push({ kind: 'oldest_waiting_too_long', minutes: waitMin });
      for (const a of alerts) await ctx.svc.opsAlerts?.raise(`notification_${a.kind}`, a.channel || 'queue', a).catch(() => {}); return { channels, oldestWaitingMinutes: waitMin, topErrors: errs.map((x) => ({ error: String(x.e).slice(0, 120), count: Number(x.n) })), alerts };
    },
  }),
);
