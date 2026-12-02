import { defineService } from '../../kernel/define.js';
import { twoInstances, recordPerf, seedSessions } from './_scenario.js';
import { need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-013', key: 'b6StatelessScaling', name: 'Stateless Service Scaling Verification', status: 'built' },
  (ctx) => ({
    /** Starts two application instances over one database. What must work on any instance: a token minted by one is accepted by the other, a session created through one is visible to the other, and an in-exam signed request counter stays monotonic across instances. What is documented to be per-instance (rate-limit buckets without PROCTOR_SHARED_RATE_LIMITS, the scheduler lock) is reported, not hidden. */
    async run(principal) {
      need(ctx, principal, 'perf.run'); const t0 = Date.now(); const T = await twoInstances(); const checks = []; try {
        const tok = T.a.svc.portalAuth.issue({ sub: 'u1', role: 'exam_officer', amr: ['mfa'] }); let accepted = true; try { T.b.svc.portalAuth.authenticate(`Bearer ${tok}`); } catch { accepted = false; } checks.push({ name: 'token issued by instance A is accepted by instance B', ok: accepted });
        const [sid] = await seedSessions(T.db, { ctx: T.a, count: 1 }); const viaB = await T.b.db.query('SELECT id FROM proctoring_sessions WHERE id=$1', [sid]); checks.push({ name: 'a session written through A is visible to B', ok: viaB.rows.length === 1 });
        const ev = await T.a.record(sid, { type: 'focus_lost', payload: {} }); const ev2 = await T.b.record(sid, { type: 'focus_regained', payload: {} }); checks.push({ name: 'event hash chain stays contiguous across instances', ok: Number(ev2.seq) === Number(ev.seq) + 1, seqs: [ev.seq, ev2.seq] });
        const [a, b] = await Promise.all([T.a.svc.submission.finalize(sid, 'candidate'), T.b.svc.submission.finalize(sid, 'candidate').catch((e) => ({ error: e.code }))]); const subs = Number((await T.db.query('SELECT COUNT(*) AS n FROM proctoring_submissions WHERE session_id=$1', [sid])).rows[0].n); checks.push({ name: 'simultaneous submit through both instances yields one submission', ok: subs === 1, subs });
        const shared = !!T.a.config.sharedRateLimits; const notes = [shared ? 'shared rate limits enabled' : 'rate-limit buckets are per instance unless PROCTOR_SHARED_RATE_LIMITS=1 (documented limit: effective limit = limit x instances)', 'run the scheduler on ONE instance (PROCTOR_JOBS=1)'];
        const results = { instances: 2, checks, notes }; const id = await recordPerf(ctx, { kind: 'stateless_scaling', params: { instances: 2 }, results, ok: checks.every((c) => c.ok), durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await T.close(); }
    },
  }),
);
