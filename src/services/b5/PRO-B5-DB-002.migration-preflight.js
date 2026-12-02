import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { defineService } from '../../kernel/define.js';

const DIR = new URL('../../../migrations/', import.meta.url);

export default defineService(
  { code: 'PRO-B5-DB-002', key: 'b5MigrationPreflight', name: 'Migration Preflight Checks', status: 'built' },
  (ctx) => ({
    /** Before applying: numbering is contiguous, every migration has a rollback script, destructive statements are explicitly acknowledged, and what is already applied still exists on disk. */
    async preflight({ dir } = {}) {
      const problems = []; const warnings = []; const D = dir ? pathToFileURL(dir.replace(/\/?$/, '/')) : DIR;
      const files = fs.readdirSync(D).filter((f) => /^\d+_.*\.sql$/.test(f) && !f.endsWith('.down.sql')).sort();
      files.forEach((f, i) => { const n = parseInt(f, 10); if (n !== i + 1) problems.push(`${f}: migration numbers must be contiguous (expected ${String(i + 1).padStart(3, '0')})`); });
      for (const f of files) {
        const sql = fs.readFileSync(new URL(f, D), 'utf8');
        if (!fs.existsSync(new URL(f.replace(/\.sql$/, '.down.sql'), D))) problems.push(`${f}: no .down.sql rollback script`);
        if (/\b(DROP\s+TABLE|DROP\s+COLUMN|TRUNCATE|DELETE\s+FROM)\b/i.test(sql) && !/--\s*destructive-ok/i.test(sql)) problems.push(`${f}: destructive statement without a "-- destructive-ok" acknowledgement`);
        if (/\bALTER\s+TABLE\b[^;]*\bADD\s+COLUMN\b[^;]*\bNOT\s+NULL\b(?![^;]*\bDEFAULT\b)/i.test(sql)) warnings.push(`${f}: ADD COLUMN NOT NULL without DEFAULT fails on a populated table and blocks old application versions (see DB-022)`);
      }
      const applied = (await ctx.db.query('SELECT name FROM schema_migrations ORDER BY name')).rows.map((r) => r.name);
      for (const a of applied) if (!files.includes(a)) problems.push(`applied migration ${a} is missing from the migrations directory`);
      const pending = files.filter((f) => !applied.includes(f));
      if (pending.length && applied.length && files.indexOf(pending[0]) < applied.length) problems.push(`pending migration ${pending[0]} is older than an applied one (out-of-order)`);
      return { ok: problems.length === 0, pending, problems, warnings };
    },
  }),
);
