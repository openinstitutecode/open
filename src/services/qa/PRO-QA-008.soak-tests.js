import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { provision } from './_provision.js';
import { record } from './_runs.js';

export default defineService(
  { code: 'PRO-QA-008', key: 'soakTests', name: 'Soak Tests', status: 'blackbox',
    limitations: 'A simulated-time soak is real and tested: it advances a controllable clock through a long exam (default 3 hours) with regular heartbeats and sweeps, and checks invariants (no false disconnects, the authoritative timer only counts down, event chain intact, bounded heap growth, bounded rows per simulated hour). It needs a simulated clock; with the wall clock it refuses. Hours of REAL elapsed time, real browsers, memory leaks in the client, sleep/wake of laptops and long-lived media sessions have not been exercised.' },
  (ctx) => ({
    async run(principal, { examId, minutes = 180, stepSec = 15, maxHeapGrowthMb = 80 }) {
      if (typeof ctx.clock.advance !== 'function') throw conflict('Soak tests need a simulated clock (ctx.clock.advance)', 'no_simulated_clock');
      if (!(minutes >= 5 && minutes <= 600) || !(stepSec >= 5 && stepSec <= 60)) throw badRequest('minutes 5-600, stepSec 5-60');
      const [p] = await provision(ctx, { examId, students: 1, durationMinutes: minutes + 30 });
      const sid = p.sessionId; const load = async () => (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sid])).rows[0];
      const rowsBefore = Number((await ctx.db.query('SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1', [sid])).rows[0].n);
      const heap0 = process.memoryUsage().heapUsed; let lastRemaining = Infinity; const problems = [];
      const steps = Math.floor((minutes * 60) / stepSec);
      for (let i = 0; i < steps; i++) {
        ctx.clock.advance(stepSec * 1000);
        const s = await load();
        if (s.state === 'disconnected') problems.push(`false disconnect at step ${i}`);
        await ctx.svc.heartbeat.beat(s, {});
        if (i % 4 === 0) { await ctx.svc.heartbeat.sweep(); await ctx.svc.timer.sweep(); }
        const rem = ctx.svc.serverTiming.remaining(await load());
        if (rem > lastRemaining) problems.push(`timer went up at step ${i}`);
        lastRemaining = rem;
        if (i % 40 === 0) await ctx.record(sid, { type: 'focus_lost', source: 'client', clientKey: `soak:${i}`, payload: { i } });
        if (problems.length > 5) break;
      }
      const chain = await ctx.svc.tamperLog.verify(sid);
      const heapMb = (process.memoryUsage().heapUsed - heap0) / 1048576;
      const rowsAdded = Number((await ctx.db.query('SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1', [sid])).rows[0].n) - rowsBefore;
      const hours = minutes / 60;
      if (chain.ok === false) problems.push('event chain broken');
      if (heapMb > maxHeapGrowthMb) problems.push(`heap grew ${heapMb.toFixed(1)} MB`);
      if (rowsAdded / hours > 500) problems.push(`${Math.round(rowsAdded / hours)} events per simulated hour`);
      const report = { minutes, steps, eventsAdded: rowsAdded, heapGrowthMb: +heapMb.toFixed(1), finalState: (await load()).state, remainingMs: lastRemaining, problems, pass: problems.length === 0 };
      await record(ctx, principal, 'soak', { examId, minutes: String(minutes) }, report.pass ? 'pass' : 'fail', report);
      return report;
    },
  }),
);
