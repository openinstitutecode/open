import { defineService } from '../../kernel/define.js';
import { iso, j, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-SVC-017', key: 'b5FailureIsolation', name: 'Service Failure Isolation', status: 'built' },
  (ctx) => {
    const st = new Map();
    return {
      /** Bulkhead for a background worker or optional module: repeated failures quarantine ONLY that unit of work for a cooldown; callers continue. */
      async run(name, fn, { threshold = 3, cooldownMs = 60000 } = {}) {
        const s = st.get(name) || { failures: 0, quarantinedUntil: 0, runs: 0, lastError: null };
        if (s.quarantinedUntil > ctx.clock.now()) { s.skipped = (s.skipped || 0) + 1; st.set(name, s); return { skipped: true, reason: 'quarantined' }; }
        s.runs++;
        try { const value = await fn(); s.failures = 0; s.quarantinedUntil = 0; st.set(name, s); return { skipped: false, value }; }
        catch (e) {
          s.failures++; s.lastError = String(e.message).slice(0, 160);
          if (s.failures >= threshold) { s.quarantinedUntil = ctx.clock.now() + cooldownMs; await ctx.db.query('INSERT INTO b5_dependency_events (id,dependency,kind,detail,at) VALUES ($1,$2,$3,$4,$5)', [uuid(), name, 'isolated', j({ failures: s.failures, cooldownMs }), iso(ctx.clock.now())]).catch(() => {}); }
          st.set(name, s); return { skipped: false, error: s.lastError };
        }
      },
      state() { return Object.fromEntries([...st].map(([k, v]) => [k, { failures: v.failures, runs: v.runs, skipped: v.skipped || 0, quarantined: v.quarantinedUntil > ctx.clock.now(), quarantinedUntil: v.quarantinedUntil ? iso(v.quarantinedUntil) : null, lastError: v.lastError }])); },
      release(name) { const s = st.get(name); if (s) { s.failures = 0; s.quarantinedUntil = 0; } return !!s; },
    };
  },
);
