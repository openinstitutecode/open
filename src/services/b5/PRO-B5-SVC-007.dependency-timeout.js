import { defineService } from '../../kernel/define.js';
import { iso, j, uuid } from '../../kernel/util.js';
import { withTimeout } from './_util.js';

export default defineService(
  { code: 'PRO-B5-SVC-007', key: 'b5DependencyTimeout', name: 'Dependency Timeout Enforcement', status: 'built' },
  (ctx) => {
    const stats = new Map();
    const bump = (name, k) => { const s = stats.get(name) || { calls: 0, timeouts: 0, failures: 0 }; s[k]++; stats.set(name, s); };
    return {
      /** Runs `fn` with a hard time limit; a timeout is recorded (for operators) and thrown as code 'timeout'. */
      async run(name, fn, { timeoutMs = 5000 } = {}) {
        bump(name, 'calls');
        try { return await withTimeout(Promise.resolve().then(fn), ctx.svc.b5DeadlineBudget ? ctx.svc.b5DeadlineBudget.clamp(timeoutMs) : timeoutMs, name); }
        catch (e) {
          bump(name, e.code === 'timeout' ? 'timeouts' : 'failures');
          if (e.code === 'timeout') await ctx.db.query('INSERT INTO b5_dependency_events (id,dependency,kind,detail,at) VALUES ($1,$2,$3,$4,$5)', [uuid(), name, 'timeout', j({ timeoutMs }), iso(ctx.clock.now())]).catch(() => {});
          throw e;
        }
      },
      stats() { return Object.fromEntries(stats); },
    };
  },
);
