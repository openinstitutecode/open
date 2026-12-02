import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { isolatedContext, seedSessions, recordPerf, drive } from './_scenario.js';
import { need, stats } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-023', key: 'b6QaLoadSoak', name: 'Load and Soak Testing', status: 'built' },
  (ctx) => ({
    /** A mixed candidate workload (events, answers lookups, heartbeats, submits) held for `seconds`, in slices; each slice's latency and the heap are recorded, so a slowdown or leak over time is visible as a trend rather than hidden in one average. Short by default; a real soak is hours (set seconds accordingly). */
    async run(principal, { seconds = 6, slices = 3, sessions = 60, concurrency = 8 } = {}) {
      need(ctx, principal, 'qa.verify'); if (seconds < 1 || seconds > 86400 || slices < 1 || slices > 60) throw badRequest('seconds 1-86400, slices 1-60'); const t0 = Date.now(); const iso = await isolatedContext(); try {
        const ids = await seedSessions(iso.db, { ctx: iso.ctx, count: sessions }); const S = iso.ctx.svc; if (global.gc) global.gc(); const heap0 = process.memoryUsage().heapUsed; const per = []; let n = 0; const sliceMs = (seconds * 1000) / slices;
        for (let s = 0; s < slices; s++) { const end = Date.now() + sliceMs; const lat = []; let errors = 0; while (Date.now() < end) { const r = await drive(concurrency * 4, concurrency, async (i) => { const sid = ids[(n++) % sessions]; const k = i % 4; if (k === 0) await iso.ctx.record(sid, { type: 'focus_lost', payload: {}, clientKey: `e${n}` }); else if (k === 1) await iso.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sid]); else if (k === 2) await iso.db.query('UPDATE proctoring_sessions SET last_heartbeat_at=$1 WHERE id=$2', [new Date().toISOString(), sid]); else await S.b6ApiLatency.record('GET /x', 3, 200); }); lat.push(...r.lat); errors += r.errors; } per.push({ slice: s + 1, ops: lat.length, errors, latencyMs: stats(lat) }); }
        if (global.gc) global.gc(); const heapGrowthMb = Math.round(((process.memoryUsage().heapUsed - heap0) / 1048576) * 10) / 10; const first = per[0].latencyMs.p95, last = per[per.length - 1].latencyMs.p95; const degraded = first && last && last > first * 2 && last > 20; const results = { seconds, slices: per, heapGrowthMb, gcExposed: !!global.gc, p95Trend: { first, last }, latencyMs: stats(per.flatMap(() => [])), degradedOverTime: !!degraded };
        const ok = per.every((p) => p.errors === 0) && !degraded; const id = await recordPerf(ctx, { kind: 'load_soak', params: { seconds, slices, sessions, concurrency }, results, ok, durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ok, ...results };
      } finally { await iso.close(); }
    },
  }),
);
