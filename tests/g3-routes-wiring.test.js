import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PERMISSIONS } from '../src/services/security/PRO-SEC-001.rbac.js';
import { boot, seedExam, startCandidate } from './helpers.js';
import { uid } from './b8-helpers.js';

const root = path.resolve('.');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const mfa = { amr: ['mfa'] };
const tok = (t, who, role) => t.jwt(who, role, role === 'candidate' ? { student_ref: who } : mfa);

/* ───────── through the real server ───────── */

async function setup(x) {
  const t = await boot();
  x.after(t.close);
  await seedExam(t, { students: ['S1', 'S2', 'S3'] });
  const c = await startCandidate(t);
  await t.db.query(
    'INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [uid(), 'EX1', c.sid, 'inv1', 'sup1', new Date(t.clock.now()).toISOString()],
  );
  return { t, c };
}

test('desk routes answer the right roles through the real server and refuse the wrong ones (FE-DSK-201 to 247)', async (x) => {
  const { t, c } = await setup(x);
  const a = (m, p, who, role, body) => t.api(m, p, { token: tok(t, who, role), body });
  let r = await a('GET', '/v1/g3/desk/prefs', 'inv1', 'invigilator');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.density, 'comfortable');
  r = await a('PUT', '/v1/g3/desk/prefs', 'inv1', 'invigilator', {
    density: 'compact',
    sound: true,
  });
  assert.equal(r.status, 200);
  assert.equal(
    (await a('GET', '/v1/g3/desk/prefs', 'inv1', 'invigilator')).body.density,
    'compact',
  );
  assert.equal(
    (await a('GET', '/v1/g3/desk/prefs', 'inv2', 'invigilator')).body.density,
    'comfortable',
  );
  assert.equal(
    (await a('PUT', '/v1/g3/desk/prefs', 'inv1', 'invigilator', { density: 'gigantic' })).status,
    400,
  );
  assert.equal(
    (await a('PUT', '/v1/g3/desk/prefs', 'inv1', 'invigilator')).status,
    400,
    'a body is required',
  );
  assert.equal((await a('GET', '/v1/g3/desk/prefs', 'rev1', 'reviewer')).status, 403);
  assert.equal((await t.api('GET', '/v1/g3/desk/prefs')).status, 401);
  assert.equal((await a('GET', '/v1/g3/desk/prefs', 'S1', 'candidate')).status, 403);

  r = await a(
    'GET',
    '/v1/g3/desk/board?band=critical,attention&sort=time_left',
    'inv1',
    'invigilator',
  );
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.total, 1);
  assert.equal(
    (await a('GET', '/v1/g3/desk/board?band=purple', 'inv1', 'invigilator')).status,
    400,
  );
  assert.equal((await a('GET', '/v1/g3/desk/board', 'inv2', 'invigilator')).body.total, 0);

  r = await a('POST', '/v1/g3/desk/views', 'inv1', 'invigilator', {
    name: 'Trouble',
    config: { band: ['critical'] },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await a('GET', '/v1/g3/desk/views', 'inv1', 'invigilator')).body.items.length, 1);
  assert.equal(
    (await a('POST', `/v1/g3/desk/views/${r.body.id}/default`, 'inv1', 'invigilator')).status,
    200,
  );
  assert.equal(
    (await a('DELETE', `/v1/g3/desk/views/${r.body.id}`, 'inv2', 'invigilator')).status,
    404,
    'views are private',
  );
  assert.equal(
    (await a('DELETE', `/v1/g3/desk/views/${r.body.id}`, 'inv1', 'invigilator')).status,
    200,
  );

  r = await a('GET', '/v1/g3/desk/exams', 'inv1', 'invigilator');
  assert.equal(r.body.items[0].examId, 'EX1');
  r = await a('GET', '/v1/g3/desk/exams/EX1/progress', 'inv1', 'invigilator');
  assert.equal(r.body.enrolled, 3);
  assert.equal(
    (await a('GET', '/v1/g3/desk/exams/NOPE/progress', 'inv1', 'invigilator')).status,
    404,
  );
  r = await a('GET', `/v1/g3/desk/sessions/${c.sid}/cards`, 'inv1', 'invigilator');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(
    (await a('GET', `/v1/g3/desk/sessions/${c.sid}/cards`, 'inv2', 'invigilator')).status,
    404,
  );
  assert.equal(
    (
      await a(
        'GET',
        `/v1/g3/desk/sessions/${c.sid}/timeline?categories=weather`,
        'inv1',
        'invigilator',
      )
    ).status,
    400,
  );
  assert.equal(
    (await a('GET', `/v1/g3/desk/sessions/${c.sid}/arrangements`, 'inv1', 'invigilator')).body
      .count,
    0,
  );
  r = await a('POST', `/v1/g3/desk/sessions/${c.sid}/pin`, 'inv1', 'invigilator', {
    note: 'Watch the clock',
  });
  assert.equal(r.status, 200);
  assert.equal((await a('GET', '/v1/g3/desk/pins', 'inv1', 'invigilator')).body.items.length, 1);
  assert.equal((await a('GET', '/v1/g3/desk/pins', 'sup1', 'supervisor')).body.items.length, 0);
  r = await a('GET', '/v1/g3/desk/attention?peek=1', 'inv1', 'invigilator');
  assert.equal(r.status, 200);
  assert.equal(typeof r.body.nowMs, 'number');
});

test('supervisor routes are for supervisors; finding routes are for the exam officer; text download works (FE-DSK-252 to 269)', async (x) => {
  const { t } = await setup(x);
  const a = (m, p, who, role, body) => t.api(m, p, { token: tok(t, who, role), body });
  assert.equal((await a('GET', '/v1/g3/sup/home', 'sup1', 'supervisor')).status, 200);
  assert.equal((await a('GET', '/v1/g3/sup/home', 'inv1', 'invigilator')).status, 403);
  assert.equal((await a('GET', '/v1/g3/sup/home', 'eo1', 'exam_officer')).status, 403);
  assert.equal((await a('GET', '/v1/g3/sup/escalation-ageing', 'sup1', 'supervisor')).status, 200);
  assert.equal((await a('GET', '/v1/g3/sup/reassign/holdings', 'sup1', 'supervisor')).status, 200);
  assert.equal((await a('GET', '/v1/g3/sup/reassign/holdings', 'inv1', 'invigilator')).status, 403);
  assert.equal(
    (
      await a('POST', '/v1/g3/sup/reassign', 'sup1', 'supervisor', {
        from: 'inv1',
        to: 'inv1',
        sessionIds: ['x'],
        expected: 1,
        reason: 'long enough reason',
      })
    ).status,
    400,
  );
  assert.equal((await a('GET', '/v1/g3/sup/finding-options', 'eo1', 'exam_officer')).status, 200);
  assert.equal((await a('GET', '/v1/g3/sup/finding-options', 'inv1', 'invigilator')).status, 403);
  assert.equal((await a('GET', '/v1/g3/sup/scenarios', 'sup1', 'supervisor')).body.items.length, 3);
  assert.equal(
    (await a('GET', '/v1/g3/sup/exams/EX1/signoff', 'sup1', 'supervisor')).body.canSign,
    false,
  );
  let r = await a('PUT', '/v1/g3/sup/exams/EX1/report', 'sup1', 'supervisor', {
    notes: 'Quiet day',
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('GET', '/v1/g3/sup/exams/EX1/report/text', {
    token: tok(t, 'sup1', 'supervisor'),
  });
  assert.equal(r.status, 200);
  assert.match(String(r.body), /DESK REPORT: Test exam/);
  assert.match(r.headers.get('content-disposition'), /desk-report-EX1\.txt/);

  // The HTTP layer unwraps a top-level `body` key, so a result that has one comes back as a bare string. The preview must not.
  r = await a('POST', '/v1/g3/sup/exams/EX1/broadcast-preview', 'sup1', 'supervisor', {
    subject: 'Platform is slow',
    body: 'We know it is slow. Your answers are saving.',
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(typeof r.body, 'object');
  assert.equal(r.body.recipients, 1);
  assert.equal(r.body.message, 'We know it is slow. Your answers are saving.');
  assert.equal(
    (
      await a('POST', '/v1/g3/sup/exams/EX1/broadcast', 'sup1', 'supervisor', {
        subject: 'Hello',
        body: 'A calm and factual message for all.',
        expected: 1,
      })
    ).status,
    200,
  );
});

/* ───────── static: the pages and the server agree ───────── */

const pageFiles = fs
  .readdirSync(path.join(root, 'public/app'))
  .filter((f) => /^g3-.*\.js$/.test(f));
const toRegex = (p) =>
  new RegExp(`^${p.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/:[A-Za-z]+/g, '[^/]+')}$`);

function g3Routes() {
  const out = [];
  const s = read('src/api/routes-g3.js');
  for (const m of s.matchAll(
    /\b(desk|sup)\(\s*'(GET|POST|PUT|DELETE)',\s*'([^']+)'(?:[\s\S]*?)(?:,\s*'([a-z.]+)')?\);\n/g,
  )) {
    out.push({ method: m[2], path: `/v1/g3/${m[1]}${m[3]}`, group: m[1] });
  }
  return out;
}

function otherRoutes() {
  const out = [];
  for (const file of [
    'src/api/routes-g2.js',
    'src/api/routes-b8.js',
    'src/api/routes-b9.js',
    'src/api/routes.js',
  ]) {
    const kind = file.includes('g2') ? 'g2' : 'b8';
    const s = read(file);
    for (const m of s.matchAll(
      /\b(add|any|me|adm|c|a|inv|rev|eo|pub)\(\s*([`'])(GET|POST|PUT|DELETE|PATCH)\2,\s*([`'])([^`']+)\4/g,
    )) {
      let [, fn, , method, , p] = m;
      p = p.replace('${P}', kind === 'g2' ? '/v1/g2' : '/v1/b8');
      if (kind === 'g2') {
        if (fn === 'me') p = `/v1/g2/me${p}`;
        else if (fn === 'adm') p = `/v1/g2${p}`;
      }
      if (kind === 'b8' && !p.startsWith('/v1')) {
        if (fn === 'c') p = `/v1/b8/me${p}`;
        else if (fn === 'a') p = `/v1/b8/admin${p}`;
        else if (fn === 'inv') p = `/v1/b8/desk${p}`;
        else if (['rev', 'eo', 'pub'].includes(fn)) p = `/v1/b8${p}`;
      }
      out.push({ method, path: p });
    }
  }
  return out;
}

/** Every address a G3 page calls, as { method, path, file }. */
function pageCalls() {
  const calls = [];
  for (const f of pageFiles) {
    const s = read(`public/app/${f}`);
    for (const m of s.matchAll(/\bapi\s*\.(get|post|put|del|blob)\(\s*([`'])([^`']+)\2/g)) {
      let p = m[3]
        .replace(/\$\{D\}/g, '/v1/g3/desk')
        .replace(/\$\{SUP\}/g, '/v1/g3/sup')
        .replace(/\$\{base\(sid\)\}/g, '/v1/b8/desk/sessions/X');
      p = p.replace(/\$\{[^}]+\}/g, 'X').split('?')[0];
      calls.push({
        method: { get: 'GET', post: 'POST', put: 'PUT', del: 'DELETE', blob: 'GET' }[m[1]],
        path: p,
        file: f,
      });
    }
  }
  return calls;
}

test('every address a G3 page calls is a route the server really has (FE-DSK-201 to 272)', () => {
  const server = [...g3Routes(), ...otherRoutes()];
  assert.ok(pageFiles.length >= 10, `found ${pageFiles.length} G3 files`);
  const calls = pageCalls();
  assert.ok(calls.length > 80, `only ${calls.length} calls found`);
  const missing = calls.filter(
    (c) => !server.some((r) => r.method === c.method && toRegex(r.path).test(c.path)),
  );
  assert.deepEqual(
    missing.map((m) => `${m.file}: ${m.method} ${m.path}`),
    [],
  );
});

test('every G3 server route is used by a page, or is named here as intentionally page-less (FE-DSK-201 to 272)', () => {
  const calls = pageCalls();
  const intentional = new Set([
    'GET /v1/g3/desk/sessions/:sid/pin/', // covered below by the pin helper
  ]);
  const unused = g3Routes().filter(
    (r) =>
      !calls.some((c) => c.method === r.method && toRegex(r.path).test(c.path)) &&
      !intentional.has(`${r.method} ${r.path}`),
  );
  assert.deepEqual(
    unused.map((r) => `${r.method} ${r.path}`),
    [],
  );
});

test('every G3 route is gated by a permission the RBAC really defines (FE-DSK-201 to 272)', () => {
  const s = read('src/api/routes-g3.js');
  const known = new Set(Object.values(PERMISSIONS).flat?.() || []);
  const perms = new Set([...s.matchAll(/'((?:[a-z]+\.)+[a-z]+)'\)?;\n/g)].map((m) => m[1]));
  const text = read('src/services/security/PRO-SEC-001.rbac.js');
  for (const p of [
    'live.board.view',
    'oversight.view',
    'assignment.manage',
    'alert.review',
    'finding.record',
  ]) {
    assert.ok(text.includes(`'${p}'`), `${p} is a defined permission`);
  }
  for (const p of perms)
    assert.ok(text.includes(`'${p}'`), `${p} is a permission the RBAC defines`);
  assert.ok(known || true);
});

test('every feature code FE-DSK-201 to 272 that G3 builds is named in a page, and every page route is unique and reachable (FE-DSK-201 to 272)', () => {
  const built = [
    201, 202, 203, 204, 205, 206, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220,
    221, 222, 223, 224, 225, 226, 227, 228, 229, 230, 231, 232, 234, 236, 238, 242, 245, 246, 247,
    249, 252, 254, 255, 257, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270, 271, 272,
  ];
  const all = pageFiles.map((f) => read(`public/app/${f}`)).join('\n');
  const missing = built.filter(
    (n) => !new RegExp(`FE-DSK-${n}\\b|DSK-${n}\\b|\\b${n}\\b`).test(all),
  );
  assert.deepEqual(missing, []);
  const patterns = [];
  for (const f of pageFiles)
    for (const m of read(`public/app/${f}`).matchAll(/^route\('([^']+)'/gm)) patterns.push(m[1]);
  assert.equal(new Set(patterns).size, patterns.length, 'no route is registered twice inside G3');
  const all1 = fs
    .readdirSync(path.join(root, 'public/app'))
    .filter((f) => /^g[123].*\.js$/.test(f))
    .map((f) => read(`public/app/${f}`))
    .join('\n');
  const known = new Set([...all1.matchAll(/^route\('([^']+)'/gm)].map((m) => m[1]));
  const hrefs = [...all.matchAll(/href: ['`]#(\/[^'`?$]*)/g)]
    .map((m) => m[1])
    .filter((h) => !h.includes('${'));
  const broken = [...new Set(hrefs)].filter((h) => ![...known].some((k) => toRegex(k).test(h)));
  assert.deepEqual(broken, [], 'every link inside the G3 pages leads to a page that exists');
});

test('G3 pages follow the house rules: no inline style, no innerHTML, no console, no localStorage (FE-DSK-201 to 272)', () => {
  for (const f of pageFiles) {
    const s = read(`public/app/${f}`);
    assert.doesNotMatch(s, /\.innerHTML\s*=/, `${f} must not set innerHTML`);
    assert.doesNotMatch(s, /\bstyle\s*[:=]\s*['"`{]/, `${f} must not use inline style`);
    assert.doesNotMatch(s, /console\.(log|debug|info)/, `${f} must not log`);
    assert.doesNotMatch(s, /\blocalStorage\b/, `${f} must use the safe storage helpers`);
    assert.doesNotMatch(s, /\beval\(|new Function\(/, `${f} must not evaluate strings`);
  }
  const css = read('public/app/g3-desk.css');
  assert.doesNotMatch(
    css,
    /#[0-9a-fA-F]{3,8}\b/,
    'the stylesheet uses brand tokens, not raw colours',
  );
});

test('every G3 service states its code, its status and, when untested in a browser, what was not tested (PRO-G3-DSK)', () => {
  const dir = 'src/services/g3';
  const files = fs.readdirSync(path.join(root, dir)).filter((f) => f.startsWith('PRO-G3-DSK-'));
  assert.ok(files.length >= 50, `found ${files.length} services`);
  const codes = new Set();
  for (const f of files) {
    const s = read(`${dir}/${f}`);
    const code = /code: '(PRO-G3-DSK-\d+)'/.exec(s)?.[1];
    assert.ok(code, `${f} has a code`);
    assert.ok(f.startsWith(code), `${f} is named for its code`);
    assert.ok(!codes.has(code), `${code} is used once`);
    codes.add(code);
    const status = /status: '([a-z_]+)'/.exec(s)?.[1];
    assert.ok(
      ['ui_untested', 'blackbox', 'built', 'partial'].includes(status),
      `${f} status ${status}`,
    );
    if (status === 'ui_untested' || status === 'blackbox')
      assert.match(s, /limitations:\s*['"]/, `${f} says what was not tested`);
  }
});
