import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { need, rows, projectRoot } from './_util.js';

export default defineService(
  { code: 'PRO-B7-DB-001', key: 'b7MigrationInventory', name: 'Versioned Migration Verification', status: 'built' },
  (ctx) => ({
    /** Files on disk against what the database says was applied: contiguous numbering, a rollback for each, no unapplied gap in the middle, nothing applied that has no file, and a checksum per file so an edited, already-applied migration is visible. */
    async verify(principal, { dir = path.join(projectRoot(), 'migrations') } = {}) {
      need(ctx, principal, 'ops.manage'); const problems = []; const files = fs.readdirSync(dir).filter((f) => /^\d{3}_.+\.sql$/.test(f) && !f.endsWith('.down.sql')).sort(); const downs = new Set(fs.readdirSync(dir).filter((f) => f.endsWith('.down.sql')));
      files.forEach((f, i) => { const n = Number(f.slice(0, 3)); if (n !== i + 1) problems.push({ code: 'numbering_gap', file: f, expected: String(i + 1).padStart(3, '0') }); if (!downs.has(f.replace(/\.sql$/, '.down.sql'))) problems.push({ code: 'no_rollback', file: f }); });
      const applied = new Map((await rows(ctx, 'SELECT name,applied_at FROM schema_migrations')).map((r) => [r.name, r.applied_at])); const names = files.map((f) => f.replace(/\.sql$/, ''));
      for (const a of applied.keys()) if (!names.includes(a) && !files.includes(a)) problems.push({ code: 'applied_without_file', name: a });
      let gap = false; for (const n of names) { const has = applied.has(n) || applied.has(`${n}.sql`); if (!has) gap = true; else if (gap) problems.push({ code: 'applied_after_unapplied', name: n }); }
      const checksums = Object.fromEntries(files.map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex').slice(0, 16)]));
      return { ok: problems.length === 0, files: files.length, applied: applied.size, pending: names.filter((n) => !applied.has(n) && !applied.has(`${n}.sql`)), problems, checksums };
    },
  }),
);
