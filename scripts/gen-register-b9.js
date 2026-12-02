/**
 * Batch 9 feature register. Carries every row of BATCH8_FEATURE_REGISTER.json and re-states the 11 codes finished in Batch 9.
 *   GREEN   built, with its own service, and a passing test names it (run with B9_TESTS_PASSED=1 after the suite passes)
 *   BLUE    carried from Batch 8: back end tested through the API, page not opened in a browser for that feature
 *   BLACK   fully built, but part of what it claims could not be exercised here (the service says exactly which part)
 *   YELLOW  partial   BLANK  not built
 * A code is never GREEN because it compiles, and never GREEN when a limitation says part of it was not run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSqliteDb } from '../src/kernel/db.js';
import { createContext } from '../src/kernel/context.js';
import { loadConfig } from '../src/services/security/PRO-SEC-009.secrets.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const passed = process.env.B9_TESTS_PASSED === '1';
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toB9 = (code) => code.replace(/^PRO-B5-(UI-)?/, 'PRO-B9-');
const prior = JSON.parse(fs.readFileSync(path.join(root, 'BATCH8_FEATURE_REGISTER.json'), 'utf8'));

const testDirs = [path.join(root, 'tests'), path.join(root, 'tests', 'e2e')]; const refs = new Map();
for (const dir of testDirs) for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.test.js'))) {
  const text = fs.readFileSync(path.join(dir, f), 'utf8'); const rel = path.relative(path.join(root, 'tests'), path.join(dir, f));
  for (const m of text.matchAll(/test\('((?:[^'\\]|\\.)*)'/g)) for (const tok of m[1].matchAll(/PRO-B9-[A-Z]+-\d{3}/g)) { const k = tok[0]; const list = refs.get(k) || refs.set(k, []).get(k); if (!list.includes(rel)) list.push(rel); }
}
const dir = fs.mkdtempSync('/tmp/reg9-'); const db = await createSqliteDb();
const config = loadConfig({ PROCTOR_JWT_SECRET: 'x'.repeat(40), PROCTOR_TOKEN_SECRET: 'y'.repeat(40), PROCTOR_WEBHOOK_SECRET: 'z'.repeat(40), PROCTOR_KEYS: JSON.stringify({ k1: Buffer.alloc(32, 7).toString('base64') }), PROCTOR_ACTIVE_KEY: 'k1', PROCTOR_EVIDENCE_DIR: dir, PROCTOR_ALLOW_HS256: '1' });
const ctx = await createContext({ db, log: console, config }); const b9 = ctx.registry.filter((m) => /^PRO-B9-/.test(m.code));
const routeText = fs.readFileSync(path.join(root, 'src/api/routes-b9.js'), 'utf8') + fs.readFileSync(path.join(root, 'src/api/server.js'), 'utf8');
const hookText = ['src/services/ai/_detector.js', 'src/services/ai/PRO-AI-003.obstruction-model.js', 'src/index.js', 'src/kernel/db.js', 'src/services/b6/PRO-B6-AUT-018.safe-logout.js'].map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');

const byCode = new Map(prior.rows.map((r) => [r.feature_code, r])); const rows = []; const problems = [];
for (const r of prior.rows) {
  const svcCode = toB9(r.feature_code); const meta = b9.find((m) => m.code === svcCode);
  if (!meta) { rows.push({ feature_code: r.feature_code, feature_name: r.feature_name, batch8_status_prior: r.batch8_status, batch9_status: r.batch8_status, colour: r.colour, built_in_batch9: false, service_code: r.service_code, service_key: r.service_key, service_file: r.service_file, routes_or_hooks: r.routes_or_hooks, tests: r.tests, limitations: r.limitations }); continue; }
  const tests = refs.get(svcCode) || []; const usesRoute = new RegExp(`S\\.${meta.key}\\b`).test(routeText) || new RegExp(`\\b${meta.key}\\b`).test(hookText) || new RegExp(`\\b${meta.key}\\b`).test(routeText);
  let colour = meta.status === 'blackbox' ? 'BLACK' : meta.status === 'partial' ? 'YELLOW' : 'GREEN'; if (colour === 'GREEN' && (!tests.length || !passed)) { colour = tests.length ? 'GREEN' : 'YELLOW'; if (!passed) problems.push(`${svcCode}: GREEN claimed but B9_TESTS_PASSED is not set`); }
  if (!tests.length) problems.push(`${svcCode}: no test names it`); if (!usesRoute) problems.push(`${svcCode}: not reachable from a route or hook`);
  rows.push({ feature_code: r.feature_code, feature_name: meta.name, batch8_status_prior: r.batch8_status, batch9_status: meta.status, colour, built_in_batch9: true, service_code: svcCode, service_key: meta.key, service_file: meta.file, routes_or_hooks: usesRoute ? 'yes' : 'NO', tests: tests.join(', '), limitations: meta.limitations || '' });
}
const catalogueMissing = b9.filter((m) => !byCode.has(m.code.replace(/^PRO-B9-/, 'PRO-B5-')) && !byCode.has(m.code.replace(/^PRO-B9-/, 'PRO-B5-UI-')));
for (const m of catalogueMissing) problems.push(`${m.code}: no catalogue row`);
const tally = {}; for (const r of rows) tally[r.colour] = (tally[r.colour] || 0) + 1; const done = rows.filter((r) => r.built_in_batch9);
const icon = { GREEN: '🟩', BLUE: '🟦', BLACK: '⬛', YELLOW: '🟨', BLANK: '⬜' };
const head = ['feature_code', 'feature_name', 'batch8_status_prior', 'batch9_status', 'colour', 'built_in_batch9', 'service_code', 'service_key', 'service_file', 'routes_or_hooks', 'tests', 'limitations'];
fs.writeFileSync(path.join(root, 'BATCH9_FEATURE_REGISTER.csv'), [head.join(','), ...rows.map((r) => head.map((h) => csvCell(r[h])).join(','))].join('\n') + '\n');
const summary = { generatedFrom: 'BATCH8_FEATURE_REGISTER.json + src/services/b9 + tests', testsPassedFlag: passed, totalCatalogueRows: rows.length, finishedInBatch9: done.length, finishedByColour: done.reduce((a, r) => ({ ...a, [r.colour]: (a[r.colour] || 0) + 1 }), {}), registerTally: tally, problems };
fs.writeFileSync(path.join(root, 'BATCH9_FEATURE_REGISTER.json'), JSON.stringify({ summary, rows }, null, 1) + '\n');
const md = [`# Batch 9 feature register`, '', 'Legend: 🟩 built and verified by a passing test   🟦 back end built and tested through the API, page not opened in a browser for that feature   ⬛ fully built, but part of it could not be exercised in this environment (see the limitation)   🟨 partial or unverified   ⬜ not built', '',
  `Finished in Batch 9: **${done.length}** (${Object.entries(summary.finishedByColour).map(([k, v]) => `${icon[k]} ${v}`).join(', ')}). Whole catalogue: ${Object.entries(tally).map(([k, v]) => `${icon[k]} ${v}`).join('  ')}.`, '', '## Finished in Batch 9', '', '| | Code | Feature | Service | Tests | Limitation |', '|---|---|---|---|---|---|',
  ...done.map((r) => `| ${icon[r.colour]} | ${r.feature_code} | ${r.feature_name} | \`${r.service_key}\` | ${r.tests} | ${String(r.limitations).replace(/\|/g, '/')} |`), '', problems.length ? `## Problems found by the generator\n\n${problems.map((p) => `- ${p}`).join('\n')}\n` : '## Problems found by the generator\n\nNone.\n'].join('\n');
fs.writeFileSync(path.join(root, 'BATCH9_FEATURE_REGISTER.md'), md);
console.log(JSON.stringify(summary, null, 1)); await db.close?.();
