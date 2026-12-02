import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-002', key: 'b8AdmDeps', name: "Dependency Health Dashboard", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Each outside dependency: configured or not, last check, recent trouble, and what stops working if it is down. */
    async dashboard(p) {
      need(ctx, p, 'admin.console', 'health.view'); const c = ctx.config; const EFFECT = { smtp: 'E-mail notices are not sent; candidates and staff are notified in the page only', sms: 'SMS notices are not sent', pager: 'Urgent staff alerts are not paged', helpdesk: 'Escalated support tickets are queued but not delivered', 'portal-api': 'Eligibility, policy and roster pulls fail; cached data is used', 'external-video': 'Live video falls back to peer-to-peer', jwks: 'New sign-ins cannot be verified; existing sessions continue until they expire' };
      const conf = { smtp: !!(c.channels?.smtpUrl && c.channels?.mailFrom), sms: !!c.channels?.smsUrl, pager: !!c.channels?.pagerUrl, helpdesk: !!(c.channels?.helpdeskUrl || c.channels?.supportEmail), 'portal-api': !!c.channels?.pullBaseUrl, 'external-video': c.media?.provider === 'external', jwks: !!c.oidc?.jwksUrl };
      const health = await rows(ctx, 'SELECT service,status,checked_at,latency_ms FROM proctoring_service_health ORDER BY checked_at DESC LIMIT 500'); const latest = new Map(); for (const h of health) if (!latest.has(h.service)) latest.set(h.service, h); const ev = await rows(ctx, 'SELECT dependency,kind,at FROM b5_dependency_events WHERE at>=$1 ORDER BY at DESC LIMIT 500', [iso(ctx.clock.now() - DAY)]);
      const items = Object.keys(EFFECT).map((d) => { const h = latest.get(d); const status = !conf[d] ? 'not_configured' : h ? h.status : 'unknown'; const recent = ev.filter((e) => e.dependency === d); return { dependency: d, configured: conf[d], status, label: ctx.svc.b8UxStatusLabels.label('health', status === 'unknown' ? 'degraded' : status), lastCheckedAt: h?.checked_at || null, latencyMs: h?.latency_ms ?? null, eventsLast24h: recent.length, lastEvent: recent[0] ? { kind: recent[0].kind, at: recent[0].at } : null, ifDown: EFFECT[d] }; });
      return { items, needsAttention: items.filter((i) => i.configured && ['down', 'degraded', 'unknown'].includes(i.status)).map((i) => i.dependency) };
    },
  }),
);
