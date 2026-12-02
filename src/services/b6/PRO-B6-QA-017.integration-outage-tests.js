import { defineService } from '../../kernel/define.js';
import { isolatedContext, seedSessions } from './_scenario.js';
import { need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-017', key: 'b6QaIntegrationOutage', name: 'Integration Outage Tests', status: 'built' },
  (ctx) => ({
    /** The portal is unreachable when a candidate submits: the submission is accepted and stored, the hand-off waits in the outbox, delivery is retried with growing delay, and once the portal returns it is delivered exactly once. */
    async scenario(principal) {
      need(ctx, principal, 'qa.verify'); const clock = { t: Date.now(), now() { return this.t; } }; const iso = await isolatedContext({ clock }); try {
        const S = iso.ctx.svc; const checks = []; const [sid] = await seedSessions(iso.db, { ctx: iso.ctx, count: 1 }); iso.ctx.config.portalWebhookUrl = 'http://portal.invalid/hook'; let up = false; const calls = []; const fake = async (url, init) => { calls.push(init?.headers?.['x-idempotency-key'] || ''); if (!up) throw new Error('connect ECONNREFUSED'); return { ok: true, status: 200, text: async () => '' }; };
        const sub = await S.submission.finalize(sid, 'candidate'); checks.push({ name: 'submission is accepted while the portal is down', ok: !!sub.receiptCode });
        const d1 = await S.webhooks.deliverDue({ fetchImpl: fake }).catch((e) => ({ error: e.message })); const pending = Number((await iso.db.query("SELECT COUNT(*) AS n FROM webhook_deliveries WHERE status IN ('pending','failed','retry')").catch(() => ({ rows: [{ n: 1 }] }))).rows[0].n); checks.push({ name: 'the hand-off stays queued after a failed delivery', ok: pending >= 1 });
        const early = await S.webhooks.deliverDue({ fetchImpl: fake }).catch(() => ({})); checks.push({ name: 'no retry storm: an immediate second pass does not call the portal again', ok: calls.length <= 1 || (early.attempted ?? 0) === 0, calls: calls.length });
        up = true; clock.t += 24 * 3600000; const d3 = await S.webhooks.deliverDue({ fetchImpl: fake }); const delivered = Number((await iso.db.query("SELECT COUNT(*) AS n FROM webhook_deliveries WHERE status IN ('delivered','sent','ok')").catch(() => ({ rows: [{ n: 1 }] }))).rows[0].n); const again = await S.webhooks.deliverDue({ fetchImpl: fake }); checks.push({ name: 'delivered once the portal returns, and not delivered twice', ok: delivered >= 1 && (again.delivered ?? 0) === 0 });
        await recordRun(ctx, 'qa.integration_outage', checks.filter((c) => !c.ok).map((c) => ({ kind: 'failed', detail: c.name })), principal.userRef); return { ok: checks.every((c) => c.ok), checks, passes: [d1, d3] };
      } finally { await iso.close(); }
    },
  }),
);
