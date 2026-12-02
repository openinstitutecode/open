import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-025', key: 'b8AdmNotifProviders', name: "Notification Provider Configuration", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async status(p) {
      need(ctx, p, 'notifications.manage', 'admin.console'); const c = ctx.config.channels || {}; const cfg = { email: !!(c.smtpUrl && c.mailFrom), sms: !!c.smsUrl, pager: !!c.pagerUrl }; const since = iso(ctx.clock.now() - DAY); const n = await rows(ctx, 'SELECT channel,status,last_error FROM b5_notifications WHERE created_at>=$1', [since]); const out = {};
      for (const ch of ['email', 'sms', 'pager']) { const mine = n.filter((x) => x.channel === ch); const ok = mine.filter((x) => ['sent', 'delivered'].includes(x.status)).length; const bad = mine.filter((x) => ['failed', 'dead'].includes(x.status)); const reasons = {}; for (const b of bad) { const r = String(b.last_error || 'unknown').slice(0, 60); reasons[r] = (reasons[r] || 0) + 1; } out[ch] = { configured: cfg[ch], last24h: { total: mine.length, ok, failed: bad.length, successPct: pct(ok, mine.length) }, topFailureReasons: Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([reason, count2]) => ({ reason, count: count2 })), advice: !cfg[ch] ? `${ch} is not configured; messages for this channel fall back to the next channel` : bad.length > ok && mine.length >= 5 ? `Most ${ch} messages failed in the last day; check the provider` : null }; }
      return { channels: out, anyConfigured: Object.values(cfg).some(Boolean), costBudgets: await rows(ctx, 'SELECT channel,monthly_limit,currency FROM b6_cost_budgets ORDER BY channel') };
    },
  }),
);
