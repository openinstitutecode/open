import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { need, one, rows, nowIso, projectRoot } from './_util.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-DEP-009', key: 'b7Rollback', name: 'Rollback Procedures', status: 'blackbox', limitations: 'The plan (which releases and migrations to undo, in what order, which steps are unsafe) and the compatibility check are tested against recorded releases and real migration files. A real rollback (stopping traffic, running the down scripts on PostgreSQL, redeploying the previous artefact) was NOT performed.' },
  (ctx) => ({
    /** Plan for returning to a recorded earlier release: the releases to undo (newest first), the migrations that arrived after it (undone in reverse), whether each has a rollback script and whether the previous release can run against the schema if the migration is NOT undone (rolling-deploy safe), and the ordered operator steps. */
    async plan(principal, toVersion, { dir = path.join(projectRoot(), 'migrations') } = {}) {
      need(ctx, principal, 'release.manage'); const target = await one(ctx, "SELECT * FROM b7_releases WHERE version=$1 AND status='deployed' ORDER BY deployed_at DESC LIMIT 1", [toVersion]); if (!target) throw notFound('That version is not a recorded deployed release'); const cur = await ctx.svc.b7Releases.current(); if (!cur) throw badRequest('no current release is recorded'); if (cur.version === toVersion) throw conflict('already on that version', 'same_version');
      const later = await rows(ctx, "SELECT version,deployed_at FROM b7_releases WHERE status='deployed' AND deployed_at > $1 ORDER BY deployed_at DESC", [target.deployed_at]); const have = new Set(pj(target.migrations, [])); const now = await ctx.svc.b7Releases.appliedMigrations(); const toUndo = now.filter((m) => !have.has(m)).reverse(); const migrations = [];
      for (const m of toUndo) { const base = m.replace(/\.sql$/, ''); const down = path.join(dir, `${base}.down.sql`); const up = path.join(dir, `${base}.sql`); const comp = fs.existsSync(up) ? ctx.svc.b7MigrationCompatibility.analyse(fs.readFileSync(up, 'utf8')) : null; migrations.push({ name: m, rollbackScript: fs.existsSync(down), previousReleaseCompatible: comp ? comp.rollingDeploySafe : null, breaking: comp?.breaking ?? null }); }
      const blockers = migrations.filter((m) => !m.rollbackScript).map((m) => `${m.name} has no rollback script`); const dataLoss = migrations.length > 0; const steps = ['Announce maintenance and stop new candidate sessions from starting.', 'Take a database backup and an evidence backup; verify both (scripts/backup.sh, verifyBackup).', ...(dataLoss ? migrations.map((m) => `Run ${m.name.replace(/\.sql$/, '')}.down.sql${m.previousReleaseCompatible ? ' (optional: the previous release also runs on the newer schema)' : ' (required: the previous release cannot run on this schema)'}.`) : ['No schema change to undo.']), `Deploy the artefact for ${toVersion}.`, 'Start the API and the job worker; confirm /v1/health and /v1/ready.', 'Run the smoke checks in docs/OPERATIONS.md and the authorization baseline comparison.', 'Record the rollback in the release log.'];
      return { from: cur.version, to: toVersion, releasesToUndo: later.map((r) => r.version), migrations, blockers, dataLossWarning: dataLoss ? 'Undoing a migration drops its tables: data written to them since the upgrade is lost.' : null, feasible: blockers.length === 0, steps };
    },
    async markRolledBack(principal, version) { need(ctx, principal, 'release.manage'); const r = await ctx.db.query("UPDATE b7_releases SET status='rolled_back' WHERE version=$1 AND status='deployed'", [version]); if (!r.rowCount) throw notFound('no deployed release with that version'); await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'release.rolled_back', targetType: 'release', targetId: version, details: { at: nowIso(ctx) } }); return { rolledBack: version }; },
  }),
);
