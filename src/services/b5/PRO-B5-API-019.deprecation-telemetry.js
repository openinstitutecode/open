import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-API-019', key: 'b5DeprecationTelemetry', name: 'API Deprecation Telemetry', status: 'built' },
  (ctx) => ({
    /** Counts calls to a deprecated route per day so it is only removed once real usage has stopped. */
    async record(routeKey) {
      const now = iso(ctx.clock.now()); const day = now.slice(0, 10);
      const r = await ctx.db.query('UPDATE b5_api_deprecation_usage SET hits=hits+1, last_seen_at=$1 WHERE route=$2 AND day=$3', [now, routeKey, day]);
      if (!r.rowCount) await ctx.db.query('INSERT INTO b5_api_deprecation_usage (route,day,hits,last_seen_at) VALUES ($1,$2,1,$3) ON CONFLICT (route, day) DO UPDATE SET hits=b5_api_deprecation_usage.hits+1', [routeKey, day, now]);
    },
    async report() {
      const rows = (await ctx.db.query('SELECT route, day, hits, last_seen_at FROM b5_api_deprecation_usage ORDER BY route, day')).rows;
      const byRoute = {}; for (const r of rows) { const e = byRoute[r.route] || (byRoute[r.route] = { route: r.route, totalHits: 0, lastSeenAt: r.last_seen_at, days: [] }); e.totalHits += Number(r.hits); e.lastSeenAt = r.last_seen_at; e.days.push({ day: r.day, hits: Number(r.hits) }); }
      return { routes: Object.values(byRoute) };
    },
  }),
);
