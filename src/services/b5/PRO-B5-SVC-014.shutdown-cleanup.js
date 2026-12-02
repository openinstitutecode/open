import { defineService } from '../../kernel/define.js';
import { withTimeout } from './_util.js';

export default defineService(
  { code: 'PRO-B5-SVC-014', key: 'b5ShutdownCleanup', name: 'Service Shutdown Cleanup', status: 'built' },
  (ctx) => {
    const hooks = (ctx.b5Cleanup ||= []);
    return {
      /** Registers a cleanup (release locks/leases, close streams, flush buffers). Hooks run in reverse registration order. */
      register(name, fn) { const i = hooks.findIndex((h) => h.name === name); if (i >= 0) hooks[i] = { name, fn }; else hooks.push({ name, fn }); },
      list: () => hooks.map((h) => h.name),
      /** One failing or hanging hook never prevents the others from running. */
      async runAll({ perHookTimeoutMs = 5000 } = {}) {
        const results = [];
        for (const h of [...hooks].reverse()) {
          try { const r = await withTimeout(Promise.resolve().then(h.fn), perHookTimeoutMs, h.name); results.push({ name: h.name, ok: true, detail: r ?? null }); }
          catch (e) { results.push({ name: h.name, ok: false, error: e.code === 'timeout' ? 'timeout' : String(e.message).slice(0, 200) }); }
        }
        return results;
      },
    };
  },
);
