import { defineService } from '../../kernel/define.js';
import { need, count, one, round } from './_util.js';
import { iso } from '../../kernel/util.js';

const ratio = (good, total) => (total ? round((100 * good) / total, 3) : null);

export default defineService(
  { code: 'PRO-B7-OBS-017', key: 'b7Slis', name: 'Service-Level Indicators', status: 'built' },
  (ctx) => ({
    list() { return ['availability', 'submission_success', 'evidence_upload_success', 'notification_delivery', 'outbox_delivery', 'api_success', 'api_latency_p95_ms']; },
    /** Each indicator is a measured fraction (percent) over a window, with the counts behind it so a figure can be checked. A null value means no events in the window, never "perfect". */
    async measure(name, { windowMs = 24 * 3600000 } = {}) {
      const since = iso(ctx.clock.now() - windowMs); const q = (sql, p = [since]) => count(ctx, sql, p);
      switch (name) {
        case 'availability': { const t = await q('SELECT COUNT(*) AS n FROM proctoring_service_health WHERE checked_at >= $1'), g = await q("SELECT COUNT(*) AS n FROM proctoring_service_health WHERE checked_at >= $1 AND status='ok'"); return { name, unit: 'percent', value: ratio(g, t), good: g, total: t }; }
        case 'submission_success': { const t = await q("SELECT COUNT(*) AS n FROM proctoring_sessions WHERE closed_at >= $1 AND started_at IS NOT NULL"), g = await q("SELECT COUNT(*) AS n FROM proctoring_sessions s JOIN proctoring_submissions u ON u.session_id=s.id WHERE s.closed_at >= $1"); return { name, unit: 'percent', value: ratio(g, t), good: g, total: t }; }
        case 'evidence_upload_success': { const t = await q('SELECT COUNT(*) AS n FROM proctoring_evidence WHERE created_at >= $1'), g = await q("SELECT COUNT(*) AS n FROM proctoring_evidence WHERE created_at >= $1 AND state='sealed'"); return { name, unit: 'percent', value: ratio(g, t), good: g, total: t }; }
        case 'notification_delivery': { const g = await q("SELECT COUNT(*) AS n FROM b5_notifications WHERE created_at >= $1 AND status IN ('sent','delivered')"), b = await q("SELECT COUNT(*) AS n FROM b5_notifications WHERE created_at >= $1 AND status IN ('failed','dead')"); return { name, unit: 'percent', value: ratio(g, g + b), good: g, total: g + b }; }
        case 'outbox_delivery': { const g = await q("SELECT COUNT(*) AS n FROM integration_outbox WHERE created_at >= $1 AND status='delivered'"), b = await q("SELECT COUNT(*) AS n FROM integration_outbox WHERE created_at >= $1 AND status IN ('dead','failed')"); return { name, unit: 'percent', value: ratio(g, g + b), good: g, total: g + b }; }
        case 'api_success': { const r = await one(ctx, 'SELECT SUM(count) AS c, SUM(errors) AS e FROM b6_latency_rollups WHERE bucket_at >= $1', [since]); const c = Number(r?.c || 0), e = Number(r?.e || 0); return { name, unit: 'percent', value: ratio(c - e, c), good: c - e, total: c }; }
        case 'api_latency_p95_ms': { const r = await one(ctx, 'SELECT MAX(p95) AS p FROM b6_latency_rollups WHERE bucket_at >= $1', [since]); return { name, unit: 'ms', value: r?.p === null || r?.p === undefined ? null : round(Number(r.p)), good: null, total: null }; }
        default: return null;
      }
    },
    async all(principal, opts) { need(ctx, principal, 'report.view'); const out = []; for (const n of this.list()) out.push(await this.measure(n, opts)); return out; },
  }),
);
