import { defineService } from '../../kernel/define.js';
import fs from 'node:fs';
import path from 'node:path';

export default defineService(
  { code: 'PRO-INTG-011', key: 'postgresStatus', name: 'PostgreSQL Integration', status: 'blackbox',
    limitations: 'SQL and migrations (up and down) were run against a real PostgreSQL 16 server through psql in batch 3 and the suite passed that way. The production driver path (the "pg" package with pooling) could not be installed in the build environment, so it has NOT been run.', },
  (ctx) => ({
    async status() {
      const t0 = Date.now();
      await ctx.db.query('SELECT 1 AS ok');
      const latencyMs = Date.now() - t0;
      let applied = [];
      try { applied = (await ctx.db.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map((r) => r.name); } catch { /* table is created by the runner */ }
      const dir = path.resolve('migrations');
      const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f) && !f.endsWith('.down.sql')).sort() : [];
      return { dialect: ctx.config.databaseUrl ? 'postgresql' : 'embedded', latencyMs, applied, pending: files.filter((f) => !applied.includes(f)), upToDate: files.every((f) => applied.includes(f)) };
    },
  }),
);
