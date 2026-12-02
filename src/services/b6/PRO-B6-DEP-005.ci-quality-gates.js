import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso, j, pj, uuid } from '../../kernel/util.js';
import { need, projectRoot } from './_util.js';

export const REQUIRED = ['syntax', 'tests', 'secret_scan', 'xss_scan', 'lockfile', 'container', 'dependency_scan', 'migrations'];
const sh = (cmd, args, cwd) => new Promise((resolve) => { const p = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); p.on('close', (code) => resolve({ code, out: out.slice(-1500) })); p.on('error', (e) => resolve({ code: -1, out: e.message })); });

export default defineService(
  { code: 'PRO-B6-DEP-005', key: 'b6CiGates', name: 'CI Quality Gates', status: 'built' },
  (ctx) => ({
    required() { return REQUIRED; },
    /** Every .js file must parse (node --check), run with bounded parallelism. */
    async syntax(root = projectRoot()) {
      const files = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === 'node_modules' || e.name === '.git') continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(m?js)$/.test(e.name)) files.push(p); } }; for (const d of ['src', 'scripts', 'public', 'tests']) if (fs.existsSync(path.join(root, d))) walk(path.join(root, d));
      const bad = []; const queue = [...files]; const worker = async () => { for (let f = queue.pop(); f; f = queue.pop()) { const r = await sh('node', ['--check', f], root); if (r.code !== 0) bad.push({ file: path.relative(root, f), error: r.out.split('\n').find((l) => /Error/.test(l)) || r.out.slice(0, 120) }); } }; await Promise.all(Array.from({ length: 8 }, worker)); return { ok: bad.length === 0, checked: files.length, bad };
    },
    /** Runs the gates that can run here; "tests" runs the suite only when asked (it takes minutes). Results of gates run elsewhere (a CI server) are reported with `report`. */
    async run(principal, { ref = 'local', root = projectRoot(), runTests = false } = {}) {
      need(ctx, principal, 'release.manage'); const S = ctx.svc; const gates = {};
      gates.syntax = await this.syntax(root); gates.secret_scan = await S.b6SecretScan.scan({ root }); gates.xss_scan = await S.b6XssScan.scan({ root }); gates.lockfile = await S.b6Lockfile.verify({ root }); gates.container = await S.b6ContainerHardening.check({ root });
      const dep = await S.b6DependencyScan.scan(principal, { root }); gates.dependency_scan = { ok: dep.highOrCritical === 0 && dep.advisoriesKnown > 0, ...dep }; const pre = await S.b5MigrationPreflight.preflight({ dir: path.join(root, 'migrations') }); gates.migrations = { ok: pre.ok, problems: pre.problems };
      if (runTests) { const r = await sh('npm', ['test'], root); gates.tests = { ok: r.code === 0, tail: r.out.slice(-400) }; } else gates.tests = { ok: false, skipped: true, note: 'not run; report the CI result with report()' };
      return this._store(principal, ref, gates);
    },
    async report(principal, ref, results) { need(ctx, principal, 'release.manage'); if (!results || typeof results !== 'object') throw badRequest('results object required'); const gates = {}; for (const [k, v] of Object.entries(results)) gates[k] = { ok: v === true || v?.ok === true, reported: true }; return this._store(principal, ref, gates, true); },
    async _store(principal, ref, gates, merge = false) {
      if (merge) { const prev = (await ctx.db.query('SELECT gates FROM b6_ci_runs WHERE ref=$1 ORDER BY at DESC LIMIT 1', [ref])).rows[0]; if (prev) gates = { ...pj(prev.gates, {}), ...gates }; }
      const missing = REQUIRED.filter((g) => !gates[g]); const failed = REQUIRED.filter((g) => gates[g] && !gates[g].ok); const passed = !missing.length && !failed.length; await ctx.db.query('INSERT INTO b6_ci_runs (id,ref,gates,passed,reported_by,at) VALUES ($1,$2,$3,$4,$5,$6)', [uuid(), ref, j(gates), passed ? 1 : 0, principal.userRef, iso(ctx.clock.now())]); return { ref, passed, failed, missing, gates: Object.fromEntries(Object.entries(gates).map(([k, v]) => [k, { ok: !!v.ok, skipped: !!v.skipped }])) };
    },
    /** A release may be promoted only when the latest run for its ref passed every required gate. */
    async canRelease(ref) { const r = (await ctx.db.query('SELECT passed, at FROM b6_ci_runs WHERE ref=$1 ORDER BY at DESC LIMIT 1', [ref])).rows[0]; return { allowed: !!r && !!Number(r.passed), lastRunAt: r?.at || null }; },
  }),
);
