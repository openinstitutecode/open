import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-NOT-019', key: 'b6NotificationCosts', name: 'Notification Cost Monitoring', status: 'built' },
  (ctx) => ({
    /** Rates come from PROCTOR_NOTIFICATION_RATES, e.g. {"sms":{"unitCost":0.8,"currency":"KES"}}. A channel with no rate is counted in units and reported with cost "unknown": no figure is invented. */
    rates() { try { return JSON.parse(process.env.PROCTOR_NOTIFICATION_RATES || '{}'); } catch { return {}; } },
    async record(channel, units = 1, notificationId = null) {
      const r = this.rates()[channel]; await ctx.db.query('INSERT INTO b6_notification_costs (id,channel,units,unit_cost,currency,notification_id,at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [uuid(), channel, units, r ? Number(r.unitCost) : -1, r?.currency || '', notificationId, iso(ctx.clock.now())]);
      if (r) await this._budgetCheck(channel).catch(() => {}); return { recorded: true, costKnown: !!r };
    },
    async usage(monthStartIso = iso(Date.UTC(new Date(ctx.clock.now()).getUTCFullYear(), new Date(ctx.clock.now()).getUTCMonth(), 1))) {
      const rows = (await ctx.db.query('SELECT channel, SUM(units) AS units, SUM(CASE WHEN unit_cost >= 0 THEN units * unit_cost ELSE 0 END) AS cost, MIN(currency) AS currency, SUM(CASE WHEN unit_cost < 0 THEN units ELSE 0 END) AS unpriced FROM b6_notification_costs WHERE at >= $1 GROUP BY channel', [monthStartIso])).rows;
      return rows.map((r) => ({ channel: r.channel, units: Number(r.units), cost: Number(r.unpriced) === Number(r.units) ? 'unknown' : Math.round(Number(r.cost) * 100) / 100, currency: r.currency || null, unpricedUnits: Number(r.unpriced) }));
    },
    async setBudget(principal, channel, monthlyLimit, currency) { need(ctx, principal, 'notifications.manage'); if (!channel || !(Number(monthlyLimit) > 0) || !currency) throw badRequest('channel, a positive monthlyLimit and currency are required'); await ctx.db.query('DELETE FROM b6_cost_budgets WHERE channel=$1', [channel]); await ctx.db.query('INSERT INTO b6_cost_budgets (channel,monthly_limit,currency,updated_by,updated_at) VALUES ($1,$2,$3,$4,$5)', [channel, Number(monthlyLimit), currency, principal.userRef, iso(ctx.clock.now())]); await auditAs(ctx, principal, 'notification.budget', 'channel', channel, { monthlyLimit, currency }); return { channel, monthlyLimit: Number(monthlyLimit), currency }; },
    async _budgetCheck(channel) {
      const b = (await ctx.db.query('SELECT * FROM b6_cost_budgets WHERE channel=$1', [channel])).rows[0]; if (!b) return null; const u = (await this.usage()).find((x) => x.channel === channel); if (!u || u.cost === 'unknown') return null; const pct = Math.round((u.cost / Number(b.monthly_limit)) * 100);
      if (pct >= 100) await ctx.svc.opsAlerts?.raise('notification_budget_exceeded', channel, { pct }); else if (pct >= 80) await ctx.svc.opsAlerts?.raise('notification_budget_high', channel, { pct }); return { pct };
    },
  }),
);
