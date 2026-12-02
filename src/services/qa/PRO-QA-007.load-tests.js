import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { provision } from './_provision.js';
import { record } from './_runs.js';

const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : 0; };

export default defineService(
  { code: 'PRO-QA-007', key: 'loadTests', name: 'Load Tests', status: 'blackbox',
    limitations: 'The harness is real and tested at tiny scale (a handful of sessions): it provisions N candidates through the real services, then drives heartbeats and tamper-evident event appends concurrently, measuring latency percentiles, throughput and errors against configurable limits, and records the run. It runs in-process against whatever database the service uses, with no network, no TLS, no video and no real browsers, so its numbers are NOT a capacity statement for production. A realistic test needs the deployed topology, PostgreSQL, and many real clients (for example k6 against /v1/live/*).' },
  (ctx) => ({
    async run(principal, { examId, sessions = 20, rounds = 5, eventsPerRound = 3, maxP95Ms = 250 }) {
      if (!(sessions >= 1 && sessions <= 500) || !(rounds >= 1 && rounds <= 200)) throw badRequest('sessions 1-500, rounds 1-200');
      const provisioned = await provision(ctx, { examId, students: sessions });
      const rows = []; for (const p of provisioned) rows.push((await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [p.sessionId])).rows[0]);
      const lat = { heartbeat: [], event: [] }; let errors = 0;
      const t0 = Date.now();
      for (let r = 0; r < rounds; r++) {
        await Promise.all(rows.map(async (s) => {
          try {
            let t = performance.now(); await ctx.svc.heartbeat.beat(s, {}); lat.heartbeat.push(performance.now() - t);
            for (let e = 0; e < eventsPerRound; e++) { t = performance.now(); await ctx.record(s.id, { type: e % 2 ? 'focus_regained' : 'focus_lost', source: 'client', clientKey: `load:${r}:${e}`, payload: { r, e } }); lat.event.push(performance.now() - t); }
          } catch { errors++; }
        }));
        ctx.clock.advance?.(1000);
      }
      const wall = Math.max(1, Date.now() - t0);
      const total = lat.heartbeat.length + lat.event.length;
      const chains = []; for (const s of rows.slice(0, 5)) chains.push((await ctx.svc.tamperLog.verify(s.id)).ok !== false);
      const report = { sessions, rounds, operations: total, errors, wallMs: wall, opsPerSec: +(total / (wall / 1000)).toFixed(1),
        heartbeat: { p50: +pct(lat.heartbeat, 50).toFixed(2), p95: +pct(lat.heartbeat, 95).toFixed(2), p99: +pct(lat.heartbeat, 99).toFixed(2) },
        event: { p50: +pct(lat.event, 50).toFixed(2), p95: +pct(lat.event, 95).toFixed(2), p99: +pct(lat.event, 99).toFixed(2) }, eventChainsIntact: chains.every(Boolean), maxP95Ms };
      report.pass = errors === 0 && report.eventChainsIntact && report.heartbeat.p95 <= maxP95Ms && report.event.p95 <= maxP95Ms;
      await record(ctx, principal, 'load', { examId, sessions: String(sessions) }, report.pass ? 'pass' : 'fail', report);
      return report;
    },
  }),
);
