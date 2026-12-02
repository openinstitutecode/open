import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { isolatedContext, seedSessions, recordPerf, drive } from './_scenario.js';
import { stats, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-002', key: 'b6ConnectionSizing', name: 'Database Connection Sizing', status: 'blackbox',
    limitations: 'The arithmetic and the representative-query timing are tested on an in-memory SQLite database. The query times that drive the recommendation were NOT measured against PostgreSQL, so the pool size printed for a real deployment is a method, not a measurement, until run with DATABASE_URL.' },
  (ctx) => ({
    /** Little's law: connections busy = requests per second x seconds of database time per request. Add headroom for bursts and cap by what the server allows. */
    size({ peakRps, dbMsPerRequest, headroom = 1.5, serverMaxConnections = 100, instances = 1, reserved = 10 }) {
      if (![peakRps, dbMsPerRequest].every((x) => Number.isFinite(x) && x > 0)) throw badRequest('peakRps and dbMsPerRequest must be positive numbers');
      const busy = peakRps * (dbMsPerRequest / 1000); const perInstance = Math.max(2, Math.ceil((busy * headroom) / instances)); const budget = Math.floor((serverMaxConnections - reserved) / instances);
      return { averageBusyConnections: Math.round(busy * 100) / 100, recommendedPoolPerInstance: Math.min(perInstance, budget), serverBudgetPerInstance: budget, limitedByServer: perInstance > budget, warning: perInstance > budget ? 'the database server cannot supply this many connections: add a pooler (PgBouncer) or reduce database time per request' : null };
    },
    /** Times the queries a live exam performs most (heartbeat update, event insert, answer save lookup, dashboard summary) in an isolated database and reports database time per request. */
    async measure(principal, { peakRps = 100, instances = 1, samples = 200 } = {}) {
      need(ctx, principal, 'perf.run'); const t0 = Date.now(); const iso = await isolatedContext(); try {
        const [sid] = await seedSessions(iso.db, { ctx: iso.ctx, count: 1 }); const q = iso.db.query.bind(iso.db); const ops = {
          heartbeat: () => q("UPDATE proctoring_sessions SET last_heartbeat_at=$1, hb_counter=hb_counter+1 WHERE id=$2", [new Date().toISOString(), sid]),
          session_lookup: () => q('SELECT * FROM proctoring_sessions WHERE id=$1', [sid]),
          dashboard_count: () => q("SELECT state, COUNT(*) AS n FROM proctoring_sessions WHERE exam_id='PX1' GROUP BY state"),
        }; const per = {}; for (const [name, fn] of Object.entries(ops)) { const r = await drive(samples, 1, fn); per[name] = stats(r.lat); }
        const dbMs = per.heartbeat.mean + per.session_lookup.mean * 2 + per.dashboard_count.mean * 0.1; const sizing = this.size({ peakRps, dbMsPerRequest: dbMs, instances });
        const results = { perQuery: per, assumedDbMsPerRequest: Math.round(dbMs * 1000) / 1000, sizing, measuredOn: iso.db.kind || 'sqlite' }; const id = await recordPerf(ctx, { kind: 'connection_sizing', params: { peakRps, instances, samples }, results, ok: true, durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await iso.close(); }
    },
  }),
);
