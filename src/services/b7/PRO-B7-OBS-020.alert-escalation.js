import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, rows, one, nowIso } from './_util.js';
import { ms, pj } from '../../kernel/util.js';

export const DEFAULT_POLICY = { critical: [[1, 0, 'ops-primary'], [2, 15, 'ops-secondary'], [3, 30, 'ops-manager']], high: [[1, 0, 'ops-primary'], [2, 30, 'ops-secondary']], medium: [[1, 15, 'ops-primary'], [2, 120, 'ops-secondary']], low: [[1, 240, 'ops-primary']] };
const SEVERITY_BY_KIND = [[/outage|down|exhausted|breach|tamper|key_missing|critical/i, 'critical'], [/fail|quarantine|error|spike|backlog|stalled/i, 'high']];

export default defineService(
  { code: 'PRO-B7-OBS-020', key: 'b7AlertEscalation', name: 'Alert Escalation', status: 'built' },
  (ctx) => ({
    severityOf(a) { const d = pj(a.detail, {}); if (['critical', 'high', 'medium', 'low'].includes(d.severity)) return d.severity; for (const [re, s] of SEVERITY_BY_KIND) if (re.test(a.kind)) return s; return 'medium'; },
    async ensureDefaults() { for (const [sev, levels] of Object.entries(DEFAULT_POLICY)) for (const [level, after, target] of levels) await ctx.db.query('INSERT INTO b7_escalation_levels (id,severity,level,after_minutes,target) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (severity, level) DO NOTHING', [`${sev}:${level}`, sev, level, after, target]); },
    async policy() { await this.ensureDefaults(); return rows(ctx, 'SELECT severity,level,after_minutes,target FROM b7_escalation_levels ORDER BY severity, level'); },
    async setLevel(principal, severity, level, afterMinutes, target) { need(ctx, principal, 'ops.manage'); if (!['critical', 'high', 'medium', 'low'].includes(severity)) throw badRequest('bad severity'); if (!Number.isInteger(level) || level < 1 || level > 5 || !Number.isInteger(afterMinutes) || afterMinutes < 0 || !target) throw badRequest('level 1-5, afterMinutes >= 0 and target required'); await ctx.db.query('INSERT INTO b7_escalation_levels (id,severity,level,after_minutes,target) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (severity, level) DO UPDATE SET after_minutes=$4, target=$5', [`${severity}:${level}`, severity, level, afterMinutes, target]); return { severity, level, afterMinutes, target }; },
    /** Someone owns the alert: stops further escalation (level 0 records the acknowledgement). */
    async acknowledge(principal, alertId) { need(ctx, principal, 'ops.manage'); const a = await one(ctx, "SELECT id FROM ops_alerts WHERE id=$1 AND state='open'", [alertId]); if (!a) throw badRequest('no such open alert'); await ctx.db.query('INSERT INTO b7_escalations (id,alert_id,level,target,at) VALUES ($1,$2,0,$3,$4) ON CONFLICT (alert_id, level) DO NOTHING', [`${alertId}:0`, alertId, principal.userRef, nowIso(ctx)]); return { acknowledged: true }; },
    /** Walks every open, unacknowledged alert and sends each level that is due and not yet sent. Sending goes through the integration outbox (channel:ops), so a delivery failure is retried like any other. */
    async tick() {
      await this.ensureDefaults(); const levels = await rows(ctx, 'SELECT severity,level,after_minutes,target FROM b7_escalation_levels ORDER BY level'); const open = await rows(ctx, "SELECT id,kind,dedupe_key,detail,created_at FROM ops_alerts WHERE state='open'"); const sent = [];
      for (const a of open) { if (await one(ctx, 'SELECT 1 AS x FROM b7_escalations WHERE alert_id=$1 AND level=0', [a.id])) continue; const sev = this.severityOf(a); const age = (ctx.clock.now() - ms(a.created_at)) / 60000;
        for (const l of levels.filter((x) => x.severity === sev && age >= Number(x.after_minutes))) { const done = await one(ctx, 'SELECT 1 AS x FROM b7_escalations WHERE alert_id=$1 AND level=$2', [a.id, Number(l.level)]); if (done) continue; await ctx.db.query('INSERT INTO b7_escalations (id,alert_id,level,target,at) VALUES ($1,$2,$3,$4,$5)', [`${a.id}:${l.level}`, a.id, Number(l.level), l.target, nowIso(ctx)]);
          await ctx.svc.webhooks.enqueue({ kind: 'notification', target: 'channel:ops', payload: { type: 'ops_escalation', subject: `[ESCALATION L${l.level} ${sev}] ${a.kind}`, text: `Alert ${a.kind} (${a.dedupe_key}) has been open ${Math.round(age)} minutes. Escalated to ${l.target}.` }, idempotencyKey: `esc:${a.id}:${l.level}` }); sent.push({ alertId: a.id, kind: a.kind, severity: sev, level: Number(l.level), target: l.target }); } }
      return { open: open.length, escalated: sent };
    },
  }),
);
