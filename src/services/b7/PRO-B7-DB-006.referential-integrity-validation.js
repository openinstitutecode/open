import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { need, one, projectRoot } from './_util.js';

/** Extracts (child table, column, parent table, parent column) from every column-level REFERENCES in the migration files. */
export function foreignKeys(sql) {
  const out = []; for (const m of String(sql).matchAll(/CREATE\s+TABLE\s+([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\n?\);/gi)) { for (const c of m[2].matchAll(/^\s*([a-z_][a-z0-9_]*)\s+[A-Z ]+?[^,\n]*?REFERENCES\s+([a-z_][a-z0-9_]*)\s*\(([a-z_][a-z0-9_]*)\)/gim)) out.push({ child: m[1].toLowerCase(), column: c[1].toLowerCase(), parent: c[2].toLowerCase(), parentColumn: c[3].toLowerCase() }); }
  return out;
}

export default defineService(
  { code: 'PRO-B7-DB-006', key: 'b7ReferentialSweep', name: 'Referential Integrity Validation Sweep', status: 'blackbox', limitations: 'The sweep builds one anti-join per declared foreign key and ran on SQLite. It was NOT run on a PostgreSQL database that has real production data; the SQL is standard but the row counts and timing there are unknown.' },
  (ctx) => ({
    keys(dir = path.join(projectRoot(), 'migrations')) { const all = []; for (const f of fs.readdirSync(dir).filter((x) => /^\d{3}_.+\.sql$/.test(x) && !x.endsWith('.down.sql')).sort()) all.push(...foreignKeys(fs.readFileSync(path.join(dir, f), 'utf8'))); return all; },
    /** Counts child rows whose parent is missing, for every declared foreign key. Table and column names come from our own migration files, never from a caller. */
    async sweep(principal, opts = {}) {
      need(ctx, principal, 'ops.manage'); const keys = this.keys(opts.dir); const results = [];
      for (const k of keys) { try { const r = await one(ctx, `SELECT COUNT(*) AS n FROM ${k.child} c LEFT JOIN ${k.parent} p ON c.${k.column} = p.${k.parentColumn} WHERE c.${k.column} IS NOT NULL AND p.${k.parentColumn} IS NULL`); results.push({ ...k, orphans: Number(r.n) }); } catch (e) { results.push({ ...k, error: String(e.message).slice(0, 100) }); } }
      return { checked: results.length, withOrphans: results.filter((r) => r.orphans > 0), errors: results.filter((r) => r.error), ok: !results.some((r) => r.orphans > 0 || r.error) };
    },
  }),
);
