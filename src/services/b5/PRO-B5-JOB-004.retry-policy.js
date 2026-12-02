import { defineService } from '../../kernel/define.js';
import { sha256 } from '../../kernel/util.js';
import { handlerFor } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-004', key: 'b5JobRetry', name: 'Bounded Exponential Retries', status: 'built' },
  (ctx) => ({
    policyFor(type) { const h = handlerFor(ctx, type); return { maxAttempts: h?.maxAttempts ?? 5, baseMs: h?.retryBaseMs ?? 5000, factor: 2, capMs: h?.retryCapMs ?? 300000 }; },
    /** base * factor^(attempt-1), capped, with a deterministic ±20% jitter (from job id) so a burst of failures does not retry in lock-step yet tests stay reproducible. */
    backoffMs(jobId, attempt, policy) {
      const raw = Math.min(policy.capMs, policy.baseMs * policy.factor ** Math.max(0, attempt - 1));
      const j = (parseInt(sha256(`${jobId}:${attempt}`).slice(0, 6), 16) / 0xffffff) * 0.4 - 0.2;
      return Math.round(Math.min(policy.capMs, raw * (1 + j)));
    },
    shouldRetry(attempt, policy) { return attempt < policy.maxAttempts; },
  }),
);
