import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B5-DB-011', key: 'b5IndexAdequacy', name: 'Index Adequacy Analysis', status: 'built' },
  (ctx) => ({
    /** Foreign-key columns with no index starting on them (slow joins and slow parent deletes), plus indexes that exactly duplicate another. */
    async analyse() {
      const findings = [];
      if (ctx.config.databaseUrl) {
        const r = (await ctx.db.query("SELECT c.conrelid::regclass::text AS tbl, a.attname AS col FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1] WHERE c.contype='f' AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid=c.conrelid AND i.indkey[0]=c.conkey[1])")).rows;
        for (const x of r) findings.push({ kind: 'unindexed_foreign_key', table: x.tbl, column: x.col });
      } else {
        const tables = (await ctx.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")).rows.map((r) => r.name);
        for (const t of tables) {
          const fks = (await ctx.db.query(`SELECT "from" AS col FROM pragma_foreign_key_list('${t}')`)).rows; const pk = (await ctx.db.query(`SELECT name FROM pragma_table_info('${t}') WHERE pk=1`)).rows.map((r) => r.name);
          const idx = (await ctx.db.query(`SELECT name FROM pragma_index_list('${t}')`)).rows; const firsts = new Set(pk); const sigs = new Map();
          for (const i of idx) { const cols = (await ctx.db.query(`SELECT name FROM pragma_index_info('${i.name}') ORDER BY seqno`)).rows.map((c) => c.name); if (cols.length) firsts.add(cols[0]); const sig = cols.join(','); if (sigs.has(sig)) findings.push({ kind: 'duplicate_index', table: t, indexes: [sigs.get(sig), i.name] }); else sigs.set(sig, i.name); }
          for (const f of fks) if (!firsts.has(f.col)) findings.push({ kind: 'unindexed_foreign_key', table: t, column: f.col });
        }
      }
      return { ok: findings.length === 0, findings };
    },
  }),
);
