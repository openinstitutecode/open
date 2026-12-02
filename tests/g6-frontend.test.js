import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { boot } from './helpers.js';

const dir = path.resolve('public/app');
const g6 = fs.readdirSync(dir).filter((f) => /^g6-.*\.js$/.test(f));
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const mfa = { amr: ['mfa'] };

/* ───────────── the frontend files ───────────── */
test('G6 pages follow the house rules: no inline style, no innerHTML, no console, no browser storage, no eval', () => {
  assert.ok(g6.length >= 10, `expected at least 10 G6 modules, found ${g6.length}`);
  for (const f of g6) {
    const s = read(f);
    for (const [name, re] of [['inline style', /\.style\b|style=/], ['innerHTML', /innerHTML/], ['console', /console\./], ['storage', /localStorage|sessionStorage/], ['eval', /\beval\(|new Function\(/]]) {
      assert.equal(re.test(s), false, `${f} uses ${name}`);
    }
  }
});

test('G6 modules import only names that exist, from files that exist', () => {
  const exportsOf = (file, seen = new Set()) => {
    if (seen.has(file)) return new Set();
    seen.add(file);
    const s = fs.readFileSync(file, 'utf8');
    const out = new Set([...s.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));
    for (const m of s.matchAll(/export\s*\{([^}]*)\}/g)) for (const p of m[1].split(',')) if (p.trim()) out.add(p.trim().split(/\s+as\s+/).pop());
    for (const m of s.matchAll(/export\s*\*\s*from\s*'([^']+)'/g)) for (const n of exportsOf(path.resolve(path.dirname(file), m[1]), seen)) out.add(n);
    return out;
  };
  for (const f of g6) {
    const s = read(f);
    for (const m of s.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g)) {
      const target = path.resolve(dir, m[2]);
      assert.ok(fs.existsSync(target), `${f} imports a missing file ${m[2]}`);
      const have = exportsOf(target);
      for (const n of m[1].split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) assert.ok(have.has(n), `${f} imports ${n}, which ${m[2]} does not export`);
    }
    for (const m of s.matchAll(/import\s+'([^']+)'/g)) assert.ok(fs.existsSync(path.resolve(dir, m[1])), `${f} imports a missing file ${m[1]}`);
  }
});

test('every G6 screen module is loaded by the administrator entry, and the entry is wired into the boot loader', () => {
  const entry = read('g6-admin.js');
  for (const f of g6.filter((x) => !['g6-admin.js', 'g6-kit.js'].includes(x))) assert.ok(entry.includes(`'./${f}'`), `${f} is not imported by g6-admin.js`);
  assert.match(read('g1-boot.js'), /g6-admin\.js/);
  assert.ok(fs.existsSync(path.join(dir, 'g6-admin.css')));
});

test('G6 routes replace pages that already exist, and each says which; codes are unique', () => {
  const codes = new Map();
  let count = 0;
  for (const f of g6) {
    const s = read(f);
    for (const m of s.matchAll(/route\('([^']+)',\s*\{([\s\S]*?)\n\}\);/g)) {
      count += 1;
      const isNew = m[1].startsWith('/planning/'); // the planning screens are new features, not replacements
      if (!isNew) assert.match(m[2], /replaces:\s*true/, `${f}: ${m[1]} does not say it replaces a generated page`);
      const code = /code:\s*'([^']+)'/.exec(m[2])?.[1];
      assert.ok(code, `${f}: ${m[1]} has no feature code`);
      assert.equal(codes.has(code), false, `${code} is used twice`);
      codes.set(code, m[1]);
    }
  }
  assert.ok(count >= 15, `expected at least 15 G6 routes, found ${count}`);
  // a G6 code is never one that a G5 page already carries for a different path
  const g5codes = new Map();
  for (const f of fs.readdirSync(dir).filter((x) => /^g5-.*\.js$/.test(x))) for (const m of read(f).matchAll(/route\('([^']+)',\s*\{([\s\S]*?)\n\}\);/g)) { const c = /code:\s*'([^']+)'/.exec(m[2])?.[1]; if (c) g5codes.set(c, m[1]); }
  // FE-OPS-010 is deliberately shared: G5's AI models page and G6's AI controls page are two halves of the one feature (see the top of g5-ai.js).
  const sharedOnPurpose = new Set(['FE-OPS-010']);
  for (const [c, p] of codes) assert.ok(sharedOnPurpose.has(c) || !g5codes.has(c) || g5codes.get(c) === p, `${c} is used by ${p} (G6) and ${g5codes.get(c)} (G5)`);
  // every replaced path is a generated page from the earlier batches
  const generated = ['g1-ops-platform.js', 'g1-ops-integration.js', 'g1-ops-diagnostics.js', 'g1-ops-more.js'].map(read).join('\n');
  for (const p of codes.values()) assert.ok(p.startsWith('/planning/') || generated.includes(`'${p}'`), `${p} is not a generated page (nothing to replace)`);
});

test('the dangerous requests G6 sends carry the fields the services read (regressions found in the generated pages)', () => {
  const slo = read('g6-slo.js');
  assert.match(slo, /min: 50, max: 100/, 'a service-level target is a percentage from 50 to 100, not a fraction');
  assert.doesNotMatch(slo, /step: 0\.001/);
  const sessions = read('g6-database.js');
  assert.match(sessions, /dryRun: false/, 'ending expired sessions must send dryRun: false; the server treats an empty body as a rehearsal');
  assert.match(sessions, /dryRun: true/, 'the preview must be a dry run');
  const oncall = read('g6-oncall.js');
  for (const k of ['person', 'contact', 'startsAt', 'endsAt']) assert.match(oncall, new RegExp(`${k}`), `on-call shifts need ${k}`);
  assert.doesNotMatch(oncall, /userRef/, 'the generated on-call form sent userRef, which the server does not read');
  const drift = read('g6-ai.js');
  assert.match(drift, /fromIso/);
  assert.match(drift, /toIso/);
  assert.doesNotMatch(drift, /metric:/, 'a drift baseline is built from a window of dates, not a metric and value');
  assert.match(read('g6-portal.js'), /interactions/, 'a contract check needs interactions');
});

test('dialogs use inDialog, not perform, so a failed save stays open and says why', () => {
  for (const f of g6) {
    const s = read(f);
    for (const m of s.matchAll(/onSubmit:\s*async\s*\([^)]*\)\s*=>\s*\{([\s\S]*?)\n\s*\},?\n\s*\}\);/g)) {
      assert.doesNotMatch(m[1], /\bawait perform\(/, `${f}: a dialog onSubmit calls perform(), which hides the failure and lets the dialog close as if it worked`);
    }
  }
});

/* ───────────── the logic inside the screens ───────────── */
async function load(file) {
  const src = read(file);
  assert.ok(src.length);
  return src;
}

test('line and word comparison: unchanged text is plain, additions and removals are marked, nothing is lost', async () => {
  const src = await load('g6-messages.js');
  const fn = (name) => {
    const m = new RegExp(`export function ${name}\\([\\s\\S]*?\\n\\}\\n`).exec(src);
    assert.ok(m, `${name} is missing`);
    return new Function(`${m[0].replace('export ', '')}; return ${name};`)();
  };
  const wordDiff = fn('wordDiff');
  const lineDiff = fn('lineDiff');
  const d = wordDiff('Your exam starts at nine', 'Your exam starts at ten sharp');
  assert.equal(d.filter((p) => p.kind === 'del').map((p) => p.text).join(''), 'nine');
  assert.ok(d.filter((p) => p.kind === 'add').map((p) => p.text).join('').includes('ten'));
  assert.equal(d.filter((p) => p.kind !== 'add').map((p) => p.text).join(''), 'Your exam starts at nine', 'the old text can be rebuilt from same + removed');
  assert.equal(d.filter((p) => p.kind !== 'del').map((p) => p.text).join(''), 'Your exam starts at ten sharp', 'the new text can be rebuilt from same + added');
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nc\nd').map((r) => r.kind + ':' + r.text), ['same:a', 'del:b', 'same:c', 'add:d']);
  assert.ok(wordDiff('same', 'same').every((p) => p.kind === 'same'));
});

test('placeholders: found, deduplicated, and filled with sample values', async () => {
  const src = await load('g6-messages.js');
  const grab = (re) => re.exec(src)[0];
  const code = `const PLACEHOLDERS = { examId: { label: 'Exam', sample: 'MMEN422' } }; ${grab(/const TOKEN = [^\n]+/)}; ${grab(/export const tokensIn = [^\n]+/).replace('export ', '')}; ${grab(/export const fillSample = [^\n]+/).replace('export ', '')}; return { tokensIn, fillSample };`;
  const { tokensIn, fillSample } = new Function(code)();
  assert.deepEqual(tokensIn('Hi {{examId}} and {{ examId }} and {{nonsense}}'), ['examId', 'nonsense']);
  assert.equal(fillSample('Exam {{examId}}, {{other}}'), 'Exam MMEN422, [other]');
  assert.equal(fillSample('Exam {{examId}}', { examId: 'X1' }), 'Exam X1');
});

test('message-shape field lines: one field per line, type and “required” checked, nothing silently dropped', async () => {
  const src = await load('g6-portal.js');
  const m = /const FIELD_TYPES[^\n]+\n[\s\S]*?export function parseFields[\s\S]*?\n\}\n/.exec(src);
  assert.ok(m);
  const parseFields = new Function(`${m[0].replace('export ', '').replace(/const SAMPLE_FIELDS[^\n]+\n/, '')}; return parseFields;`)();
  assert.deepEqual(parseFields('examId string required\nreceipt string\nattempts integer'), { fields: { examId: { type: 'string', required: true }, receipt: { type: 'string', required: false }, attempts: { type: 'integer', required: false } } });
  assert.throws(() => parseFields(''), /at least one field/);
  assert.throws(() => parseFields('a text'), /must be one of/);
  assert.throws(() => parseFields('a string optional'), /only write “required”/);
  assert.throws(() => parseFields('a string\na number'), /written twice/);
  assert.throws(() => parseFields('1bad string'), /not a usable field name/);
  assert.throws(() => parseFields('a string required extra'), /something extra/);
});

test('route requirements and areas are put in plain words', async () => {
  const src = await load('g6-api.js');
  const grab = (re) => re.exec(src)[0];
  const words = "const words = (v) => String(v).replace(/[_.-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());";
  const code = `${words} ${grab(/export function requirementWords[\s\S]*?\n\}\n/).replace('export ', '')} ${grab(/const AREA_BY_FIRST = \{[\s\S]*?\n\};/)} ${grab(/export function areaOf[\s\S]*?\n\}\n/).replace('export ', '')} return { requirementWords, areaOf };`;
  const { requirementWords, areaOf } = new Function(code)();
  assert.equal(requirementWords('public'), 'Anyone can call it');
  assert.equal(requirementWords('self'), 'Only for the signed-in person’s own record');
  assert.equal(requirementWords('any authenticated role'), 'Any signed-in person');
  assert.match(requirementWords('session action:send_events'), /candidate during an exam/);
  assert.match(requirementWords('ops.manage'), /permission/);
  assert.equal(areaOf('/v1/admin/b6/logs'), 'Administration');
  assert.equal(areaOf('/v1/g3/desk/sessions'), 'Invigilator and supervisor desk');
  assert.equal(areaOf('/v1/unknown/x'), 'Other');
});

/* ───────────── the backend this batch added or fixed ───────────── */
test('G6 read routes: sessions, notifications, template versions, thresholds, build records, runbook runs, cases', async (x) => {
  const t = await boot();
  x.after(t.close);
  const admin = t.jwt('adm1', 'admin', mfa);
  const get = (p) => t.api('GET', p, { token: admin });

  await t.ctx.svc.b5NotifTemplates.ensureDefaults();
  const tpl = await get('/v1/admin/notification-templates');
  assert.equal(tpl.status, 200);
  const first = tpl.body.templates[0];
  const ver = await get(`/v1/admin/notification-templates/${first.code}/versions/${first.latestVersion}?locale=${first.locale}`);
  assert.equal(ver.status, 200);
  assert.ok(ver.body.template.subject && ver.body.template.body, 'the wording comes back inside "template", because a top-level "body" would be taken for the whole response');
  assert.equal((await get(`/v1/admin/notification-templates/${first.code}/versions/99?locale=${first.locale}`)).status, 404);

  const ses = await get('/v1/admin/sessions');
  assert.equal(ses.status, 200);
  assert.ok(Array.isArray(ses.body.items) && typeof ses.body.counts === 'object');
  assert.equal((await get('/v1/admin/sessions?state=active')).status, 200);
  assert.equal((await get('/v1/admin/sessions?state=nonsense')).status, 400);

  const n = await get('/v1/admin/notifications?limit=5');
  assert.equal(n.status, 200);
  assert.ok(Array.isArray(n.body.items));

  const th = await get('/v1/admin/thresholds');
  assert.equal(th.status, 200);
  assert.ok(Array.isArray(th.body.rules));

  const bm = await get('/v1/admin/b6/build-manifests');
  assert.equal(bm.status, 200);
  assert.ok(Array.isArray(bm.body.manifests));

  const runs = await get('/v1/admin/b7/runbook-runs');
  assert.equal(runs.status, 200);
  assert.equal((await get('/v1/admin/b7/runbook-runs/nope')).status, 404);

  const cases = await get('/v1/admin/b7/integration/incidents');
  assert.equal(cases.status, 200);
  assert.ok(Array.isArray(cases.body.items));

  // a candidate may not read any of them
  const cand = t.jwt('S1', 'candidate');
  for (const p of ['/v1/admin/sessions', '/v1/admin/notifications', '/v1/admin/thresholds', '/v1/admin/b6/build-manifests', '/v1/admin/b7/runbook-runs']) assert.equal((await t.api('GET', p, { token: cand })).status, 403, p);
});

test('kill switches list every ability that can be switched, with its state', async (x) => {
  const t = await boot();
  x.after(t.close);
  const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('GET', '/v1/admin/ai/kill-switches', { token: admin });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.abilities, ['all', 'face_presence', 'face_count', 'head_pose', 'obstruction']);
});

test('a retirement mark on an API route can be withdrawn, and withdrawing an unmarked route is a 404', async (x) => {
  const t = await boot();
  x.after(t.close);
  const admin = t.jwt('adm1', 'admin', mfa);
  const route = 'GET /v1/admin/b6/logs';
  const set = await t.api('POST', '/v1/admin/api/deprecations', { token: admin, body: { route, since: new Date().toISOString(), successor: '/v1/admin/b6/diagnostics' } });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal((await t.api('GET', '/v1/admin/api/deprecations', { token: admin })).body.deprecated.length, 1);
  const del = await t.api('DELETE', `/v1/admin/api/deprecations?route=${encodeURIComponent(route)}`, { token: admin });
  assert.equal(del.status, 200);
  assert.equal((await t.api('GET', '/v1/admin/api/deprecations', { token: admin })).body.deprecated.length, 0);
  assert.equal((await t.api('DELETE', `/v1/admin/api/deprecations?route=${encodeURIComponent(route)}`, { token: admin })).status, 404);
});

test('service owners: unassigned names refused with the real reason; a stale version is refused; a fresh one is accepted', async (x) => {
  const t = await boot();
  x.after(t.close);
  const admin = t.jwt('adm1', 'admin', mfa);
  await t.api('POST', '/v1/admin/services/sync', { token: admin });
  const svc = (await t.api('GET', '/v1/admin/services', { token: admin })).body.services[0];
  const ver = await t.api('GET', `/v1/admin/b6/versions/service_ownership/${svc.id}`, { token: admin });
  const put = (body, etag) => t.api('PUT', `/v1/admin/services/${svc.id}/ownership`, { token: admin, body, headers: etag ? { 'if-match': etag } : {} });
  const comma = await put({ owner: 'Platform team', escalation: 'Duty phone, Nairobi' }, ver.body.etag);
  assert.equal(comma.status, 400);
  assert.match(comma.body.error.message, /no commas/, 'the message names the actual rule instead of saying the contact is required');
  assert.match((await put({ owner: 'UNASSIGNED', escalation: 'Duty phone' }, ver.body.etag)).body.error.message, /not "UNASSIGNED"/);
  const ok = await put({ owner: 'Platform team', escalation: 'Duty phone Nairobi' }, ver.body.etag);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  const stale = await put({ owner: 'Someone else', escalation: 'Other phone' }, ver.body.etag);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error.code, 'stale_version');
});

test('on-call cover says which parts it checked, so a part that is not checked is not shown as covered', async (x) => {
  const t = await boot();
  x.after(t.close);
  const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('GET', '/v1/admin/b7/oncall', { token: admin });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.gaps.checkedUnits));
  assert.equal(r.body.gaps.checkedUnits.includes('database'), false);
  assert.ok(r.body.roster.some((u) => u.unit === 'database'), 'the roster still lists the part, so the screen can say it is not checked');
});

test('service levels: a promise with no data still reports its target, so the screen can show and change it', async (x) => {
  const t = await boot();
  x.after(t.close);
  const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('GET', '/v1/admin/b7/slos', { token: admin });
  assert.equal(r.status, 200);
  const nodata = r.body.objectives.filter((o) => o.status === 'no_data');
  assert.ok(nodata.length);
  for (const o of nodata) assert.equal(typeof o.target, 'number', `${o.sli} has no target`);
  const bad = await t.api('PUT', '/v1/admin/b7/slos/availability', { token: admin, body: { target: 0, windowDays: 30 } });
  assert.equal(bad.status, 400);
});

test('the web app files have their own rate class, wide enough for one page load from one address', async (x) => {
  const { CLASSES } = await import('../src/services/security/PRO-SEC-007.rate-limit.js');
  const files = fs.readdirSync(dir).length;
  assert.ok(CLASSES.static.capacity >= files * 2, `a page load fetches up to ${files} files; the burst is ${CLASSES.static.capacity}`);
  assert.ok(CLASSES.static.capacity > CLASSES.signalling.capacity);
  assert.match(fs.readFileSync('src/api/routes.js', 'utf8'), /'\/app\/:file', \{ auth: 'public', rate: 'static' \}/);
  const t = await boot();
  x.after(t.close);
  let refused = 0;
  for (let i = 0; i < 200; i += 1) if ((await t.api('GET', '/app/g1-core.js')).status === 429) refused += 1;
  assert.equal(refused, 0, 'two hundred requests for app files from one address must not be refused');
});

test('migration 014 adds the indexes the index check asked for, and the index check then passes', async (x) => {
  const sql = fs.readFileSync('migrations/014_g6_indexes.sql', 'utf8');
  const down = fs.readFileSync('migrations/014_g6_indexes.down.sql', 'utf8');
  const created = [...sql.matchAll(/CREATE INDEX IF NOT EXISTS (\w+)/g)].map((m) => m[1]);
  assert.equal(created.length, 16);
  assert.deepEqual([...down.matchAll(/DROP INDEX IF EXISTS (\w+)/g)].map((m) => m[1]), created);
  assert.equal(sql.split('\n').filter((l) => l.startsWith('--')).some((l) => l.includes(';')), false, 'a ";" inside a comment breaks statement splitting');
  const t = await boot();
  x.after(t.close);
  const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('GET', '/v1/admin/db/indexes', { token: admin });
  assert.equal(r.body.ok, true, JSON.stringify(r.body.findings));
});
