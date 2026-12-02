import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-EVT-012', key: 'b5EventLag', name: 'Consumer Lag Monitoring', status: 'built' },
  (ctx) => ({
    async lag({ warnSec = 60 } = {}) {
      const out = [];
      for (const c of await ctx.svc.b5EventBoundaries.consumers()) {
        const p = (await ctx.db.query("SELECT COUNT(*) AS n, MIN(e.created_at) AS oldest FROM b5_event_deliveries d JOIN b5_events e ON e.id=d.event_id WHERE d.consumer=$1 AND d.status='pending'", [c.name])).rows[0];
        const dead = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM b5_event_deliveries WHERE consumer=$1 AND status='dead'", [c.name])).rows[0].n);
        const lagSec = p.oldest ? Math.max(0, Math.round((ctx.clock.now() - ms(p.oldest)) / 1000)) : 0;
        out.push({ consumer: c.name, pending: Number(p.n), oldestPendingAgeSec: lagSec, dead, status: lagSec > warnSec || dead ? 'lagging' : 'ok' });
      }
      const lagging = out.filter((x) => x.status === 'lagging'); for (const l of lagging) await ctx.svc.opsAlerts.raise('event_consumer_lag', l.consumer, l).catch(() => {});
      return { consumers: out };
    },
  }),
);
