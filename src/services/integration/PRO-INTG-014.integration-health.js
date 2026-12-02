import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-INTG-014', key: 'integrationHealth', name: 'Integration Health Dashboard', status: 'built' },
  (ctx) => ({
    /** Dependency status for staff. Contains counts, ages and error classes only; never secrets, URLs with credentials, payloads or media. */
    async snapshot() {
      const q = async (sql, p = []) => (await ctx.db.query(sql, p)).rows;
      const outbox = Object.fromEntries((await q('SELECT status, COUNT(*) AS n FROM integration_outbox GROUP BY status')).map((r) => [r.status, Number(r.n)]));
      const lastOk = (await q("SELECT MAX(delivered_at) AS t FROM integration_outbox WHERE status='delivered'"))[0]?.t;
      const rec = await ctx.svc.eventReconciliation.report();
      const health = (await ctx.svc.health.snapshot()).map((h) => ({ service: h.service, status: h.status, checkedAt: h.checkedAt }));
      const ops = (await ctx.svc.opsAlerts.open()).map((a) => ({ kind: a.kind, since: a.createdAt }));
      const portalConfigured = !!ctx.config.webhook.url;
      const problems = [];
      if (!portalConfigured) problems.push('portal webhook URL is not configured; outbound events are queued only');
      if (rec.dead.length) problems.push(`${rec.dead.length} dead-letter event(s)`);
      if (rec.stalled.length) problems.push(`${rec.stalled.length} stalled event(s): is the delivery worker running?`);
      if (health.some((h) => h.status === 'down')) problems.push('a monitored dependency is down');
      return { status: problems.length ? 'attention' : 'ok', problems, portal: { configured: portalConfigured, lastDeliveredAt: ms(lastOk) }, outbox, oldestUndeliveredAgeMs: rec.oldestUndeliveredAgeMs, dependencies: health, openOpsAlerts: ops };
    },
  }),
);
