import { defineService } from '../../kernel/define.js';
import { handlerFor } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-008', key: 'b5JobTimeout', name: 'Job Timeout Enforcement', status: 'built' },
  (ctx) => ({
    timeoutFor(type) { return handlerFor(ctx, type)?.timeoutMs ?? 60000; },
    /** Races the handler against its runtime limit and signals it to stop (AbortSignal); a handler that ignores the signal is isolated: its late result is discarded. */
    async run(type, fn) {
      const ac = new AbortController(); let t;
      const limit = new Promise((r) => { t = setTimeout(() => { ac.abort(); r({ timedOut: true }); }, this.timeoutFor(type)); t.unref?.(); });
      try { const r = await Promise.race([Promise.resolve().then(() => fn(ac.signal)).then((value) => ({ value }), (error) => ({ error })), limit]); return r; }
      finally { clearTimeout(t); }
    },
  }),
);
