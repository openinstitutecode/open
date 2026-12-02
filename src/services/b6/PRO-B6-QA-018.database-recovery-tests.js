import { defineService } from '../../kernel/define.js';
import { need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-018', key: 'b6QaDatabaseRecovery', name: 'Database Recovery Tests', status: 'blackbox',
    limitations: 'The outage-handling behaviour and the post-recovery checklist are exercised on SQLite. A real PostgreSQL failover/restore (pg_dump, point-in-time recovery, connection pool replacement) was NOT performed; that needs a PostgreSQL deployment and is run by people and recorded in the drill history.' },
  (ctx) => ({
    /** Runs the outage drill, then the post-recovery reconciliation against this deployment's data (read-only checks; no repair) and reports both. */
    async run(principal) {
      need(ctx, principal, 'qa.verify'); const outage = await ctx.svc.b6DbOutageRecovery.drill(); const rec = await ctx.svc.b6PostRecovery.run({ ...principal, roles: [...new Set([...(principal.roles || []), 'admin'])] }, { repair: false }).catch((e) => ({ ok: false, error: e.message }));
      const failures = [...outage.steps.filter((s) => !s.ok).map((s) => ({ kind: 'outage_drill', detail: s.name })), ...(rec.ok ? [] : (rec.needsAttention || [rec.error]).map((d) => ({ kind: 'post_recovery', detail: String(d) })))]; await recordRun(ctx, 'qa.database_recovery', failures, principal.userRef); return { ok: outage.ok && rec.ok === true, outage, postRecovery: rec };
    },
  }),
);
