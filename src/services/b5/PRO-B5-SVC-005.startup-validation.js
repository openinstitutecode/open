import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B5-SVC-005', key: 'b5StartupGate', name: 'Startup Configuration Validation', status: 'built' },
  (ctx) => ({
    /** Called before the server listens. Throws one error listing every problem (values are never printed). */
    async assertStartable() {
      const v = ctx.svc.b5ConfigValidation.validate(ctx.config);
      const problems = [...v.errors];
      try { await ctx.svc.b5DependencyTimeout.run('database', () => ctx.db.query('SELECT 1'), { timeoutMs: 5000 }); } catch { problems.push('database is not reachable'); }
      if (problems.length) throw new Error('Refusing to start:\n - ' + problems.join('\n - '));
      return { ok: true, warnings: v.warnings };
    },
  }),
);
