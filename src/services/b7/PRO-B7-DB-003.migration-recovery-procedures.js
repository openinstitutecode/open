import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { need, rows, projectRoot } from './_util.js';

export const tablesCreated = (sql) => [...String(sql).matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi)].map((m) => m[1].toLowerCase());

export default defineService(
  { code: 'PRO-B7-DB-003', key: 'b7MigrationRecovery', name: 'Migration Recovery Procedures', status: 'blackbox', limitations: 'Diagnosis (which of a migration\'s tables exist) and the recovery plan are tested on SQLite. A failed PostgreSQL migration (which rolls back DDL transactionally) and the rollback script run against PostgreSQL were NOT exercised; the plan states which steps differ.' },
  (ctx) => ({
    async existingTables() { const r = ctx.db.kind === 'postgres' ? await rows(ctx, "SELECT table_name AS name FROM information_schema.tables WHERE table_schema='public'") : await rows(ctx, "SELECT name FROM sqlite_master WHERE type='table'"); return new Set(r.map((x) => String(x.name).toLowerCase())); },
    /** After a migration failed: how much of it is in the database, and what to do. */
    async diagnose(principal, name, { dir = path.join(projectRoot(), 'migrations') } = {}) {
      need(ctx, principal, 'recovery.manage'); const base = String(name).replace(/\.sql$/, '').replace(/[^\w.-]/g, ''); const file = path.join(dir, `${base}.sql`); if (!fs.existsSync(file)) throw notFound('No such migration file'); const want = tablesCreated(fs.readFileSync(file, 'utf8')); const have = await this.existingTables();
      const present = want.filter((t) => have.has(t)), missing = want.filter((t) => !have.has(t)); const recorded = (await rows(ctx, 'SELECT name FROM schema_migrations')).some((r) => r.name === base || r.name === `${base}.sql`);
      const state = recorded ? 'recorded_applied' : present.length === 0 ? 'not_applied' : missing.length === 0 ? 'applied_not_recorded' : 'partially_applied'; const pg = ctx.db.kind === 'postgres';
      const steps = { not_applied: ['Nothing to undo. Fix the cause and run the migration again.'], recorded_applied: ['Migration is complete. If you are rolling back deliberately, take a backup first, then run the .down.sql file.'], applied_not_recorded: ['All tables exist but the migration is not recorded. Verify the schema, then insert the name into schema_migrations by hand rather than re-running.'],
        partially_applied: pg ? ['PostgreSQL normally rolls back a failed migration entirely; a partial state means the script ran outside a transaction or was edited.', `Run ${base}.down.sql (it uses DROP ... IF EXISTS so missing tables are fine), then run the migration again.`] : [`Run ${base}.down.sql (it uses DROP ... IF EXISTS so missing tables are fine).`, 'Run the migration again.'] }[state];
      return { name: base, state, tables: { expected: want.length, present, missing }, steps, rollbackFile: `${base}.down.sql`, rollbackExists: fs.existsSync(path.join(dir, `${base}.down.sql`)), takeBackupFirst: state !== 'not_applied' };
    },
  }),
);
