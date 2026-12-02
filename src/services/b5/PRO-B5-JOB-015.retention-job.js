import { defineService } from '../../kernel/define.js';
import { registerHandler } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-015', key: 'b5JobRetention', name: 'Scheduled Retention Jobs', status: 'built' },
  (ctx) => {
    /** Irreversible (it deletes evidence past retention and not under legal hold): a manual replay needs a second approver (JOB-012). Legal holds are honoured by the underlying sweep. */
    registerHandler(ctx, { type: 'retention.sweep', irreversible: true, priority: 8, timeoutMs: 10 * 60000, expectedMs: 120000, maxAttempts: 3, concurrency: 1,
      fn: async (_payload, api) => { await api.progress(10, 'sweeping'); const r = await ctx.svc.retentionEnforcement.sweep(); return { deleted: r.deleted?.length ?? r.deleted ?? 0, flagged: r.stale?.length ?? 0 }; } });
    return { type: 'retention.sweep' };
  },
);
