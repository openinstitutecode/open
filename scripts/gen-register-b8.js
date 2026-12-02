/**
 * Batch 8 feature register. One row per catalogue code carried from Batch 7 (BATCH7_FEATURE_REGISTER.csv), re-stated for Batch 8.
 *   GREEN   built in Batch 8 with its own service, and a passing test names it (run with B8_TESTS_PASSED=1 after the suite passes)
 *   BLUE    NEW in Batch 8: the back end behind a browser page is built and tested through the API, but the page itself has never been opened in a browser
 *   BLACK   fully built, but part of what it claims could not be exercised here (no browser, no PostgreSQL, no real provider, no GPU): the service says exactly which part
 *   YELLOW  partial / present but not complete (carried from Batch 6)
 *   BLANK   not built
 * Rows not touched in Batch 8 keep their Batch 7 colour. A code is never GREEN because it compiles.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSqliteDb } from '../src/kernel/db.js';
import { createContext } from '../src/kernel/context.js';
import { loadConfig } from '../src/services/security/PRO-SEC-009.secrets.js';
import { createHandler } from '../src/api/server.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const passed = process.env.B8_TESTS_PASSED === '1';
function csvParse(text) { const rows = []; let row = [], cur = '', q = false; for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c; } if (cur || row.length) { row.push(cur); rows.push(row); } const [head, ...body] = rows; return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? '']))); }
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toB7 = (catalogueCode) => catalogueCode.replace(/^PRO-B5-(UI-)?/, 'PRO-B8-');

const prior = csvParse(fs.readFileSync(path.join(root, 'BATCH7_FEATURE_REGISTER.csv'), 'utf8'));
const refs = new Map();
for (const f of fs.readdirSync(path.join(root, 'tests')).filter((n) => /^batch8-.*\.test\.js$/.test(n))) {
  const text = fs.readFileSync(path.join(root, 'tests', f), 'utf8');
  for (const m of text.matchAll(/test\('((?:[^'\\]|\\.)*)'/g)) for (const paren of m[1].matchAll(/\(([^()]*)\)/g)) for (const tok of paren[1].split(',').map((s) => s.trim())) { if (/^PRO-B8-[A-Z]+-\d{3}$/.test(tok)) (refs.get(tok) || refs.set(tok, []).get(tok)).push(`tests/${f}`); }
}
const dir = fs.mkdtempSync('/tmp/reg8-');
const ctx = await createContext({ db: await createSqliteDb(), log: console, config: loadConfig({ PROCTOR_JWT_SECRET: 'x'.repeat(40), PROCTOR_TOKEN_SECRET: 'y'.repeat(40), PROCTOR_WEBHOOK_SECRET: 'z'.repeat(40), PROCTOR_KEYS: JSON.stringify({ k1: Buffer.alloc(32, 7).toString('base64') }), PROCTOR_ACTIVE_KEY: 'k1', PROCTOR_EVIDENCE_DIR: dir, PROCTOR_DB: ':memory:' }) });
createHandler(ctx);
const svcs = new Map(ctx.registry.filter((s) => s.code.startsWith('PRO-B8-')).map((s) => [s.code, s]));
const routesByKey = new Map(); for (const r of ctx.routes) for (const m of (r.handler.inner || r.handler).toString().matchAll(/\bS\.(\w+)[.[]/g)) (routesByKey.get(m[1]) || routesByKey.set(m[1], new Set()).get(m[1])).add(`${r.method} ${r.path}`);
const LIB = '(library) complete and tested, but no request path calls it yet';
/** Services that act inside existing code paths rather than behind a route of their own. */
const HOOKS = { b7WebhookReplay: ['(middleware) POST /v1/webhooks/portal: every signed delivery'], b7PairingSecurity: ['POST /v1/pair/redeem (guard around redeem)'], b7MediaProviderOutage: ['(media room open) provider choice honours the circuit', 'GET /v1/admin/b7/integration/media-providers'], b7OutcomeDelivery: ['(session closure) queues the outcome for every finished session', 'POST /v1/admin/b7/integration/outcomes/backfill'], b7DeletionPropagation: ['(evidence deletion) runs after every certified deletion', 'GET /v1/admin/b7/evidence/derivatives/outstanding'], b7AppealPreservation: ['(appeal submit / decide) places and releases the legal hold', 'GET /v1/incidents/:id/preservation'], b7Log: ['(library) ctx.svc.b7Log; ctx.log adapter via asConsole()'], b7Tracing: ['(library) ctx.svc.b7Tracing.span()'], b7Metrics: ['GET /v1/admin/b7/metrics'], b7ExpiryReconciliation: ['POST /v1/admin/b7/sessions/expiry-reconcile'], b7PairingExpiry: ['job type pairing.expire', 'GET /v1/admin/b7/media/pairing/stats'], b7EncryptedBackup: ['job type backup.encrypted', 'POST /v1/admin/b7/backups/encrypted'], b7ResponseMinimization: ['(support console) every /v1/support/* response is scrubbed before it is sent'],
  b7FieldEncryption: [LIB], b7ServiceAuth: [LIB], b7InferenceValidation: [LIB], b7ProviderFallback: [LIB], b7SessionFixation: [LIB] };

Object.assign(HOOKS, Object.fromEntries([['b8UxResponsive', 'responsive'], ['b8UxLabels', 'labels'], ['b8UxKeyboard', 'keyboard'], ['b8UxFocus', 'focus']].map(([k, a]) => [k, [`GET /v1/b8/ui/audit/${a}`]])));
const rows = prior.map((r) => {
  const b8code = toB7(r.feature_code); const svc = svcs.get(b8code); const tests = [...new Set(refs.get(b8code) || [])]; let status, colour, limitation = r.limitations || '';
  const carriedColour = r.colour, carriedStatus = r.batch7_status;
  if (svc) { const t0 = passed && tests.length; if (!tests.length) { status = 'IMPLEMENTED_UNVERIFIED'; colour = 'YELLOW'; limitation = 'No test names this feature.'; } else if (!passed) { status = 'IMPLEMENTED_UNVERIFIED'; colour = 'YELLOW'; limitation = 'Tests exist but the suite has not been recorded as passing (run with B8_TESTS_PASSED=1).'; } else if (svc.status === 'blackbox') { status = 'BUILT_UNTESTED_IN_REAL_ENVIRONMENT'; colour = 'BLACK'; limitation = svc.limitations || ''; } else if (svc.status === 'ui_untested') { status = 'BUILT_API_TESTED_UI_NOT_OPENED'; colour = 'BLUE'; limitation = svc.limitations || ''; } else if (svc.status === 'partial') { status = 'PARTIALLY_IMPLEMENTED'; colour = 'YELLOW'; limitation = svc.limitations || ''; } else if (t0) { status = 'VERIFIED_COMPLETE'; colour = 'GREEN'; limitation = ''; } }
  else { status = carriedStatus; colour = carriedColour; }
  const routes = svc ? [...(routesByKey.get(svc.key) || []), ...(HOOKS[svc.key] || [])] : [];
  return { feature_code: r.feature_code, feature_name: r.feature_name, batch7_status_prior: carriedStatus, batch8_status: status, colour, built_in_batch8: !!svc, service_code: svc?.code || '', service_key: svc?.key || '', service_file: svc?.file || '', routes_or_hooks: [...new Set(routes)].join(' | '), tests: tests.join(' | '), limitations: limitation };
});
const COLS = Object.keys(rows[0]);
fs.writeFileSync(path.join(root, 'BATCH8_FEATURE_REGISTER.csv'), [COLS.join(','), ...rows.map((r) => COLS.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n');
const count = (f) => rows.filter(f).length; const tally = Object.fromEntries(['GREEN', 'BLUE', 'BLACK', 'YELLOW', 'BLANK'].map((c) => [c, count((r) => r.colour === c)]));
const built = rows.filter((r) => r.built_in_batch8); const orphan = [...svcs.keys()].filter((c) => !prior.some((r) => toB7(r.feature_code) === c));
const summary = { generatedFrom: 'BATCH7_FEATURE_REGISTER.csv + src/services/b8 + tests/batch8-*.test.js', testsPassedFlag: passed, totalCatalogueRows: rows.length, builtInBatch8: built.length, builtByColour: Object.fromEntries(['GREEN', 'BLUE', 'BLACK', 'YELLOW'].map((c) => [c, built.filter((r) => r.colour === c).length])), registerTally: tally, servicesWithoutCatalogueRow: orphan, builtWithoutRoutesOrHooks: built.filter((r) => !r.routes_or_hooks).map((r) => r.feature_code), libraryNotYetCalled: built.filter((r) => r.routes_or_hooks.startsWith('(library) complete')).map((r) => r.feature_code), builtWithoutTests: built.filter((r) => !r.tests).map((r) => r.feature_code) };
fs.writeFileSync(path.join(root, 'BATCH8_FEATURE_REGISTER.json'), JSON.stringify({ summary, rows }, null, 1));
const box = { GREEN: '🟩', BLUE: '🟦', BLACK: '⬛', YELLOW: '🟨', BLANK: '⬜' };
const md = ['# Batch 8 feature register', '', 'Legend: 🟩 built and verified by a passing test   🟦 back end built and tested through the API, page never opened in a browser   ⬛ fully built, but part of it could not be exercised in this environment (see the limitation)   🟨 partial or unverified   ⬜ not built', '', `Built in Batch 7: **${built.length}** (🟩 ${summary.builtByColour.GREEN}, ⬛ ${summary.builtByColour.BLACK}, 🟨 ${summary.builtByColour.YELLOW}). Whole catalogue: 🟩 ${tally.GREEN}  ⬛ ${tally.BLACK}  🟨 ${tally.YELLOW}  ⬜ ${tally.BLANK}.`, '', '## Built in Batch 7', '', '| | Code | Feature | Service | Tests | Limitation |', '|---|---|---|---|---|---|', ...built.map((r) => `| ${box[r.colour]} | ${r.feature_code} | ${r.feature_name} | \`${r.service_key}\` | ${r.tests.split(' | ').map((t) => t.replace('tests/', '')).join(', ') || 'none'} | ${r.limitations.replace(/\|/g, '/') || ''} |`), '', '## Not built in Batch 7', '', '| | Code | Feature | Status |', '|---|---|---|---|', ...rows.filter((r) => !r.built_in_batch8).map((r) => `| ${box[r.colour]} | ${r.feature_code} | ${r.feature_name} | ${r.batch7_status} |`), ''].join('\n');
fs.writeFileSync(path.join(root, 'BATCH8_FEATURE_REGISTER.md'), md);
const css = { GREEN: '#1a7f37', BLUE: '#0b57d0', BLACK: '#111', YELLOW: '#d4a72c', BLANK: '#fff' }; const fg = { GREEN: '#fff', BLUE: '#fff', BLACK: '#fff', YELLOW: '#000', BLANK: '#000' };
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Batch 8 feature register</title><style>body{font:14px system-ui;margin:1.5rem;max-width:1300px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #888;padding:.3rem .5rem;text-align:left;vertical-align:top}.k{font-weight:700;text-align:center}caption{text-align:left;font-weight:700;margin:.5rem 0}</style></head><body><h1>Batch 8 feature register</h1><p>GREEN = built and verified by a passing test. BLACK = fully built, part of it could not be exercised here. YELLOW = partial or unverified. WHITE = not built. Every colour also carries its word.</p><p>Built in Batch 7: ${built.length} (green ${summary.builtByColour.GREEN}, black ${summary.builtByColour.BLACK}, yellow ${summary.builtByColour.YELLOW}).</p><table><caption>${rows.length} catalogue rows</caption><thead><tr><th scope="col">Colour</th><th scope="col">Code</th><th scope="col">Feature</th><th scope="col">Status</th><th scope="col">Service</th><th scope="col">Limitation</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="k" style="background:${css[r.colour]};color:${fg[r.colour]}">${r.colour}</td><td>${r.feature_code}</td><td>${r.feature_name}</td><td>${r.batch7_status}</td><td>${r.service_key}</td><td>${(r.limitations || '').replace(/</g, '&lt;')}</td></tr>`).join('')}</tbody></table></body></html>`;
fs.writeFileSync(path.join(root, 'BATCH8_FEATURE_REGISTER.html'), html);
fs.rmSync(dir, { recursive: true, force: true });
console.log(JSON.stringify(summary));
