import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-EVT-008', key: 'b5EventRetry', name: 'Event Retry Policies', status: 'built' },
  (ctx) => ({
    policy: { maxAttempts: 5, baseMs: 2000, factor: 2, capMs: 300000 },
    /** Recoverable failures are retried with bounded exponential backoff; returns the next attempt time or null when the budget is spent (or the failure is permanent). */
    nextAttemptAt(attempts, err) { if (err?.permanent) return null; if (attempts >= this.policy.maxAttempts) return null; return iso(ctx.clock.now() + Math.min(this.policy.capMs, this.policy.baseMs * this.policy.factor ** (attempts - 1))); },
  }),
);
