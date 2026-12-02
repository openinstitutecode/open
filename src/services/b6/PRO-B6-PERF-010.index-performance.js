import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso as isoT, uuid } from '../../kernel/util.js';
import { isolatedContext, seedSessions, recordPerf } from './_scenario.js';
import { need, stats } from './_util.js';

export const CASES = [
  { name: 'rare_event_type_count', index: 'idx_events_type', sql: 'SELECT COUNT(*) AS n FROM proctoring_events WHERE type=$1', param: () => 'focus_regained' },
  { name: 'evidence_by_session_state', index: 'idx_evidence_session', sql: "SELECT id FROM proctoring_evidence WHERE session_id=$1 AND state='sealed'", param: (ctx) => ctx.sid },
];

export default defineService(
  { code: 'PRO-B6-PERF-010', key: 'b6IndexPerformance', name: 'Database Index Performance Test', status: 'blackbox',
    limitations: 'Measured on SQLite with representative row counts: it proves an index is used and how much it saves there. PostgreSQL planner behaviour and absolute timings on production hardware were NOT measured.' },
  (ctx) => ({
    /** Fills a table with representative rows across many sessions and times the hot query with the index and again with it dropped; the plan is read back so "faster" is tied to "index used". */
    async run(principal, { rows = 20000, sessions = 200, repeats = 30 } = {}) {
      need(ctx, principal, 'perf.run'); if (rows > 200000) throw badRequest('capped at 200,000 rows'); const t0 = Date.now(); const iso = await isolatedContext(); try {
        const ids = await seedSessions(iso.db, { ctx: iso.ctx, count: sessions }); const q = iso.db.query.bind(iso.db); const now = isoT(Date.now());
        for (let i = 0; i < rows; i++) await iso.ctx.record(ids[i % sessions], { type: i % 100 === 0 ? 'focus_regained' : 'focus_lost', payload: { i }, clientKey: `k${i}` });
        const count = Number((await q('SELECT COUNT(*) AS n FROM proctoring_events')).rows[0].n); const cs = [];
        const time = async (sql, p) => { const lat = []; for (let i = 0; i < repeats; i++) { const t = process.hrtime.bigint(); await q(sql, p); lat.push(Number(process.hrtime.bigint() - t) / 1e6); } return stats(lat); };
        const idx = (await q("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='proctoring_events' AND sql IS NOT NULL").catch(() => ({ rows: [] }))).rows.map((r) => r.name); const target = CASES[0]; const withIndex = await time(target.sql, [target.param()]); const plan = (await q(`EXPLAIN QUERY PLAN ${target.sql}`, [target.param()]).catch(() => ({ rows: [] }))).rows.map((r) => r.detail).join(' ');
        const candidates = idx.filter((n) => n === target.index); for (const n of candidates) await q(`DROP INDEX ${n}`); const without = await time(target.sql, [target.param()]); const plan2 = (await q(`EXPLAIN QUERY PLAN ${target.sql}`, [target.param()]).catch(() => ({ rows: [] }))).rows.map((r) => r.detail).join(' ');
        const speedup = withIndex.p50 ? Math.round((without.p50 / withIndex.p50) * 10) / 10 : null; cs.push({ case: target.name, rows: count, indexesDropped: candidates, withIndexMsP50: withIndex.p50, withoutIndexMsP50: without.p50, speedup, planWithIndex: plan.slice(0, 120), planWithout: plan2.slice(0, 120), indexUsed: plan ? /USING (COVERING )?INDEX/i.test(plan) : null, planAvailable: !!plan });
        const results = { cases: cs }; const id = await recordPerf(ctx, { kind: 'index_performance', params: { rows, sessions, repeats }, results, ok: cs.every((c) => c.speedup !== null && c.speedup >= 1.5), durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await iso.close(); }
    },
  }),
);
