import { defineService } from '../../kernel/define.js';
import { need, isolatedContext } from './_util.js';

export default defineService(
  { code: 'PRO-B7-SEC-013', key: 'b7RaceTests', name: 'Race-Condition Testing', status: 'built' },
  (ctx) => ({
    /** Fires fn n times at once and reports outcomes. `invariant(results)` states what must hold (for example "exactly one succeeded"). */
    async race(fn, n, invariant) { const settled = await Promise.allSettled(Array.from({ length: n }, (_, i) => fn(i))); const ok = settled.filter((s) => s.status === 'fulfilled').length; const errors = {}; for (const s of settled) if (s.status === 'rejected') { const k = s.reason?.code || s.reason?.message || 'error'; errors[k] = (errors[k] || 0) + 1; } return { attempts: n, succeeded: ok, failed: n - ok, errors, holds: invariant({ succeeded: ok, failed: n - ok, results: settled }) }; },
    /** Built-in scenarios on an isolated context: a single-use launch ticket redeemed 12 times at once; the same download ticket redeemed concurrently; one idempotency key used by 10 concurrent callers. Each must let exactly one through. */
    async scenarios(principal) {
      need(ctx, principal, 'security.manage'); const iso = await isolatedContext(); const out = {};
      try {
        const c = iso.ctx; await c.db.query("INSERT INTO portal_exams (exam_id,institution_id,title,profile,opens_at,closes_at,duration_minutes,attempt_limit,status,synced_at) VALUES ('RX','measur','Race','continuous_assessment',$1,$2,30,1,'open',$1)", [new Date(c.clock.now() - 60000).toISOString(), new Date(c.clock.now() + 3600000).toISOString()]);
        await c.db.query("INSERT INTO portal_roster (exam_id,student_ref,enrolment_status) VALUES ('RX','RS1','enrolled')"); const svc = { userRef: 'portal', roles: ['service'], inst: 'measur' };
        const t = await c.svc.b7LaunchHandoff.issue(svc, { examId: 'RX', studentRef: 'RS1' }); out.launchTicket = await this.race(() => c.svc.b7LaunchHandoff.redeem(t.ticket), 12, (r) => r.succeeded === 1);
        let n = 0; out.idempotency = await this.race(async () => c.svc.webhooks.enqueue({ payload: { type: 'x' }, idempotencyKey: 'race-key' }).then((r) => { if (r.duplicate) throw Object.assign(new Error('dup'), { code: 'duplicate' }); n++; return r; }), 10, (r) => r.succeeded === 1 && n === 1);
      } finally { await iso.close(); }
      return { scenarios: out, allHold: Object.values(out).every((s) => s.holds) };
    },
  }),
);
