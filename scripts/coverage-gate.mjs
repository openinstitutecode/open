#!/usr/bin/env node
// Runs the test suite with Node's built-in coverage, then applies the gate in src/lib/coverage.js.
//   node scripts/coverage-gate.mjs            run the suite, print the report, exit 1 if the gate fails
//   node scripts/coverage-gate.mjs --update   also rewrite docs/coverage-baseline.json from this run (only when the gate passes, or with --force)
//   node scripts/coverage-gate.mjs --lcov f   skip the run and use an existing lcov file
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseLcov, totals, byArea, weakest, gate, makeBaseline } from '../src/lib/coverage.js';

const args = process.argv.slice(2); const flag = (n) => args.includes(n); const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const root = path.resolve(new URL('..', import.meta.url).pathname); const baselineFile = path.join(root, 'docs', 'coverage-baseline.json');
let lcovFile = val('--lcov');
if (!lcovFile) {
  lcovFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cov-')), 'lcov.info');
  const tests = fs.readdirSync(path.join(root, 'tests')).filter((f) => f.endsWith('.test.js')).map((f) => path.join('tests', f));
  console.log(`running ${tests.length} test files with coverage...`);
  const r = spawnSync(process.execPath, ['--test', '--experimental-sqlite', '--no-warnings', '--experimental-test-coverage', '--test-coverage-include=src/**/*.js', '--test-reporter=lcov', `--test-reporter-destination=${lcovFile}`, '--test-reporter=dot', '--test-reporter-destination=stdout', ...tests], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status !== 0) { console.error(`\nThe tests failed (exit ${r.status}); coverage of a failing run is not recorded.`); process.exit(2); }
}
const files = parseLcov(fs.readFileSync(lcovFile, 'utf8')); if (!files.length) { console.error('No coverage records found.'); process.exit(2); }
let baseline = null; try { baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8')); } catch { /* first run */ }
const t = totals(files); const g = gate(files, baseline);
const f = (n) => `${n.toFixed(2)}%`;
console.log(`\ncoverage: lines ${f(t.linesPct)}  branches ${f(t.branchesPct)}  functions ${f(t.functionsPct)}  (${t.files} files)${baseline ? `   baseline: lines ${f(baseline.totals.linesPct)} branches ${f(baseline.totals.branchesPct)} functions ${f(baseline.totals.functionsPct)}` : '   (no baseline yet)'}`);
console.log('\nleast covered areas (by branches):'); for (const a of byArea(files).slice(0, 8)) console.log(`  ${a.area.padEnd(28)} lines ${f(a.linesPct).padStart(7)}  branches ${f(a.branchesPct).padStart(7)}  files ${a.files}`);
console.log('\nwhere the next tests buy the most (untested branches):'); for (const w of weakest(files, 12)) console.log(`  ${String(w.missedBranches).padStart(3)} branches  ${String(w.missedLines).padStart(3)} lines  ${w.file}`);
if (!g.ok) { console.log('\nGATE FAILED:'); for (const p of g.problems.slice(0, 25)) console.log('  ' + JSON.stringify(p)); } else console.log('\ngate passed');
if (flag('--update') && (g.ok || flag('--force'))) { fs.mkdirSync(path.dirname(baselineFile), { recursive: true }); fs.writeFileSync(baselineFile, JSON.stringify(makeBaseline(files), null, 1) + '\n'); console.log(`baseline written: ${path.relative(root, baselineFile)}`); }
else if (flag('--update')) console.log('baseline NOT updated because the gate failed (use --force to override)');
process.exit(g.ok ? 0 : 1);
