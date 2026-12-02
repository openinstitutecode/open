/**
 * Batch 6 feature register. One row per catalogue code carried from Batch 5 (BATCH5_FEATURE_REGISTER.csv), re-stated for Batch 6.
 *   GREEN   built, with its own service, and a passing test names it (run with B6_TESTS_PASSED=1 after the suite passes)
 *   BLACK   fully built, but part of what it claims could not be exercised here (no browser, no PostgreSQL, no GPU, no real devices): the service says exactly which part
 *   YELLOW  partial / present but not complete (carried from Batch 5)
 *   BLANK   not built
 * A code is never GREEN because it compiles.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSqliteDb } from '../src/kernel/db.js';
import { createContext } from '../src/kernel/context.js';
import { loadConfig } from '../src/services/security/PRO-SEC-009.secrets.js';
import { createHandler } from '../src/api/server.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const passed = process.env.B6_TESTS_PASSED === '1';
const csvParse = (text) => { const rows = []; let row = [], cur = '', q = false; for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c; } if (cur || row.length) { row.push(cur); rows.push(row); } const [h, ...b] = rows; return b.filter((r) => r.length === h.length).map((r) => Object.fromEntries(r.map((v, i) => [h[i], v]))); };
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

const b5 = csvParse(fs.readFileSync(path.join(root, 'BATCH5_FEATURE_REGISTER.csv'), 'utf8'));
const refs = new Map();
for (const f of fs.readdirSync(path.join(root, 'tests')).filter((n) => /^batch6-.*\.test\.js$/.test(n))) {
  const text = fs.readFileSync(path.join(root, 'tests', f), 'utf8');
  for (const m of text.matchAll(/test\('((?:[^'\\]|\\.)*)'/g)) { for (const paren of m[1].matchAll(/\(([^()]*)\)/g))
    for (const tok of paren[1].split(',').map((s) => s.trim())) { const x = /^(?:PRO-B6-)?([A-Z]+-\d{3})(?: wiring)?$/.exec(tok); if (!x) continue; const code = `PRO-B6-${x[1]}`; (refs.get(code) || refs.set(code, []).get(code)).push(`tests/${f}`); } }
}
const dir = fs.mkdtempSync('/tmp/reg6-');
const ctx = await createContext({ db: await createSqliteDb(), log: console, config: loadConfig({ PROCTOR_JWT_SECRET: 'x'.repeat(40), PROCTOR_TOKEN_SECRET: 'y'.repeat(40), PROCTOR_WEBHOOK_SECRET: 'z'.repeat(40), PROCTOR_KEYS: JSON.stringify({ k1: Buffer.alloc(32, 7).toString('base64') }), PROCTOR_ACTIVE_KEY: 'k1', PROCTOR_EVIDENCE_DIR: dir, PROCTOR_INSTITUTION_ID: 'measur', PROCTOR_PUBLIC_BASE_URL: 'http://localhost' }) });
createHandler(ctx);
const svcs = new Map(ctx.registry.filter((s) => s.code.startsWith('PRO-B6-')).map((s) => [s.code, s]));
const routesByKey = new Map(); for (const r of ctx.routes) for (const m of r.handler.toString().matchAll(/\bS\.(\w+)[.[]/g)) (routesByKey.get(m[1]) || routesByKey.set(m[1], new Set()).get(m[1])).add(`${r.method} ${r.path}`);
const HOOKS = { b6TokenRevocation: ['(middleware) every authenticated request'], b6ApiLatency: ['(middleware) every request'], b6LoadShedding: ['(middleware) every request'], b6AuthAnomalies: ['(middleware) every failed authentication'], b6StepUp: ['(middleware) routes marked stepUp'], b6SecretRotation: ['(token and webhook verification)'], b6StreamTeardown: ['(session closure)'], b6Quarantine: ['(evidence seal and evidence read)'], b6BreakGlass: ['(permission check)'], b6AppealDuplicates: ['(appeal submission)'], b6AppealNotices: ['(appeal submission and decision)'], b6InterruptionNotices: ['(interruption opened)'], b6AssignmentNotices: ['(invigilator assignment)'], b6NotificationCosts: ['(notification dispatch)'], b6InferenceMetrics: ['(AI job runner)'], b6AbandonedStreams: ['(job: media.cleanup)'], b6ResourceMonitor: ['(job: resources.sample)'], b6EvidenceAbuse: ['(job: evidence.abuse_scan)'], b6TlsMonitor: ['(job: tls.check)'], b6DbOutageRecovery: ['(database wrapper at start-up)'], b6SecretInjection: ['(start-up)'], b6MaintenanceStatus: ['(new exam entry)'], b6MediaCapacity: ['(media room admission)'], b6ReconnectBackoff: ['(media room admission after a failure)'] };

const rows = b5.map((r) => {
  const b6code = `PRO-B6-${r.feature_code.replace(/^PRO-B5-/, '')}`; const svc = svcs.get(b6code); const tests = [...new Set(refs.get(b6code) || [])];
  let status, colour, note = r.notes || '';
  if (svc) { if (svc.status === 'blackbox') { status = 'BUILT_UNTESTED_IN_REAL_ENVIRONMENT'; colour = 'BLACK'; } else if (passed && tests.length) { status = 'VERIFIED_COMPLETE'; colour = 'GREEN'; } else { status = 'IMPLEMENTED_UNVERIFIED'; colour = 'YELLOW'; } note = svc.limitations || ''; }
  else { status = r.status; colour = r.status === 'VERIFIED_COMPLETE' ? 'GREEN' : r.status === 'MISSING' ? 'BLANK' : ['PARTIALLY_IMPLEMENTED', 'IMPLEMENTED_UNVERIFIED', 'PRESENT_BUT_DISCONNECTED'].includes(r.status) ? 'YELLOW' : 'BLANK'; }
  const routes = svc ? [...(routesByKey.get(svc.key) || HOOKS[svc.key] || [])] : [];
  return { feature_code: r.feature_code, feature_name: r.feature_name, batch5_status: r.status, batch6_status: status, colour, built_in_batch6: !!svc, service_code: svc?.code || '', service_key: svc?.key || '', service_file: svc?.file || '', routes_or_hooks: routes.join('; '), tests: tests.join('; '), limitations: note };
});
const COLS = Object.keys(rows[0]);
fs.writeFileSync(path.join(root, 'BATCH6_FEATURE_REGISTER.csv'), [COLS.join(','), ...rows.map((r) => COLS.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n');
const count = (f) => rows.filter(f).length; const tally = Object.fromEntries(['GREEN', 'BLACK', 'YELLOW', 'BLANK'].map((c) => [c, count((r) => r.colour === c)]));
const built = rows.filter((r) => r.built_in_batch6); const summary = { generatedFrom: 'BATCH5_FEATURE_REGISTER.csv + src/services/b6 + tests/batch6-*.test.js', testsPassedFlag: passed, totalCatalogueRows: rows.length, builtInBatch6: built.length, builtGreen: built.filter((r) => r.colour === 'GREEN').length, builtBlack: built.filter((r) => r.colour === 'BLACK').length, builtYellow: built.filter((r) => r.colour === 'YELLOW').length, overall: tally };
fs.writeFileSync(path.join(root, 'BATCH6_FEATURE_REGISTER.json'), JSON.stringify({ summary, rows }, null, 1));
const box = { GREEN: '🟩', BLACK: '⬛', YELLOW: '🟨', BLANK: '⬜' };
const md = [`# Batch 6 feature register`, '', `Legend: 🟩 GREEN built and verified by a passing test · ⬛ BLACK fully built, but part of it could not be exercised in this environment (see the limitation) · 🟨 YELLOW partial or unverified · ⬜ BLANK not built.`, '', `**Built in Batch 6: ${summary.builtInBatch6}** (🟩 ${summary.builtGreen}, ⬛ ${summary.builtBlack}, 🟨 ${summary.builtYellow}). Whole catalogue (${rows.length} rows): 🟩 ${tally.GREEN} · ⬛ ${tally.BLACK} · 🟨 ${tally.YELLOW} · ⬜ ${tally.BLANK}.`, '', '## Built in Batch 6', '', '| | Code | Feature | Service | Where it runs | Tests |', '|---|---|---|---|---|---|', ...built.map((r) => `| ${box[r.colour]} | ${r.feature_code.replace('PRO-B5-', '')} | ${r.feature_name} | \`${r.service_key}\` | ${r.routes_or_hooks.split('; ').slice(0, 2).join('; ')} | ${r.tests.split('; ').map((t) => t.replace('tests/batch6-', '').replace('.test.js', '')).join(', ')} |`), '', '## ⬛ Black: what was not exercised', '', ...built.filter((r) => r.colour === 'BLACK').map((r) => `- **${r.feature_code.replace('PRO-B5-', '')} ${r.feature_name}** — ${r.limitations}`), ''].join('\n');
fs.writeFileSync(path.join(root, 'BATCH6_FEATURE_REGISTER.md'), md);
const css = { GREEN: '#1a7f37', BLACK: '#111', YELLOW: '#d4a72c', BLANK: '#fff' };
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Batch 6 feature register</title><style>body{font:14px system-ui;margin:1.5rem;max-width:1200px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:.3rem .5rem;text-align:left;vertical-align:top}.b{display:inline-block;width:1.1rem;height:1.1rem;border:1px solid #333;vertical-align:middle}.s{font-size:12px;color:#444}</style></head><body><main><h1>Batch 6 feature register</h1><p>${Object.entries(css).map(([k, v]) => `<span class="b" style="background:${v}"></span> ${k} (${tally[k]})`).join(' &nbsp; ')}</p><p class="s">GREEN built and verified by a passing test · BLACK fully built, part not exercised in this environment · YELLOW partial/unverified · BLANK not built. Built in Batch 6: ${summary.builtInBatch6}.</p><table><thead><tr><th></th><th>Code</th><th>Feature</th><th>Batch 6 status</th><th>Service</th><th>Limitation / note</th></tr></thead><tbody>${rows.map((r) => `<tr><td><span class="b" style="background:${css[r.colour]}" role="img" aria-label="${r.colour}"></span></td><td>${r.feature_code.replace('PRO-B5-', '')}</td><td>${r.feature_name.replace(/</g, '&lt;')}</td><td>${r.batch6_status}</td><td>${r.service_key}</td><td class="s">${String(r.limitations).replace(/</g, '&lt;').slice(0, 300)}</td></tr>`).join('')}</tbody></table></main></body></html>`;
fs.writeFileSync(path.join(root, 'BATCH6_FEATURE_REGISTER.html'), html);
fs.rmSync(dir, { recursive: true, force: true });
console.log(JSON.stringify(summary));
