/**
 * Batch 5 feature register. Every catalogue code (docs/BATCH5_CATALOGUE.md) gets exactly one row and one status from the Batch 5 vocabulary.
 *  - a code with its own service in src/services/b5 is VERIFIED_COMPLETE only when a passing Batch 5 test references the code (set B5_TESTS_PASSED=1
 *    after running the suite); otherwise IMPLEMENTED_UNVERIFIED. A service that declares itself partial is PARTIALLY_IMPLEMENTED.
 *  - a code satisfied by existing work is mapped in scripts/b5-mapping.js; its status is derived from the Batch 4 register (REGISTER.json).
 *  - everything else is MISSING. Nothing is counted as built because it compiles.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSqliteDb } from '../src/kernel/db.js';
import { createContext } from '../src/kernel/context.js';
import { loadConfig } from '../src/services/security/PRO-SEC-009.secrets.js';
import { createHandler } from '../src/api/server.js';
import { MAP } from './b5-mapping.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const passed = process.env.B5_TESTS_PASSED === '1';
const STATUSES = ['VERIFIED_COMPLETE', 'IMPLEMENTED_UNVERIFIED', 'PARTIALLY_IMPLEMENTED', 'PRESENT_BUT_DISCONNECTED', 'MISSING', 'BLOCKED_EXTERNAL_DEPENDENCY', 'DUPLICATE_OR_OVERLAPPING', 'DEPRECATED'];

// 1. catalogue
const catalogue = [];
for (const line of fs.readFileSync(path.join(root, 'docs/BATCH5_CATALOGUE.md'), 'utf8').split('\n')) {
  const m = /^- (PRO-B5-[A-Z]+(?:-[A-Z]+)?-\d{3}) — ([^:]+): (.*)$/.exec(line); if (m) catalogue.push({ code: m[1], name: m[2].trim(), desc: m[3].trim() });
}

// 2. Batch 4 register
const b4 = new Map(JSON.parse(fs.readFileSync(path.join(root, 'REGISTER.json'), 'utf8')).rows.map((r) => [r.code, r]));

// 3. tests
const testDir = path.join(root, 'tests'); const refs = new Map();
for (const f of fs.readdirSync(testDir).filter((n) => /^batch5-.*\.test\.js$/.test(n))) {
  const text = fs.readFileSync(path.join(testDir, f), 'utf8');
  for (const m of text.matchAll(/test\('((?:[^'\\]|\\.)*)'/g)) for (const c of m[1].matchAll(/PRO-B5-[A-Z]+(?:-[A-Z]+)?-\d{3}|(?<=, )[A-Z]+-\d{3}(?=[,)])/g)) { /* handled below */ }
  for (const m of text.matchAll(/test\('((?:[^'\\]|\\.)*)'/g)) {
    const title = m[1]; const paren = /\(([^()]*)\)\s*$/.exec(title); if (!paren) continue; let area = null;
    for (const tok of paren[1].split(',').map((s) => s.trim())) {
      const full = /^PRO-B5-([A-Z]+(?:-[A-Z]+)?)-(\d{3})$/.exec(tok); const short = /^([A-Z]+(?:-[A-Z]+)?)-(\d{3})$/.exec(tok); const x = full || short; if (!x) continue;
      const code = `PRO-B5-${x[1]}-${x[2]}`; (refs.get(code) || refs.set(code, []).get(code)).push({ file: `tests/${f}`, title: title.replace(/\s*\([^()]*\)\s*$/, '') });
    }
  }
}

// 4. live services and routes
const dir = fs.mkdtempSync('/tmp/reg5-');
const ctx = await createContext({ db: await createSqliteDb(), log: console, config: loadConfig({ PROCTOR_JWT_SECRET: 'x'.repeat(40), PROCTOR_TOKEN_SECRET: 'y'.repeat(40), PROCTOR_WEBHOOK_SECRET: 'z'.repeat(40), PROCTOR_KEYS: JSON.stringify({ k1: Buffer.alloc(32, 1).toString('base64') }), PROCTOR_ACTIVE_KEY: 'k1', PROCTOR_EVIDENCE_DIR: dir }) });
createHandler(ctx);
const svcs = new Map(ctx.registry.filter((s) => s.code.startsWith('PRO-B5-')).map((s) => [s.code, s]));
const routesByKey = new Map();
for (const r of ctx.routes) for (const m of r.handler.toString().matchAll(/\bS\.(\w+)\./g)) { const l = routesByKey.get(m[1]) || routesByKey.set(m[1], new Set()).get(m[1]); l.add(`${r.method} ${r.path}`); }
const rel = (f) => path.relative(root, f);
const serverRouteKeys = { b5RouteInventory: [], b5Correlation: ['(middleware) every request'], b5TracePropagation: ['(middleware) every request'], b5ErrorEnvelope: ['(middleware) every error'], b5ApiVersion: ['(middleware) x-proctor-api-version header'], b5RequestValidation: ['(middleware) path + query'], b5ResponseContract: ['(middleware) 2xx responses with a declared schema'], b5UploadLimits: ['PUT /v1/sessions/:id/evidence/:eid', 'PUT /v1/live/evidence/:eid'], b5RouteRateLimit: ['(middleware) sensitive routes'], b5IdentityRateLimit: ['(middleware) authenticated routes'], b5RequestTimeout: ['(middleware) every request'], b5Idempotency: ['(middleware) routes marked idempotent'], b5Cors: ['(middleware) OPTIONS + Origin'], b5AbuseDetection: ['(middleware) every failing request'], b5RequestComplexity: ['(middleware) every JSON body'], b5DeadlineBudget: ['(used by b5DependencyTimeout)'], b5Shutdown: ['(middleware) every request; SIGTERM'], b5ResourceLimits: ['(middleware) api pool; evidence-upload pool'], b5ShutdownCleanup: ['(SIGTERM)'], b5StartupGate: ['(process start)'], b5StartupOrder: ['(process start)'], b5DependencyTimeout: ['(used by probes)'], b5EventOutbox: ['(in-process: submission, evidence seal, incident, dead job)'], b5EventDelivery: ['(scheduler b5_events)'], b5SessionStates: ['(database trigger)'], b5FailureIsolation: ['(scheduler)'], b5JobQueue: ['(scheduler b5_job_worker)'], b5JobRetry: ['(job engine)'] };

const rows = [];
for (const c of catalogue) {
  const svc = svcs.get(c.code); const mapped = MAP[c.code]; const tests = refs.get(c.code) || [];
  let status = 'MISSING'; let batch4 = ''; let existing = ''; let newFiles = ''; let apis = ''; let db = ''; let deps = ''; let testStatus = 'none'; let evidence = ''; let notes = '';
  if (svc) {
    const src = fs.readFileSync(path.join(root, svc.file), 'utf8'); const key = svc.key;
    newFiles = svc.file; const rts = [...(routesByKey.get(key) || serverRouteKeys[key] || [])]; apis = rts.join('; ');
    db = [...new Set(src.match(/\bb5_[a-z_]+/g) || [])].join('; '); deps = [...new Set([...src.matchAll(/(?:ctx\.svc|S\(\))\.(\w+)/g)].map((m) => m[1]).filter((d) => d !== key))].join('; ');
    const partial = svc.status === 'partial';
    status = partial ? 'PARTIALLY_IMPLEMENTED' : tests.length && passed ? 'VERIFIED_COMPLETE' : 'IMPLEMENTED_UNVERIFIED';
    testStatus = tests.length ? (passed ? 'passing' : 'present, not run by the generator') : 'no test references this code';
    evidence = [...new Set(tests.map((t) => `${t.file}: ${t.title}`))].join(' | '); notes = (/limitations: '((?:[^'\\]|\\.)*)'/.exec(src) || [])[1] || '';
  } else if (mapped) {
    const [codes, override, note] = mapped; const b4codes = codes.filter((x) => !x.startsWith('PRO-B5-')); const b5codes = codes.filter((x) => x.startsWith('PRO-B5-'));
    batch4 = b4codes.join('; '); existing = b4codes.map((x) => b4.get(x)?.file).filter(Boolean).join('; ');
    if (b5codes.length) newFiles = b5codes.map((x) => svcs.get(x)?.file).filter(Boolean).join('; ');
    const rowsB4 = b4codes.map((x) => b4.get(x)); const missingB4 = b4codes.filter((x) => !b4.has(x));
    if (missingB4.length) throw new Error(`${c.code} maps to unknown Batch 4 code ${missingB4.join(',')}`);
    for (const x of b5codes) if (!catalogue.some((k) => k.code === x)) throw new Error(`${c.code} maps to unknown Batch 5 code ${x}`);
    const allGreen = rowsB4.every((r) => r.status === 'built'); const b5ok = b5codes.every((x) => svcs.get(x)?.status === 'built' && (refs.get(x) || []).length);
    status = override || (codes.length && allGreen && b5ok ? 'VERIFIED_COMPLETE' : 'PARTIALLY_IMPLEMENTED');
    if (status === 'VERIFIED_COMPLETE' && !override && !passed) status = 'IMPLEMENTED_UNVERIFIED';
    testStatus = status === 'VERIFIED_COMPLETE' ? (override === 'VERIFIED_COMPLETE' ? 'passing (Batch 5 tests)' : 'passing (Batch 4 + Batch 5 tests)') : 'n/a';
    evidence = [...rowsB4.map((r) => `${r.code} ${r.status === 'built' ? 'green in REGISTER.md' : `${r.status}: ${r.note || ''}`.slice(0, 160)}`), ...b5codes.map((x) => `${x} tested`)].join(' | '); notes = note || ''; if (!evidence && note) evidence = note;
  }
  if (c.code.startsWith('PRO-B5-UI-') || c.code.startsWith('PRO-B5-UX-')) notes = notes || 'No Batch 5 page was built. The Batch 4 consoles in public/app (candidate, invigilator, admin, pair) were not audited line by line against this code, so no mapping is claimed.';
  rows.push({ feature_code: c.code, feature_name: c.name, batch4_code: batch4, status, existing_files: existing, new_files: newFiles, api_routes: apis, database_changes: db, frontend_pages: c.code.startsWith('PRO-B5-UI-') ? '(not built)' : 'none (API only)', dependencies: deps, acceptance_criteria: c.desc, test_status: testStatus, verification_evidence: evidence, notes });
}
for (const r of rows) if (!STATUSES.includes(r.status)) throw new Error('bad status ' + r.status);

// 5. outputs
const cols = ['feature_code', 'feature_name', 'batch4_code', 'status', 'existing_files', 'new_files', 'api_routes', 'database_changes', 'frontend_pages', 'dependencies', 'acceptance_criteria', 'test_status', 'verification_evidence', 'notes'];
const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
fs.writeFileSync(path.join(root, 'BATCH5_FEATURE_REGISTER.csv'), [cols.join(','), ...rows.map((r) => cols.map((c) => q(r[c])).join(','))].join('\n') + '\n');
const count = (s) => rows.filter((r) => r.status === s).length; const summary = Object.fromEntries(STATUSES.map((s) => [s, count(s)]));
const newlyImplemented = rows.filter((r) => r.new_files && !r.batch4_code && svcs.has(r.feature_code)).length;
const mappedExisting = rows.filter((r) => !svcs.has(r.feature_code) && MAP[r.feature_code] && MAP[r.feature_code][0].some((x) => !x.startsWith('PRO-B5-'))).length;
const byArea = {}; for (const r of rows) { const a = r.feature_code.replace(/^PRO-B5-/, '').replace(/-\d{3}$/, ''); (byArea[a] ||= []).push(r); }
const icon = { VERIFIED_COMPLETE: '✅', IMPLEMENTED_UNVERIFIED: '🟦', PARTIALLY_IMPLEMENTED: '🟨', MISSING: '⬜', BLOCKED_EXTERNAL_DEPENDENCY: '🟧', DUPLICATE_OR_OVERLAPPING: '🔁', PRESENT_BUT_DISCONNECTED: '🔌', DEPRECATED: '🗑' };
let md = `# MEASUR Proctoring — Batch 5 Feature Register\n\nGenerated by \`npm run register:b5\` from \`docs/BATCH5_CATALOGUE.md\`, the services in \`src/services/b5\`, the Batch 4 register and the tests. ${passed ? 'Generated after a full passing test run (B5_TESTS_PASSED=1).' : 'Generated WITHOUT confirming a passing test run: implemented codes show IMPLEMENTED_UNVERIFIED.'}\n\n**${rows.length} codes audited.** ` + STATUSES.map((s) => `${icon[s]} ${s} ${summary[s]}`).join(' · ') + `\n\n- Newly implemented with their own service in this batch: **${[...svcs.values()].length}** services (${[...svcs.values()].filter((s) => s.status === 'built').length} complete, ${[...svcs.values()].filter((s) => s.status !== 'built').length} partial).\n- Mapped to existing Batch 4 work (no re-implementation): **${mappedExisting}**.\n- Every row is in \`BATCH5_FEATURE_REGISTER.csv\` with files, routes, tables, dependencies, acceptance criteria and evidence.\n\n`;
for (const [a, rs] of Object.entries(byArea)) {
  md += `## ${a}  (${rs.map((r) => r.status).filter((s, i, arr) => arr.indexOf(s) === i).map((s) => `${icon[s]} ${rs.filter((r) => r.status === s).length}`).join(' · ')})\n\n| | Code | Feature | Status | Mapped to / notes |\n|---|---|---|---|---|\n`;
  for (const r of rs) md += `| ${icon[r.status]} | ${r.feature_code.replace('PRO-B5-', '')} | ${r.feature_name} | ${r.status} | ${[r.batch4_code && `B4: ${r.batch4_code}`, r.notes].filter(Boolean).join(' — ').replace(/\|/g, '/').slice(0, 220)} |\n`;
  md += '\n';
}
fs.writeFileSync(path.join(root, 'BATCH5_FEATURE_REGISTER.md'), md);
fs.writeFileSync(path.join(root, 'BATCH5_FEATURE_REGISTER.json'), JSON.stringify({ summary, newlyImplemented, mappedExisting, services: svcs.size, rows }, null, 1));
console.log(JSON.stringify({ audited: rows.length, ...summary, services: svcs.size, mappedExisting }));
const untested = [...svcs.values()].filter((s) => !(refs.get(s.code) || []).length).map((s) => s.code); console.log('services with no test reference:', untested.join(', ') || 'none');
await ctx.db.close();
