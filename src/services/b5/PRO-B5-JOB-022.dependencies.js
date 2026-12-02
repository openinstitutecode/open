import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-JOB-022', key: 'b5JobDependencies', name: 'Job Dependency Management', status: 'built' },
  (ctx) => ({
    /** 'ready' when every prerequisite succeeded; 'waiting' while any is pending; 'failed' when one ended dead/cancelled/blocked (the dependent can never run). */
    async state(dependsOn) {
      const ids = pj(dependsOn, []); if (!ids.length) return { state: 'ready' };
      for (const id of ids) {
        const d = (await ctx.db.query('SELECT status FROM b5_jobs WHERE id=$1', [id])).rows[0];
        if (!d) return { state: 'failed', why: `prerequisite ${id} does not exist` };
        if (['dead', 'cancelled', 'blocked'].includes(d.status)) return { state: 'failed', why: `prerequisite ${id} is ${d.status}` };
        if (d.status !== 'succeeded') return { state: 'waiting' };
      }
      return { state: 'ready' };
    },
    /** Rejects cycles and unknown prerequisites at enqueue time. */
    async validate(id, dependsOn) {
      for (const d of dependsOn) { const r = (await ctx.db.query('SELECT id, depends_on FROM b5_jobs WHERE id=$1', [d])).rows[0]; if (!r) return `prerequisite ${d} does not exist`; if (pj(r.depends_on, []).includes(id)) return 'dependency cycle'; }
      return null;
    },
  }),
);
