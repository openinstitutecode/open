import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { one, rows, nowIso } from './_util.js';
import { ms } from '../../kernel/util.js';

export const THRESHOLD = 5, WINDOW_MS = 60000, OPEN_MS = 30000;

export default defineService(
  { code: 'PRO-B7-MED-025', key: 'b7MediaProviderOutage', name: 'Media-Provider Outage Handling', status: 'built' },
  (ctx) => ({
    async get(provider) { return (await one(ctx, 'SELECT * FROM b7_provider_circuit WHERE provider=$1', [provider])) || { provider, state: 'closed', failures: 0, window_start: nowIso(ctx), opened_at: null }; },
    async _save(c) { await ctx.db.query('INSERT INTO b7_provider_circuit (provider,state,failures,window_start,opened_at,last_error,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (provider) DO UPDATE SET state=$2, failures=$3, window_start=$4, opened_at=$5, last_error=$6, updated_at=$7', [c.provider, c.state, c.failures, c.window_start, c.opened_at || null, c.last_error || null, nowIso(ctx)]); },
    /** May new rooms use this provider? An open circuit refuses until the cool-down passes, then lets one trial through (half-open). */
    async allow(provider) {
      const c = await this.get(provider); if (c.state === 'closed') return true; if (c.state === 'half_open') return false;
      if (ctx.clock.now() - ms(c.opened_at) >= OPEN_MS) { await this._save({ ...c, state: 'half_open' }); return true; } return false;
    },
    async record(provider, ok, error = null) {
      if (!provider) throw badRequest('provider required'); const c = await this.get(provider); const now = ctx.clock.now();
      if (ok) { if (c.state !== 'closed' || c.failures) await this._save({ provider, state: 'closed', failures: 0, window_start: nowIso(ctx) }); return { state: 'closed' }; }
      const inWindow = now - ms(c.window_start) <= WINDOW_MS; const failures = (inWindow ? Number(c.failures) : 0) + 1; const open = c.state === 'half_open' || failures >= THRESHOLD;
      await this._save({ provider, state: open ? 'open' : 'closed', failures, window_start: inWindow ? c.window_start : nowIso(ctx), opened_at: open ? nowIso(ctx) : null, last_error: String(error || '').slice(0, 200) });
      if (open && c.state !== 'open') { await ctx.svc.opsAlerts?.raise('media_provider_outage', provider, { provider, error: String(error || '').slice(0, 200) }).catch(() => {}); } return { state: open ? 'open' : 'closed', failures };
    },
    /** Runs fn against the provider; on refusal or failure the caller gets the peer-to-peer fallback instead of an error. */
    async run(provider, fn, fallback = () => ({ provider: 'p2p', fallback: true })) { if (!(await this.allow(provider))) return fallback(); try { const out = await fn(); await this.record(provider, true); return out; } catch (e) { await this.record(provider, false, e.message); return fallback(); } },
    async status() { return rows(ctx, 'SELECT provider,state,failures,opened_at,last_error,updated_at FROM b7_provider_circuit ORDER BY provider'); },
  }),
);
