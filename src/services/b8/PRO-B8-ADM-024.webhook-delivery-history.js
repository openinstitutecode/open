import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-024', key: 'b8AdmWebhooks', name: "Webhook Delivery History", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async history(p, q = {}) {
      need(ctx, p, 'integration.manage', 'events.manage'); const pg = pageOf(q); const days = Math.min(90, Math.max(1, Number(q.days) || 7)); const list = await rows(ctx, "SELECT id,target,status,attempts,last_error,created_at,delivered_at,payload FROM integration_outbox WHERE kind='webhook' AND created_at>=$1 ORDER BY created_at DESC LIMIT 2000", [iso(ctx.clock.now() - days * DAY)]); const f = list.filter((r) => !q.status || r.status === q.status);
      const delivered = list.filter((r) => r.status === 'delivered'); const lat = delivered.filter((r) => r.delivered_at).map((r) => ms(r.delivered_at) - ms(r.created_at));
      return { days, summary: { total: list.length, delivered: delivered.length, pending: list.filter((r) => r.status === 'pending').length, failed: list.filter((r) => ['failed', 'dead'].includes(r.status)).length, successPct: pct(delivered.length, list.length), medianLatencyMs: median(lat), p95LatencyMs: percentile(lat, 0.95), retriedDeliveries: list.filter((r) => Number(r.attempts) > 1).length }, ...paged(f.map((r) => ({ id: r.id, target: r.target, status: r.status, attempts: Number(r.attempts), type: pj(r.payload, {})?.type || null, at: r.created_at, deliveredAt: r.delivered_at, error: r.last_error ? String(r.last_error).slice(0, 120) : null })), pg) };
    },
  }),
);
