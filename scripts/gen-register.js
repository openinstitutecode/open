/**
 * Generates the feature register from (1) the master-prompt feature list, (2) the status each service declares about itself and
 * (3) the automated tests. A service may claim "built" but the register only shows green when at least one test references its code;
 * otherwise it is shown yellow ("built, untested") so the register cannot overstate.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSqliteDb } from '../src/kernel/db.js';
import { createContext } from '../src/kernel/context.js';
import { loadConfig } from '../src/services/security/PRO-SEC-009.secrets.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AREA = { CORE: 'Core architecture and policy', SEB: 'Safe Exam Browser lockdown', CAM: 'Webcam', '2CAM': 'Secondary camera', AUD: 'Audio', SCR: 'Screen capture', INT: 'Integrity and anti-tamper', ID: 'Identity verification', AI: 'AI-assisted analysis', LIVE: 'Live invigilation', SES: 'Session management', EVD: 'Evidence', RUL: 'Rules, incidents and appeals', ACC: 'Accessibility and low bandwidth', SEC: 'Security and privacy', INTG: 'Integration', ADM: 'Administration and reporting', QA: 'Quality assurance' };

// 1. master list
const master = [];
for (const line of fs.readFileSync(path.join(root, 'docs/master-prompt.txt'), 'utf8').split('\n')) {
  const m = /^- (PRO-([A-Z0-9]+)-(\d{3})) — ([^:]+):\s*(.*)$/.exec(line);
  if (m) master.push({ code: m[1], area: m[2], name: m[4].trim(), desc: m[5].trim() });
}

// 2. test references
const QA_PARTIAL = {
  'PRO-QA-009': 'Automated authorisation, token-forgery, replay, injection and oversize tests over every route; no external penetration test has been done (commission one before high-stakes use).',
  'PRO-QA-010': 'Restart on the same database, loss of the whole evidence volume with a verified restore, and crash-safe uploads are tested. A PostgreSQL restore drill was NOT run (no PostgreSQL in the build environment); rehearse scripts/backup.sh and a restore once on your server before this is closed.',
};
const refs = new Map();
const testDir = path.join(root, 'tests');
const testFiles = [...fs.readdirSync(testDir).filter((n) => n.endsWith('.test.js')), ...(fs.existsSync(path.join(testDir, 'e2e')) ? fs.readdirSync(path.join(testDir, 'e2e')).filter((n) => n.endsWith('.test.js')).map((n) => 'e2e/' + n) : [])];
for (const f of testFiles) {
  const text = fs.readFileSync(path.join(testDir, f), 'utf8');
  const re = /(?<!B5-)(?:PRO-)?(2CAM|[A-Z][A-Z0-9]*)-(\d{3})((?:\s*(?:,|\.\.)\s*\d{3})*)/g;
  let m;
  while ((m = re.exec(text))) {
    const area = m[1]; const nums = [Number(m[2])];
    const tail = [...m[3].matchAll(/(,|\.\.)\s*(\d{3})/g)];
    let prev = Number(m[2]);
    for (const [, sep, n] of tail) { const v = Number(n); if (sep === '..') for (let i = prev + 1; i <= v; i++) nums.push(i); else nums.push(v); prev = v; }
    for (const n of nums) { const code = `PRO-${area}-${String(n).padStart(3, '0')}`; (refs.get(code) || refs.set(code, new Set()).get(code)).add(f); }
  }
}

// 3. services
const dir = fs.mkdtempSync('/tmp/reg-');
const ctx = await createContext({ db: await createSqliteDb(), log: console, config: loadConfig({
  PROCTOR_JWT_SECRET: 'x'.repeat(40), PROCTOR_TOKEN_SECRET: 'y'.repeat(40), PROCTOR_WEBHOOK_SECRET: 'z'.repeat(40),
  PROCTOR_KEYS: JSON.stringify({ k1: Buffer.alloc(32, 1).toString('base64') }), PROCTOR_ACTIVE_KEY: 'k1', PROCTOR_EVIDENCE_DIR: dir }) });
const svcByCode = new Map(ctx.registry.map((s) => [s.code, s]));

const rows = master.map((m) => {
  const s = svcByCode.get(m.code);
  let status = 'unbuilt', note = '', file = '', tests = [...(refs.get(m.code) || [])];
  if (s) {
    file = s.file; status = s.status === 'built' ? 'built' : s.status === 'blackbox' ? 'blackbox' : 'partial'; note = s.limitations || '';
    if (status === 'built' && !tests.length) { status = 'partial'; note = 'Implemented, but no automated test references this feature yet, so it is not shown as complete.'; }
  }
  // QA codes are quality activities, not runtime services: they count only when real automated tests reference them (and only as far as the note says).
  if (m.code.startsWith('PRO-QA-') && !file && tests.length) { status = QA_PARTIAL[m.code] ? 'partial' : 'built'; note = QA_PARTIAL[m.code] || `Automated test suite: ${tests.join(', ')}`; file = tests[0]; }
  return { ...m, status, note, file, tests };
});
const extra = ctx.registry.filter((s) => !master.some((m) => m.code === s.code)).map((s) => s.code);

const count = (st) => rows.filter((r) => r.status === st).length;
const summary = { total: rows.length, built: count('built'), blackbox: count('blackbox'), partial: count('partial'), unbuilt: count('unbuilt'), services: ctx.registry.filter((s) => !s.code.startsWith('PRO-B5-')).length };
const box = { built: '✅', blackbox: '⬛', partial: '🟨', unbuilt: '⬜' };

// markdown
let md = `# MEASUR Proctoring — Feature Register (through Batch 3)\n\nLegend: ✅ built and covered by an automated test · ⬛ black box: code written and wired, but the part that needs a real browser/camera/SEB/media server/model has NOT been run (the note says exactly what) · 🟨 partial (limitation stated) · ⬜ not built\n\n`;
md += `**${summary.total} features in the master prompt — ✅ ${summary.built} built · ⬛ ${summary.blackbox} black box · 🟨 ${summary.partial} partial · ⬜ ${summary.unbuilt} not built.** ${summary.services} dedicated services exist.\n\n`;
md += `Generated by \`npm run register\`. A service that declares itself built is only shown green if a test references its code.\n\n`;
for (const area of Object.keys(AREA)) {
  const rs = rows.filter((r) => r.area === area); if (!rs.length) continue;
  const b = rs.filter((r) => r.status === 'built').length, p = rs.filter((r) => r.status === 'partial').length, k = rs.filter((r) => r.status === 'blackbox').length;
  md += `## ${area} — ${AREA[area]}  (✅ ${b} · ⬛ ${k} · 🟨 ${p} · ⬜ ${rs.length - b - p - k})\n\n| | Code | Feature | Service | Notes |\n|---|---|---|---|---|\n`;
  for (const r of rs) md += `| ${box[r.status]} | ${r.code} | ${r.name} | ${r.file ? '`' + r.file + '`' : ''} | ${(r.note || '').replace(/\|/g, '/').replace(/\n/g, ' ')} |\n`;
  md += '\n';
}
if (extra.length) md += `Services outside the master list: ${extra.join(', ')}\n`;
fs.writeFileSync(path.join(root, 'REGISTER.md'), md);

// html
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let html = `<!doctype html><meta charset="utf-8"><title>MEASUR Proctoring Register</title><style>body{font:14px system-ui;margin:24px;max-width:1200px}table{border-collapse:collapse;width:100%;margin-bottom:24px}td,th{border:1px solid #ccc;padding:4px 8px;vertical-align:top;text-align:left}.b{display:inline-block;width:18px;height:18px;border:1px solid #444;border-radius:3px}.built{background:#2e9e4f}.partial{background:#f2c200}.blackbox{background:#222}.unbuilt{background:#fff}small{color:#555}</style><h1>MEASUR Proctoring — Feature Register (through Batch 3)</h1><p><span class="b built"></span> built &nbsp; <span class="b partial"></span> partial &nbsp; <span class="b unbuilt"></span> not built</p><p><b>${summary.built}</b> built · <b>${summary.partial}</b> partial · <b>${summary.unbuilt}</b> not built, of ${summary.total}.</p>`;
for (const area of Object.keys(AREA)) {
  const rs = rows.filter((r) => r.area === area); if (!rs.length) continue;
  html += `<h2>${area} — ${esc(AREA[area])}</h2><table><tr><th></th><th>Code</th><th>Feature</th><th>Notes</th></tr>`;
  for (const r of rs) html += `<tr><td><span class="b ${r.status}"></span></td><td>${r.code}</td><td>${esc(r.name)}<br><small>${esc(r.file)}</small></td><td><small>${esc(r.note)}</small></td></tr>`;
  html += '</table>';
}
fs.writeFileSync(path.join(root, 'REGISTER.html'), html);
fs.writeFileSync(path.join(root, 'REGISTER.json'), JSON.stringify({ summary, rows }, null, 1));
console.log(JSON.stringify(summary));
const untested = rows.filter((r) => r.file && r.status === 'partial' && r.note.startsWith('Implemented, but')).map((r) => r.code);
console.log('built-but-untested:', untested.length, untested.join(' '));
process.exit(0);
