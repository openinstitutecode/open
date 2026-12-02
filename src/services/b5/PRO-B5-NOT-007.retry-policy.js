import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-NOT-007', key: 'b5NotifRetry', name: 'Notification Retry Policies', status: 'built' },
  (ctx) => ({
    policy: { maxAttempts: 6, baseMs: 30000, factor: 3, capMs: 3600000 },
    nextAttemptAt(attempts) { return attempts >= this.policy.maxAttempts ? null : iso(ctx.clock.now() + Math.min(this.policy.capMs, this.policy.baseMs * this.policy.factor ** (attempts - 1))); },
    /** Run by the notification.retry job: frees messages stuck in 'sending' (worker died mid-send), then dispatches everything due. A stuck message may be sent twice in that rare crash; the receipt record makes it visible. */
    async sweep() {
      const cut = iso(ctx.clock.now() - 5 * 60000);
      const stuck = await ctx.db.query("UPDATE b5_notifications SET status='queued', updated_at=$1 WHERE status='sending' AND updated_at < $2", [iso(ctx.clock.now()), cut]);
      const d = await ctx.svc.b5NotifOutbox.dispatchDue({ limit: 100 }); return { recoveredStuck: stuck.rowCount, ...d };
    },
  }),
);
