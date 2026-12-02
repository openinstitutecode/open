import { defineService } from '../../kernel/define.js';
import { iso, j, ms, uuid } from '../../kernel/util.js';
import { OPTIONAL_PROVIDERS } from '../../lib/service-manifest.js';

export default defineService(
  { code: 'PRO-B5-SVC-009', key: 'b5OptionalDeps', name: 'Optional Dependency Degradation', status: 'built' },
  (ctx) => {
    const st = new Map(); // id -> { state:'closed'|'open'|'half_open', failures, openedAt, lastError }
    const ev = (dependency, kind, detail) => ctx.db.query('INSERT INTO b5_dependency_events (id,dependency,kind,detail,at) VALUES ($1,$2,$3,$4,$5)', [uuid(), dependency, kind, j(detail), iso(ctx.clock.now())]).catch(() => {});
    return {
      /**
       * Calls an optional provider behind a circuit. Open circuit → `fallback()` (or a typed 'unavailable' result) WITHOUT calling the provider,
       * so a dead SMS gateway cannot slow e-mail, sessions or evidence. After cooldownMs one probe call is allowed (half-open).
       */
      async guard(id, fn, { fallback, threshold = 3, cooldownMs = 30000 } = {}) {
        if (!OPTIONAL_PROVIDERS.some((p) => p.id === id)) throw new Error(`unknown optional dependency ${id}`);
        const s = st.get(id) || { state: 'closed', failures: 0 };
        if (s.state === 'open') {
          if (ctx.clock.now() - s.openedAt < cooldownMs) return fallback ? { degraded: true, value: await fallback() } : { degraded: true, unavailable: true };
          s.state = 'half_open';
        }
        try {
          const value = await fn();
          if (s.state !== 'closed' || s.failures) await ev(id, 'recovered', { after: s.failures });
          st.set(id, { state: 'closed', failures: 0 }); return { degraded: false, value };
        } catch (e) {
          s.failures++; s.lastError = String(e.message).slice(0, 160);
          if (s.failures >= threshold || s.state === 'half_open') { s.state = 'open'; s.openedAt = ctx.clock.now(); await ev(id, 'degraded', { failures: s.failures, error: s.lastError }); }
          st.set(id, s);
          return fallback ? { degraded: true, error: s.lastError, value: await fallback() } : { degraded: true, error: s.lastError };
        }
      },
      state() { return Object.fromEntries([...st].map(([k, v]) => [k, { state: v.state, failures: v.failures, openedAt: v.openedAt ? iso(v.openedAt) : null, lastError: v.lastError || null }])); },
      reset(id) { st.delete(id); },
      providers: () => OPTIONAL_PROVIDERS.map((p) => ({ id: p.id, unit: p.unit, configured: p.configured(ctx.config) })),
      _ms: ms,
    };
  },
);
