import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, rows, round, nowIso } from './_util.js';

export const DEFAULTS = [['availability', 99.5, 30], ['submission_success', 99.9, 30], ['evidence_upload_success', 99, 30], ['notification_delivery', 98, 30], ['outbox_delivery', 99, 30], ['api_success', 99.5, 30], ['api_latency_p95_ms', 800, 30]];

export default defineService(
  { code: 'PRO-B7-OBS-018', key: 'b7Slos', name: 'Service-Level Objectives', status: 'built' },
  (ctx) => ({
    async ensureDefaults(principal = { userRef: 'system' }) { for (const [sli, target, days] of DEFAULTS) await ctx.db.query('INSERT INTO b7_slos (id,sli,target,window_days,updated_by,updated_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (sli) DO NOTHING', [`slo:${sli}`, sli, target, days, principal.userRef, nowIso(ctx)]); return this.list(); },
    async list() { return rows(ctx, 'SELECT sli,target,window_days FROM b7_slos ORDER BY sli'); },
    async set(principal, sli, target, windowDays = 30) { need(ctx, principal, 'ops.manage'); if (!ctx.svc.b7Slis.list().includes(sli)) throw badRequest('unknown indicator'); if (!Number.isFinite(target) || target <= 0 || (sli !== 'api_latency_p95_ms' && target > 100)) throw badRequest('target out of range'); if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > 90) throw badRequest('windowDays must be 1 to 90'); await ctx.db.query('INSERT INTO b7_slos (id,sli,target,window_days,updated_by,updated_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (sli) DO UPDATE SET target=$3, window_days=$4, updated_by=$5, updated_at=$6', [`slo:${sli}`, sli, target, windowDays, principal.userRef, nowIso(ctx)]); return { sli, target, windowDays }; },
    /** For a percentage SLO the error budget is (100 - target)% of events: how much of it is spent, how much is left and how fast it is burning relative to a steady spend. Latency objectives are met or breached. */
    budget(slo, m) {
      if (m.value === null) return { status: 'no_data', target: slo.target }; if (slo.sli === 'api_latency_p95_ms') return { status: m.value <= slo.target ? 'met' : 'breached', value: m.value, target: slo.target };
      const allowed = 100 - slo.target; const spent = 100 - m.value; const used = allowed > 0 ? round((100 * spent) / allowed, 1) : spent > 0 ? 999 : 0; return { status: spent <= allowed ? (used >= 80 ? 'at_risk' : 'met') : 'breached', value: m.value, target: slo.target, budgetUsedPercent: used, budgetRemainingPercent: round(Math.max(0, 100 - used), 1) };
    },
    async evaluate(principal) { need(ctx, principal, 'report.view'); await this.ensureDefaults(); const out = []; for (const s of await this.list()) { const m = await ctx.svc.b7Slis.measure(s.sli, { windowMs: Number(s.window_days) * 86400000 }); out.push({ sli: s.sli, windowDays: Number(s.window_days), ...this.budget({ sli: s.sli, target: Number(s.target) }, m), counts: { good: m.good, total: m.total } }); } return { objectives: out, breached: out.filter((o) => o.status === 'breached').map((o) => o.sli), atRisk: out.filter((o) => o.status === 'at_risk').map((o) => o.sli) }; },
  }),
);
