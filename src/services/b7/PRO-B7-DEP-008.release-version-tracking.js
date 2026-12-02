import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { need, one, rows, nowIso, projectRoot } from './_util.js';
import { j } from '../../kernel/util.js';

const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

export default defineService(
  { code: 'PRO-B7-DEP-008', key: 'b7Releases', name: 'Release Version Tracking', status: 'built' },
  (ctx) => ({
    /** What is running: the package version, build identifiers from the environment, node version and the migrations the database has applied. */
    running() { let version = '0.0.0'; try { version = JSON.parse(fs.readFileSync(path.join(projectRoot(), 'package.json'), 'utf8')).version; } catch { /* no package.json */ } return { version, gitSha: process.env.PROCTOR_BUILD_SHA || null, builtAt: process.env.PROCTOR_BUILD_TIME || null, node: process.version }; },
    async appliedMigrations() { return (await rows(ctx, 'SELECT name FROM schema_migrations ORDER BY name')).map((r) => r.name); },
    /** Records a deployment with the migrations in place at that moment, so a later rollback plan knows exactly which migrations came with which release. */
    async record(principal, { version, gitSha = null, notes = '' }) {
      need(ctx, principal, 'release.manage'); if (!SEMVER.test(String(version))) throw badRequest('version must look like 1.2.3 or 1.2.3-rc.1'); if (gitSha && !/^[0-9a-f]{7,40}$/.test(gitSha)) throw badRequest('gitSha must be 7-40 hex characters'); if (await one(ctx, "SELECT 1 AS x FROM b7_releases WHERE version=$1 AND status='deployed'", [version])) throw conflict('this version is already recorded as deployed', 'version_exists');
      const prev = await one(ctx, "SELECT version FROM b7_releases WHERE status='deployed' ORDER BY deployed_at DESC, id DESC LIMIT 1"); const id = `rel:${version}:${ctx.clock.now()}`; await ctx.db.query("INSERT INTO b7_releases (id,version,git_sha,deployed_by,deployed_at,previous_version,notes,migrations,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'deployed')", [id, version, gitSha, principal.userRef, nowIso(ctx), prev?.version || null, String(notes).slice(0, 1000), j(await this.appliedMigrations())]); return { id, version, previous: prev?.version || null };
    },
    async current() { return one(ctx, "SELECT id,version,git_sha,deployed_by,deployed_at,previous_version FROM b7_releases WHERE status='deployed' ORDER BY deployed_at DESC, id DESC LIMIT 1"); },
    async history(limit = 20) { return rows(ctx, 'SELECT id,version,git_sha,deployed_by,deployed_at,previous_version,status,notes FROM b7_releases ORDER BY deployed_at DESC, id DESC LIMIT $1', [Math.min(100, limit)]); },
    /** Migrations added between two recorded versions. */
    async diff(from, to) { const [a, b] = await Promise.all([from, to].map((v) => one(ctx, "SELECT migrations FROM b7_releases WHERE version=$1 ORDER BY deployed_at DESC LIMIT 1", [v]))); if (!a || !b) throw badRequest('both versions must be recorded releases'); const A = new Set(JSON.parse(a.migrations)); return { added: JSON.parse(b.migrations).filter((m) => !A.has(m)) }; },
    /** Does the recorded current release match what is actually running? A mismatch means someone deployed without recording it. */
    async drift() { const cur = await this.current(); const run = this.running(); return { recorded: cur?.version || null, running: run.version, drift: !cur || cur.version !== run.version }; },
  }),
);
