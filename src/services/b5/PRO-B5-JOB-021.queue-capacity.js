import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';
import { handlerFor } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-021', key: 'b5JobCapacity', name: 'Queue Capacity Controls', status: 'built' },
  (ctx) => ({
    async stats() {
      const rows = (await ctx.db.query("SELECT type, COUNT(*) AS n FROM b5_jobs WHERE status IN ('queued','blocked') GROUP BY type")).rows;
      const byType = Object.fromEntries(rows.map((r) => [r.type, Number(r.n)])); const total = Object.values(byType).reduce((a, b) => a + b, 0);
      return { total, byType, maxQueued: ctx.config.b5.queueMaxQueued, utilisation: Math.round((total / ctx.config.b5.queueMaxQueued) * 100) };
    },
    /** Backpressure: producers get 503 + Retry-After instead of the queue growing without bound. Session-critical work is admitted up to 120% of the limit so it is never starved by deferrable work. */
    async assertRoom(type) {
      const s = await this.stats(); const h = handlerFor(ctx, type); const limit = Math.floor(ctx.config.b5.queueMaxQueued * (h?.sessionCritical ? 1.2 : 1)); const perType = h?.maxQueued;
      if (s.total >= limit) throw new AppError(503, 'queue_full', 'The job queue is full; retry later', { retryAfterSec: 30 });
      if (perType && (s.byType[type] || 0) >= perType) throw new AppError(503, 'queue_full', `Too many queued ${type} jobs`, { retryAfterSec: 30 });
      return s;
    },
  }),
);
