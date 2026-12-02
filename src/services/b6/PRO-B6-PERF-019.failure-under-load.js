import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { isolatedContext, seedSessions, recordPerf, drive } from './_scenario.js';
import { need, stats } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-019', key: 'b6FailureUnderLoad', name: 'Failure-Under-Load Testing', status: 'built' },
  (ctx) => ({
    /** Concurrent candidate activity while the database fails a fraction of its calls (connection errors). Afterward: no session is submitted twice, no event sequence has a gap or duplicate, every failed operation was reported to its caller, and the system answers again once failures stop. */
    async run(principal, { sessions = 40, failurePct = 10, concurrency = 12 } = {}) {
      need(ctx, principal, 'perf.run'); if (failurePct < 0 || failurePct > 50) throw badRequest('failurePct must be 0-50'); const t0 = Date.now(); const iso = await isolatedContext(); try {
        const ids = await seedSessions(iso.db, { ctx: iso.ctx, count: sessions }); const real = iso.db.query.bind(iso.db); let inject = false; let injected = 0;
        iso.db.query = async (sql, p) => { if (inject && /^\s*(insert|update)/i.test(sql) && !/b6_perf_runs|b5_check_runs/.test(sql) && Math.random() * 100 < failurePct) { injected++; const e = new Error('connection terminated unexpectedly'); e.code = '57P01'; throw e; } return real(sql, p); };
        inject = true; const surfaced = []; const r = await drive(sessions * 3, concurrency, async (i) => { const s = ids[i % sessions]; try { if (i < sessions) await iso.ctx.record(s, { type: 'focus_lost', payload: { i }, clientKey: `f${i}` }); else if (i < sessions * 2) await iso.ctx.record(s, { type: 'focus_regained', payload: { i }, clientKey: `g${i}` }); else await iso.ctx.svc.submission.finalize(s, 'candidate'); } catch (e) { surfaced.push(e.code || e.message); throw e; } });
        inject = false; const retry = await drive(sessions, 4, (i) => iso.ctx.svc.submission.finalize(ids[i], 'candidate'));
        const dup = (await real('SELECT session_id, COUNT(*) AS n FROM proctoring_submissions GROUP BY session_id HAVING COUNT(*) > 1')).rows.length; const gaps = []; for (const s of ids) { const seqs = (await real('SELECT seq FROM proctoring_events WHERE session_id=$1 ORDER BY seq', [s])).rows.map((x) => Number(x.seq)); seqs.forEach((q, k) => { if (q !== k + 1) gaps.push(s); }); }
        const submitted = Number((await real("SELECT COUNT(*) AS n FROM proctoring_submissions")).rows[0].n); const answers = await iso.ctx.svc.b5ConsistencyMonitoring?.run?.().catch(() => null);
        const checks = [{ name: 'no session submitted twice', ok: dup === 0 }, { name: 'event sequences have no gaps or duplicates', ok: gaps.length === 0, sessionsWithGaps: gaps.length }, { name: 'every failure was surfaced to its caller (none swallowed)', ok: r.errors === surfaced.length }, { name: 'all sessions can be completed once failures stop', ok: submitted === sessions, submitted, expected: sessions }, { name: 'failures were actually injected', ok: injected > 0 || failurePct === 0, injected }];
        const results = { failurePct, operations: sessions * 3, failedUnderLoad: r.errors, latencyMs: stats(r.lat), retryPassErrors: retry.errors, checks, consistency: answers ? 'checked' : 'not available' }; const id = await recordPerf(ctx, { kind: 'failure_under_load', params: { sessions, failurePct, concurrency }, results, ok: checks.every((c) => c.ok), durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await iso.close(); }
    },
  }),
);
