import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { iso, j, uuid } from '../../kernel/util.js';
import { need, projectRoot } from './_util.js';

export default defineService(
  { code: 'PRO-B6-DEP-007', key: 'b6MigrationRelease', name: 'Database Migration Orchestration', status: 'blackbox',
    limitations: 'Plan, preflight gating, ordering, recording and rollback are tested on SQLite. The PostgreSQL advisory lock that stops two operators migrating at once was NOT run against a PostgreSQL server.' },
  (ctx) => ({
    dir(d) { return d || path.join(projectRoot(), 'migrations'); },
    async plan({ dir } = {}) { const pre = await ctx.svc.b5MigrationPreflight.preflight({ dir: this.dir(dir) }); return { ready: pre.ok, pending: pre.pending, problems: pre.problems, warnings: pre.warnings }; },
    async _lock() { if (ctx.db.kind !== 'postgres') return () => {}; const r = await ctx.db.query('SELECT pg_try_advisory_lock(727001) AS ok'); if (!r.rows[0].ok) throw conflict('another migration is running', 'migration_locked'); return () => ctx.db.query('SELECT pg_advisory_unlock(727001)').catch(() => {}); },
    /** Preflight first (a failing preflight blocks the run), a lock so two operators cannot migrate together, one transaction per file, and a recorded result either way. */
    async apply(principal, { dir } = {}) {
      need(ctx, principal, 'release.manage'); const d = this.dir(dir); const pl = await this.plan({ dir: d }); const t0 = Date.now(); const rec = (ok, detail) => ctx.db.query("INSERT INTO b6_migration_runs (id,name,action,ok,elapsed_ms,detail,actor,at) VALUES ($1,$2,'apply',$3,$4,$5,$6,$7)", [uuid(), pl.pending.join(',') || '(none)', ok ? 1 : 0, Date.now() - t0, j(detail), principal.userRef, iso(ctx.clock.now())]);
      if (!pl.ready) { await rec(false, { blockedBy: pl.problems }); throw badRequest('migration preflight failed', { problems: pl.problems }, 'preflight_failed'); } if (!pl.pending.length) return { applied: [] };
      const unlock = await this._lock(); try { const { runMigrations } = await import('../../kernel/db.js'); const applied = await runMigrations(ctx.db, d); await rec(true, { applied }); return { applied }; } catch (e) { await rec(false, { error: String(e.message).slice(0, 300) }); throw e; } finally { await unlock(); }
    },
    /** Rolls back ONE migration (the newest applied) with its .down.sql and removes its record. Never automatic. */
    async rollback(principal, { dir, confirm } = {}) {
      need(ctx, principal, 'release.manage'); const d = this.dir(dir); const last = (await ctx.db.query('SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1')).rows[0]; if (!last) throw conflict('nothing to roll back'); if (confirm !== last.name) throw badRequest(`confirm must equal the migration name (${last.name})`);
      const down = path.join(d, last.name.replace(/\.sql$/, '.down.sql')); if (!fs.existsSync(down)) throw conflict('no .down.sql for this migration', 'no_rollback_script'); const t0 = Date.now(); const unlock = await this._lock();
      try { await ctx.db.tx(async () => { await ctx.db.query(fs.readFileSync(down, 'utf8')); await ctx.db.query('DELETE FROM schema_migrations WHERE name=$1', [last.name]); }); await ctx.db.query("INSERT INTO b6_migration_runs (id,name,action,ok,elapsed_ms,detail,actor,at) VALUES ($1,$2,'rollback',1,$3,'{}',$4,$5)", [uuid(), last.name, Date.now() - t0, principal.userRef, iso(ctx.clock.now())]); return { rolledBack: last.name }; } finally { await unlock(); }
    },
    async history() { return (await ctx.db.query('SELECT name, action, ok, elapsed_ms, actor, at FROM b6_migration_runs ORDER BY at DESC LIMIT 50')).rows; },
  }),
);
