import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, rows, nowIso, projectRoot } from './_util.js';
import { j } from '../../kernel/util.js';

/** Parses the TAP output of node --test: top-level (unindented) test lines and the summary counters. */
export function parseTap(text) {
  const passed = [], failed = []; let duration = null; const sum = {};
  for (const line of String(text).split('\n')) { const m = /^(ok|not ok) \d+ - (.+?)(?: # (?:SKIP|TODO).*)?$/.exec(line); if (m) { (m[1] === 'ok' ? passed : failed).push(m[2].trim().slice(0, 200)); continue; } const s = /^# (tests|pass|fail|skipped|cancelled|todo|duration_ms) ([\d.]+)/.exec(line); if (s) { if (s[1] === 'duration_ms') duration = Number(s[2]); else sum[s[1]] = Number(s[2]); } }
  return { passed, failed, skipped: sum.skipped || 0, duration, summary: sum };
}
export function treeHash(dir) { const h = crypto.createHash('sha256'); const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { if (['node_modules', '.git', 'data', 'coverage'].includes(e.name)) continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|sql|json|html|css|md)$/.test(e.name)) { h.update(path.relative(dir, p)); h.update(fs.readFileSync(p)); } } }; walk(dir); return h.digest('hex'); }

export default defineService(
  { code: 'PRO-B7-QA-029', key: 'b7TestProvenance', name: 'Test Result Provenance', status: 'built' },
  (ctx) => ({
    parseTap,
    /** Stores one run with what it ran against: a hash of the source tree (so "tests passed" is tied to exact code), the node version and platform, and the names of passing and failing tests. */
    async record(principal, { tap, command = 'npm test', root = projectRoot() }) {
      need(ctx, principal, 'qa.verify'); if (typeof tap !== 'string' || !tap.includes('# tests')) throw badRequest('tap must be the full TAP output of a test run'); const r = parseTap(tap); if (!r.passed.length && !r.failed.length) throw badRequest('no test results found in the output');
      const id = `run:${ctx.clock.now()}:${crypto.randomBytes(3).toString('hex')}`; await ctx.db.query('INSERT INTO b7_test_runs (id,command,passed,failed,skipped,duration_ms,tree_hash,node_version,platform,passed_names,failed_names,recorded_by,at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)', [id, String(command).slice(0, 200), r.summary.pass ?? r.passed.length, r.summary.fail ?? r.failed.length, r.skipped, r.duration, treeHash(root), process.version, `${process.platform}-${process.arch}`, j(r.passed), j(r.failed), principal.userRef, nowIso(ctx)]);
      return { id, passed: r.summary.pass ?? r.passed.length, failed: r.summary.fail ?? r.failed.length };
    },
    async list(limit = 20) { return rows(ctx, 'SELECT id,command,passed,failed,skipped,duration_ms,tree_hash,node_version,platform,recorded_by,at FROM b7_test_runs ORDER BY at DESC LIMIT $1', [Math.min(100, limit)]); },
  }),
);
