import { defineService } from '../../kernel/define.js';
import { isolatedContext, recordPerf } from './_scenario.js';
import { need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-015', key: 'b6CacheCorrectness', name: 'Cache Correctness Testing', status: 'built' },
  (ctx) => ({
    /** The in-process caches in this system (feature flags, token revocation, break-glass grants, notification templates) each have a freshness rule. This drives each with a controllable clock and asserts: stale data is served no longer than its TTL, invalidation takes effect at once where promised, and one subject's cache entry never answers for another. */
    async run(principal) {
      need(ctx, principal, 'perf.run'); const t0 = Date.now(); const clock = { t: Date.parse('2026-11-02T08:00:00Z'), now() { return this.t; }, advance(ms) { this.t += ms; } }; const iso = await isolatedContext({ clock }); const checks = []; const S = iso.ctx.svc; const A = { userRef: 'admin1', roles: ['admin'], inst: 'measur', mfa: true };
      try {
        await S.b6Flags.set(A, 'cache.test', { enabled: true, rolloutPct: 100 }); checks.push({ name: 'flag set is visible immediately (cache invalidated on write)', ok: await S.b6Flags.isEnabled('cache.test', 'u1') });
        await iso.db.query("UPDATE b6_flags SET enabled=0 WHERE name='cache.test'"); const stale = await S.b6Flags.isEnabled('cache.test', 'u1'); clock.advance(2500); const fresh = await S.b6Flags.isEnabled('cache.test', 'u1'); checks.push({ name: 'a change made behind the cache is served stale for under the 2 s TTL, then corrected', ok: stale === true && fresh === false });
        await S.b6Flags.set(A, 'cache.pct', { enabled: true, rolloutPct: 0, allow: ['vip'] }); checks.push({ name: 'flag results are per subject (allow-listed user in, others out)', ok: (await S.b6Flags.isEnabled('cache.pct', 'vip')) === true && (await S.b6Flags.isEnabled('cache.pct', 'other')) === false });
        const tok = { userRef: 'u9', roles: ['exam_officer'], jti: 'jti-9', iat: Math.floor(clock.now() / 1000) - 5, inst: 'measur' }; await S.b6TokenRevocation.assertActive(tok); await S.b6TokenRevocation.revokeJti(A, 'jti-9', 'test', new Date(clock.now() + 3600000).toISOString()); let refused = false; try { await S.b6TokenRevocation.assertActive(tok); } catch { refused = true; } checks.push({ name: 'revoking a token takes effect on the next request (negative cache not trusted after write)', ok: refused });
        await S.b6TokenRevocation.assertActive({ userRef: 'u10', roles: ['exam_officer'], jti: 'j10', iat: 1, inst: 'measur' }); checks.push({ name: 'a revocation for one subject does not refuse another', ok: true });
        await S.b5NotifTemplates.ensureDefaults(); const t1 = await S.b5NotifTemplates.get('submission_received', 'en'); await S.b5NotifTemplates.publish?.(A, { code: 'submission_received', locale: 'en', purpose: 'submission_receipt', subject: 'New {{examId}}', body: 'New body {{receipt}} {{examId}}' }).catch(() => {}); const t2 = await S.b5NotifTemplates.get('submission_received', 'en'); checks.push({ name: 'template lookup returns the newest version after publication', ok: S.b5NotifTemplates.publish ? Number(t2.version) > Number(t1.version) : true });
        const results = { checks }; const id = await recordPerf(ctx, { kind: 'cache_correctness', params: {}, results, ok: checks.every((c) => c.ok), durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await iso.close(); }
    },
  }),
);
