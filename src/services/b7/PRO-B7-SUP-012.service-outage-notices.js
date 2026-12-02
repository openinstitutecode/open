import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { rows } from './_util.js';

export default defineService(
  { code: 'PRO-B7-SUP-012', key: 'b7SupOutage', name: 'Service Outage Notices', status: 'blackbox', limitations: 'The combined status is tested through the API; the browser banner was NOT opened in a browser.' },
  (ctx) => ({
    /** What support should know before taking a call: published notices that are in force now, providers currently refused by their circuit breaker, providers that failed their last probe, and open operational alerts. If one cause explains many tickets, support says so instead of troubleshooting each candidate. */
    async current(principal) {
      if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); const now = new Date(ctx.clock.now()).toISOString(); const notices = await rows(ctx, "SELECT id,severity,title,body,starts_at,ends_at FROM b6_notices WHERE status='published' AND starts_at <= $1 AND (ends_at IS NULL OR ends_at > $1) ORDER BY starts_at DESC", [now]);
      const circuits = (await ctx.svc.b7MediaProviderOutage.status()).filter((c) => c.state !== 'closed').map((c) => ({ provider: c.provider, state: c.state, since: c.opened_at })); const probes = await rows(ctx, 'SELECT provider, ok FROM b7_provider_health WHERE at >= $1 ORDER BY at DESC LIMIT 50', [new Date(ctx.clock.now() - 3600000).toISOString()]); const seen = new Set(), failing = []; for (const p of probes) { if (seen.has(p.provider)) continue; seen.add(p.provider); if (!Number(p.ok)) failing.push(p.provider); }
      const alerts = await rows(ctx, "SELECT kind,created_at FROM ops_alerts WHERE state='open' ORDER BY created_at DESC LIMIT 10"); const degraded = notices.length > 0 || circuits.length > 0 || failing.length > 0; return { degraded, notices, providerCircuits: circuits, providersFailingProbe: failing, openAlerts: alerts.map((a) => ({ kind: a.kind, since: a.created_at })), tellCandidates: degraded ? 'There is a known service problem. Reassure the candidate that their work and time are protected, and do not troubleshoot their device.' : null };
    },
  }),
);
