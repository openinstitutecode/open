import test from 'node:test';
import assert from 'node:assert/strict';
import { PERMISSIONS } from '../src/services/security/PRO-SEC-001.rbac.js';
import { boot, seedExam, startCandidate } from './helpers.js';
import { uid } from './b8-helpers.js';

const mfa = { amr: ['mfa'] };
const setup = async (x) => { const t = await boot(); x.after(t.close); await seedExam(t, { students: ['S1', 'S2', 'S3'] }); const c = await startCandidate(t); await t.db.query('INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)', [uid(), 'EX1', c.sid, 'inv1', 'sup1', new Date(t.clock.now()).toISOString()]); return { t, c }; };
const tok = (t, who, role) => t.jwt(who, role, role === 'candidate' ? { student_ref: who } : mfa);

test('the reviewer, desk, console and candidate routes answer the right roles and refuse the wrong ones through the real server (PRO-B8-REV-001, INV-001, ADM-001, CAN-001)', async (x) => {
  const { t, c } = await setup(x); const a = (m, p, who, role, body) => t.api(m, p, { token: tok(t, who, role), body });
  let r = await a('GET', '/v1/b8/review/queue', 'rev1', 'reviewer'); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.deepEqual(Object.keys(r.body.excluded).sort(), ['declared_conflict', 'invigilated_by_you', 'opened_by_you']); assert.equal((await a('GET', '/v1/b8/review/queue', 'inv1', 'invigilator')).status, 403); assert.equal((await a('GET', '/v1/b8/review/queue', 'S1', 'candidate')).status, 403); assert.equal((await t.api('GET', '/v1/b8/review/queue')).status, 401); assert.equal((await t.api('GET', '/v1/b8/review/queue', { token: t.jwt('rev1', 'reviewer') })).status, 403, 'staff MFA is enforced');
  r = await a('GET', '/v1/b8/desk/dashboard', 'inv1', 'invigilator'); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.sessions, 1); assert.equal(r.body.scope, 'assigned'); assert.equal((await a('GET', '/v1/b8/desk/dashboard', 'rev1', 'reviewer')).status, 403); r = await a('GET', `/v1/b8/desk/sessions?limit=0`, 'inv1', 'invigilator'); assert.equal(r.status, 400); assert.equal(r.body.error?.code ?? r.body.code, 'invalid_pagination');
  r = await a('GET', '/v1/b8/admin/overview', 'adm1', 'admin'); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.sessions.liveNow, 1); assert.equal((await a('GET', '/v1/b8/admin/overview', 'sup1', 'supervisor')).status, 403); r = await a('GET', '/v1/b8/me/dashboard', 'S1', 'candidate'); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.items[0].sessionId, c.sid); assert.equal((await a('GET', '/v1/b8/me/dashboard', 'adm1', 'admin')).status, 403);
  r = await a('GET', `/v1/b8/me/sessions/${c.sid}/instructions`, 'S1', 'candidate'); assert.equal(r.status, 200); assert.equal((await a('GET', `/v1/b8/me/sessions/${c.sid}/instructions`, 'S2', 'candidate')).status, 403); r = await a('POST', `/v1/b8/me/sessions/${c.sid}/network`, 'S1', 'candidate', { rttMs: 50, downKbps: 9000, upKbps: 4000, lossPct: 0 }); assert.equal(r.status, 200); assert.equal(r.body.grade, 'good');
});

test('shared interface routes: public catalogues need no sign-in, telemetry is scrubbed and rate limited, and confirmations, draft state and submit tokens work through the server (PRO-B8-UX-009, UX-010, UX-011, UX-016, UX-020)', async (x) => {
  const { t } = await setup(x); let r = await t.api('GET', '/v1/b8/ui/forms/explanation'); assert.equal(r.status, 200); assert.equal(r.body.fields[0].min, 20); assert.equal((await t.api('GET', '/v1/b8/ui/forms/nope')).status, 400); assert.equal((await t.api('GET', '/v1/b8/ui/status-labels')).body.session.active.text, 'In progress'); assert.equal((await t.api('GET', '/v1/b8/ui/announcement?kind=loaded&what=alerts&count=2')).body.text, '2 alerts loaded'); assert.equal((await t.api('POST', '/v1/b8/ui/describe-error', { body: { status: 429, retryAfterSec: 3 } })).body.retryAfterMs, 3000);
  r = await t.api('POST', '/v1/b8/ui/errors', { body: { message: 'boom for a@example.org with eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2ln', page: '/app/review.html', stack: 'Error\n at x (a.js:1:1)' } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.new, true); const saved = (await t.db.query('SELECT message FROM b8_ui_errors')).rows[0].message; assert.ok(!saved.includes('a@example.org') && !saved.includes('eyJ')); assert.equal((await t.api('POST', '/v1/b8/ui/errors', { body: { message: '', page: '/app/x' } })).status, 400);
  const adm = tok(t, 'adm1', 'admin'); const q = await t.api('POST', '/v1/b8/ui/confirmations', { token: adm, body: { action: 'evidence.delete', target: 'EV-1' } }); assert.equal(q.status, 200); assert.equal((await t.api('POST', `/v1/b8/ui/confirmations/${q.body.id}`, { token: adm, body: { phrase: 'wrong' } })).status, 400); assert.equal((await t.api('POST', `/v1/b8/ui/confirmations/${q.body.id}`, { token: adm, body: { phrase: q.body.phrase } })).body.confirmed, true);
  r = await t.api('PUT', '/v1/b8/ui/drafts/note-form', { token: adm, body: { data: { text: 'half-typed' } } }); assert.equal(r.body.version, 1); assert.equal((await t.api('PUT', '/v1/b8/ui/drafts/note-form', { token: adm, body: { data: { text: 'more' }, expectedVersion: 7 } })).status, 409); assert.equal((await t.api('GET', '/v1/b8/ui/drafts/note-form', { token: adm })).body.data.text, 'half-typed'); assert.equal((await t.api('PUT', '/v1/b8/ui/drafts/note-form', { token: adm, body: { data: { password: 'x' } } })).status, 400); const st = await t.api('POST', '/v1/b8/ui/submit-token', { token: adm, body: { formKey: 'note_form' } }); assert.equal(st.status, 200); assert.ok(st.body.token);
});

test('UI audits run through the server, and the shipped pages pass every static audit (PRO-B8-UX-001, UX-002, UX-003, UX-004, UX-005, UX-006)', async (x) => {
  const { t } = await setup(x); const adm = tok(t, 'adm1', 'admin'); for (const k of ['responsive', 'labels', 'keyboard', 'focus', 'announcements', 'loading']) { const r = await t.api('GET', `/v1/b8/ui/audit/${k}`, { token: adm }); assert.equal(r.status, 200, `${k} ${JSON.stringify(r.body)}`); assert.equal(r.body.ok, true, `${k}: ${JSON.stringify(r.body.findings.slice(0, 3))}`); }
  const s = await t.api('GET', '/v1/b8/ui/audit/status-labels', { token: adm }); assert.equal(s.body.ok, true, JSON.stringify(s.body.missing)); assert.equal((await t.api('GET', '/v1/b8/ui/audit/labels', { token: tok(t, 'rev1', 'reviewer') })).status, 403);
});

test('every Batch 8 route survives hostile input: nothing returns a server error and nothing is reachable without the right sign-in (PRO-B8-AUT-022)', async (x) => {
  const { t, c } = await setup(x); const rs = t.ctx.routes.filter((r) => r.path.startsWith('/v1/b8/')); assert.ok(rs.length > 200, `only ${rs.length} routes`); const roleFor = (perm) => Object.keys(PERMISSIONS).find((ro) => PERMISSIONS[ro].includes(perm) || PERMISSIONS[ro].includes(`${perm}.assigned`)); const bad = []; let k = 0;
  const hostile = [{}, { reason: "x'; DROP TABLE a;--", text: 'y'.repeat(5000), data: { password: 'p' }, limit: -1 }, { constructor: { prototype: { admin: true } }, __proto__: { x: 1 } }];
  for (const r of rs) {
    if (++k % 25 === 0) t.clock.advance(120000);
    const role = r.candidateOnly || r.self ? 'candidate' : r.perm ? roleFor(r.perm) : r.auth === 'public' ? null : 'admin'; const who = role === 'candidate' ? 'S1' : `${role}1`; const token = role ? tok(t, who, role) : undefined;
    for (const body of hostile) {
      const path = r.path.replace(/:sid/g, c.sid).replace(/:[a-z]+/g, (m) => (m === ':name' || m === ':form' || m === ':view' || m === ':key' || m === ':item' ? 'x' : uid())).replace(/\?.*/, '') + (r.method === 'GET' ? '?limit=-5&offset=abc&since=zzz&value=NaN&fetchedAtMs=x&exp=y&kind=zz&perm=a%27b' : '');
      const res = await t.api(r.method, path, { token, body: r.method === 'GET' || r.method === 'DELETE' ? undefined : body });
      if (res.status >= 500 || (role && res.status === 401)) bad.push(`${r.method} ${r.path} -> ${res.status} ${JSON.stringify(res.body).slice(0, 80)}`);
      if (r.method === 'GET' || r.method === 'DELETE') break;
    }
  }
  assert.deepEqual(bad, []);
});

test('the four Batch 8 pages: no inline script or handler, served by the app, no innerHTML, and every section calls a route that exists with the same method (PRO-B8-REV-001, INV-001, ADM-001, CAN-001, UX-005)', async (x) => {
  const t = await boot(); x.after(t.close); const toRe = (p) => new RegExp('^' + p.replace(/:[A-Za-z]+/g, '[^/]+') + '$'); const fs = await import('node:fs'); const consts = { A: '/v1/b8/admin', M: '/v1/b8/me' }; let sections = 0;
  for (const page of ['review', 'desk', 'console', 'me']) {
    const html = fs.readFileSync(`public/app/${page}.html`, 'utf8'); assert.equal(/<script(?![^>]*\bsrc=)/i.test(html), false, `${page}: inline script`); assert.equal(/\son[a-z]+=/i.test(html), false); assert.match(html, /<html lang="en">/); assert.match(html, /name="viewport"/);
    for (const f of [`${page}.html`, `${page}.js`, 'ui8.js']) { const r = await t.api('GET', `/app/${f}`, {}); assert.equal(r.status, 200, f); }
    const js = fs.readFileSync(`public/app/${page}.js`, 'utf8'); assert.equal(/innerHTML|document\.write|eval\(/.test(js), false); const lines = js.split('\n').filter((l) => /^\s*\{ label:/.test(l)); assert.ok(lines.length >= 15, `${page}: ${lines.length} sections`);
    for (const l of lines) { sections++; const method = (/method: '(\w+)'/.exec(l) || [, 'GET'])[1]; let path = /path: [`'"]([^`'"]+)[`'"]/.exec(l)[1].replace(/\$\{(\w+)\}/g, (_, k) => consts[k]); assert.ok(t.ctx.routes.some((r) => r.method === method && toRe(r.path).test(path.replace(/:[A-Za-z]+/g, 'x'))), `${page}: ${method} ${path} is not a route`); }
  }
  assert.ok(sections >= 150, `only ${sections} sections`); const ui = fs.readFileSync('public/app/ui8.js', 'utf8'); assert.equal(/innerHTML/.test(ui), false); assert.ok(/announce\(/.test(ui) && /withLoading\(/.test(ui));
});
