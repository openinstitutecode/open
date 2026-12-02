import { defineService } from '../../kernel/define.js';
import { createSqliteDb } from '../../kernel/db.js';

export default defineService(
  { code: 'PRO-B5-DB-012', key: 'b5SchemaDrift', name: 'Schema Drift Detection', status: 'built' },
  (ctx) => {
    const live = async () => {
      const out = new Map();
      if (ctx.config.databaseUrl) for (const r of (await ctx.db.query("SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema='public'")).rows) (out.get(r.t) || out.set(r.t, new Set()).get(r.t)).add(r.c);
      else for (const t of (await ctx.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")).rows) out.set(t.name, new Set((await ctx.db.query(`SELECT name FROM pragma_table_info('${t.name}')`)).rows.map((c) => c.name)));
      return out;
    };
    return {
      /** Expected schema = every approved migration applied to a scratch database; compared by table and column name with the live database. Extra or missing objects mean someone changed the schema outside a migration. */
      async detect() {
        const scratch = await createSqliteDb(); const exp = new Map();
        try { for (const t of (await scratch.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")).rows) exp.set(t.name, new Set((await scratch.query(`SELECT name FROM pragma_table_info('${t.name}')`)).rows.map((c) => c.name))); } finally { await scratch.close(); }
        const act = await live(); const drift = [];
        for (const [t, cols] of exp) { if (!act.has(t)) { drift.push({ kind: 'missing_table', table: t }); continue; } for (const c of cols) if (!act.get(t).has(c)) drift.push({ kind: 'missing_column', table: t, column: c }); for (const c of act.get(t)) if (!cols.has(c)) drift.push({ kind: 'unexpected_column', table: t, column: c }); }
        for (const t of act.keys()) if (!exp.has(t) && t !== 'schema_migrations') drift.push({ kind: 'unexpected_table', table: t });
        return { ok: drift.length === 0, drift };
      },
    };
  },
);
