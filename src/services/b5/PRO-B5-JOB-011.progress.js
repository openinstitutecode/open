import { defineService } from '../../kernel/define.js';
import { iso } from '../../kernel/util.js';
import { clean } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-011', key: 'b5JobProgress', name: 'Job Progress Reporting', status: 'built' },
  (ctx) => ({
    /** Progress is monotonic (never moves backwards) and capped at 99 until the engine marks the job succeeded, so 100% always means "finished". */
    async report(jobId, pct, note) {
      const p = Math.max(0, Math.min(99, Math.round(Number(pct) || 0)));
      await ctx.db.query("UPDATE b5_jobs SET progress=CASE WHEN progress < $1 THEN $1 ELSE progress END, progress_note=$2, updated_at=$3 WHERE id=$4 AND status='running'", [p, note ? clean(note, 160) : null, iso(ctx.clock.now()), jobId]);
    },
  }),
);
