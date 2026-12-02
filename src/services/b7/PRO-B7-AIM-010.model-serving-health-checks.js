import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { put, rows, nowIso } from './_util.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-AIM-010', key: 'b7ModelHealth', name: 'Model-Serving Health Checks', status: 'built' },
  (ctx) => ({
    /** Runs a probe function (a canned input through the model) with a deadline, records the outcome, and reports a state based on the last results: healthy, degraded (one failure or slow) or down (three consecutive failures). */
    async check(model, probe, { timeoutMs = 3000, slowMs = 1500 } = {}) {
      if (!model) throw badRequest('model required'); const t0 = Date.now(); let ok = true, error = null;
      try { await Promise.race([Promise.resolve().then(probe), new Promise((_, rej) => { const t = setTimeout(() => rej(new Error('probe timed out')), timeoutMs); t.unref?.(); })]); } catch (e) { ok = false; error = String(e.message).slice(0, 160); }
      const latency = Date.now() - t0; await put(ctx, 'b7_model_health', { model: String(model).slice(0, 80), ok: ok ? 1 : 0, latency_ms: latency, error, at: nowIso(ctx) }); return { model, ok, latencyMs: latency, error, ...(await this.state(model, { slowMs })) };
    },
    async state(model, { slowMs = 1500 } = {}) {
      const r = await rows(ctx, 'SELECT ok,latency_ms FROM b7_model_health WHERE model=$1 ORDER BY at DESC LIMIT 5', [model]); if (!r.length) return { state: 'unknown', consecutiveFailures: 0 }; let fails = 0; for (const x of r) { if (Number(x.ok)) break; fails++; }
      const state = fails >= 3 ? 'down' : fails >= 1 || Number(r[0].latency_ms) > slowMs ? 'degraded' : 'healthy'; if (state === 'down') await ctx.svc.opsAlerts?.raise('model_down', model, { model, consecutiveFailures: fails }).catch(() => {}); return { state, consecutiveFailures: fails };
    },
    async overview() { const ms = await rows(ctx, 'SELECT DISTINCT model FROM b7_model_health'); const out = []; for (const m of ms) out.push({ model: m.model, ...(await this.state(m.model)) }); return out; },
    async purge(olderThanMs = 7 * 86400000) { return { purged: (await ctx.db.query('DELETE FROM b7_model_health WHERE at < $1', [iso(ctx.clock.now() - olderThanMs)])).rowCount }; },
  }),
);
