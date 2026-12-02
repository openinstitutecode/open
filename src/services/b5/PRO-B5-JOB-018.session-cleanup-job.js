import { defineService } from '../../kernel/define.js';
import { iso, ms } from '../../kernel/util.js';
import { registerHandler } from './_util.js';

const OPEN = ['active', 'disconnected', 'paused', 'locked'];

export default defineService(
  { code: 'PRO-B5-JOB-018', key: 'b5JobSessionCleanup', name: 'Expired-Session Cleanup', status: 'built' },
  (ctx) => {
    registerHandler(ctx, { type: 'session.cleanup', priority: 1, sessionCritical: true, timeoutMs: 60000, expectedMs: 20000, maxAttempts: 5, concurrency: 1,
      fn: async (payload = {}, api) => {
        const graceMs = Number(payload.graceMs ?? 30000);
        const rows = (await ctx.db.query(`SELECT id FROM proctoring_sessions WHERE state IN (${OPEN.map((_, i) => `$${i + 2}`).join(',')}) AND deadline_at IS NOT NULL AND deadline_at < $1 LIMIT 200`, [iso(ctx.clock.now() - graceMs), ...OPEN])).rows;
        const outcome = { finalised: 0, skippedAlreadyFinal: 0, failed: 0 };
        for (const r of rows) {
          // Re-read at action time: a candidate who submitted a moment ago has a valid final state that must never be overwritten.
          const s = (await ctx.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [r.id])).rows[0];
          if (!s || !OPEN.includes(s.state)) { outcome.skippedAlreadyFinal++; continue; }
          try { await ctx.svc.submission.finalize(r.id, 'deadline'); outcome.finalised++; } catch { outcome.failed++; }
          await api.progress(Math.round(((outcome.finalised + outcome.failed + outcome.skippedAlreadyFinal) / rows.length) * 100));
        }
        return outcome;
      } });
    return { type: 'session.cleanup', _ms: ms };
  },
);
