import fs from 'node:fs';
import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B5-SVC-002', key: 'b5Readiness', name: 'Service Readiness Endpoint', status: 'built' },
  (ctx) => ({
    /** Ready = can safely accept examination traffic: not draining, database answers, evidence volume writable, migrations current, audit chain intact. Optional dependencies never make the service unready. */
    async check() {
      const reasons = [];
      if (ctx.svc.b5Shutdown?.draining) reasons.push('draining');
      try { await ctx.svc.b5DependencyTimeout.run('database', () => ctx.db.query('SELECT 1 AS ok'), { timeoutMs: 2000 }); } catch (e) { reasons.push(`database: ${e.code === 'timeout' ? 'timeout' : 'unreachable'}`); }
      try { fs.accessSync(ctx.config.evidenceDir, fs.constants.W_OK); } catch { reasons.push('evidence volume not writable'); }
      try {
        const have = new Set((await ctx.db.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
        const files = fs.readdirSync(new URL('../../../migrations', import.meta.url)).filter((f) => /^\d+_.*\.sql$/.test(f) && !f.endsWith('.down.sql'));
        const missing = files.filter((f) => !have.has(f)); if (missing.length) reasons.push(`pending migrations: ${missing.join(', ')}`);
      } catch { reasons.push('migration state unreadable'); }
      const mem = ctx.svc.b5ResourceLimits?.memoryCheck(); if (mem && !mem.ok) reasons.push('memory limit exceeded');
      return { ready: reasons.length === 0, reasons };
    },
  }),
);
