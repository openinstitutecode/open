import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boot, seedExam, startCandidate } from './helpers.js';
import { insertEvidence } from '../src/services/b6/_scenario.js';

const mfa = { amr: ['mfa'] };
const P = (u = 'adm1', role = 'admin') => ({ userRef: u, roles: [role], inst: 'measur', mfa: true });
const rig = async (x, over) => { const t = await boot(over); x.after(t.close); return { t, S: t.ctx.svc, adm: t.jwt('adm1', 'admin', mfa) }; };
const tmp = (files) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'b6-fx-')); for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); } return d; };

test('SSRF guard: only approved hosts, never private or metadata addresses, no credentials, no redirects followed (PRO-B6-SEC-005)', async (x) => {
  const { t, S } = await rig(x); Object.assign(t.ctx.config.channels, { smsUrl: 'https://sms.vendor.example/send', contactUrl: 'https://portal.measur.example/contacts/{ref}' }); t.ctx.b6Resolve = async (h) => ({ 'sms.vendor.example': ['203.0.113.10'], 'portal.measur.example': ['10.0.0.5'] }[h] || ['203.0.113.99']);
  assert.equal((await S.b6Ssrf.assertSafe('https://sms.vendor.example/send')).host, 'sms.vendor.example');
  for (const [u, code] of [['https://attacker.example/x', 'ssrf_host_not_allowed'], ['file:///etc/passwd', 'ssrf_scheme'], ['https://user:pw@sms.vendor.example/', 'ssrf_userinfo'], ['https://portal.measur.example/c/1', 'ssrf_private_address']]) await assert.rejects(S.b6Ssrf.assertSafe(u), (e) => e.code === code, u);
  assert.equal((await S.b6Ssrf.assertSafe('https://portal.measur.example/c/1', { allowPrivateHosts: ['portal.measur.example'] })).host, 'portal.measur.example'); await assert.rejects(S.b6Ssrf.assertSafe('not a url'), /valid URL/);
  const { isPrivateAddress } = await import('../src/services/b6/PRO-B6-SEC-005.ssrf-protection.js'); for (const a of ['127.0.0.1', '10.1.1.1', '172.20.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fd00::1', '::ffff:10.0.0.1', '100.64.0.1']) assert.equal(isPrivateAddress(a), true, a); for (const a of ['8.8.8.8', '203.0.113.5', '2001:4860:4860::8888']) assert.equal(isPrivateAddress(a), false, a);
  let seen; t.ctx.fetchImpl = async (u, init) => { seen = init; return { status: 302 }; }; await S.b6Ssrf.fetch('https://sms.vendor.example/send', { method: 'POST' }); assert.equal(seen.redirect, 'manual');
});

test('safe redirects: only same-origin paths or approved origins (PRO-B6-SEC-006)', async (x) => {
  const { S } = await rig(x); const R = (u) => S.b6SafeRedirect.resolve(u, '/app/');
  for (const ok of ['/app/candidate.html', '/v1/x?a=1', 'http://localhost/app/']) assert.equal(R(ok).safe, true, ok);
  for (const bad of ['//evil.example', 'https://evil.example/', '/\\evil.example', 'javascript:alert(1)', 'https://user@localhost/', '/a\r\nSet-Cookie: x=1', '', 'data:text/html,x', 'https://localhost.evil.example/']) { const r = R(bad); assert.equal(r.safe, false, JSON.stringify(bad)); assert.equal(r.url, '/app/'); }
  process.env.PROCTOR_REDIRECT_ALLOW = 'https://portal.measur.example'; try { assert.equal(R('https://portal.measur.example/exams').safe, true); } finally { delete process.env.PROCTOR_REDIRECT_ALLOW; }
});

test('unsafe deserialisation: size, depth, key-count, poisoned keys and out-of-range numbers are refused (PRO-B6-SEC-008)', async (x) => {
  const { S } = await rig(x); const J = S.b6SafeParse; assert.deepEqual(J.parse('{"a":[1,2,{"b":null}]}'), { a: [1, 2, { b: null }] });
  for (const [txt, re] of [['{"__proto__":{"admin":true}}', /forbidden key/], ['{"a":{"constructor":{"x":1}}}', /forbidden key/], ['{', /not valid JSON/], ['[' .repeat(30) + ']'.repeat(30), /nested too deeply/], [JSON.stringify(Array.from({ length: 6000 }, () => 1)), /too long/], ['{"n":1e999}', /not valid|out of range/], ['{"n":12345678901234567890}', /out of range/]]) assert.throws(() => J.parse(txt), re, txt.slice(0, 30));
  assert.throws(() => J.parse('x'.repeat(300000)), (e) => e.code === 'payload_too_large'); assert.throws(() => J.parse(42), /text/);
  const clean = J.sanitise({ a: { b: 1 } }); assert.equal(Object.getPrototypeOf(clean), null); assert.equal(({}).admin, undefined);
});

test('path guard: traversal, absolute paths, NUL bytes and symlink escapes refused (PRO-B6-SEC-007)', async (x) => {
  const { S } = await rig(x); const root = tmp({ 'a/ok.txt': 'x' }); const outside = tmp({ 'secret.txt': 's' }); fs.symlinkSync(outside, path.join(root, 'link'));
  assert.equal(S.b6PathGuard.resolveInside(root, 'a/ok.txt'), path.join(root, 'a/ok.txt')); for (const bad of ['../x', 'a/../../x', '/etc/passwd', 'C:\\x', 'a\0b', '', 'link/secret.txt']) assert.throws(() => S.b6PathGuard.resolveInside(root, bad), (e) => e.status === 403, JSON.stringify(bad));
  assert.equal(S.b6PathGuard.segment('abc-1.json'), 'abc-1.json'); for (const bad of ['..', '.', 'a/b', 'a..b', 'x y', '']) assert.throws(() => S.b6PathGuard.segment(bad), (e) => e.code === 'bad_segment');
});

test('dependency scanning: inventory, advisory import, matching by range, findings opened and closed when the version goes (PRO-B6-SEC-017) and triage SLA workflow (PRO-B6-QA-027)', async (x) => {
  const { t, S, adm } = await rig(x); const root = tmp({ 'package.json': JSON.stringify({ name: 'x', version: '1.0.0', dependencies: { left: '1.2.3', right: '^2.0.0' } }) });
  assert.deepEqual(S.b6DependencyScan.inventory(root).map((d) => `${d.package}@${d.version}`).sort(), ['left@1.2.3', 'right@2.0.0']); const none = await S.b6DependencyScan.scan(P(), { root }); assert.match(none.note, /nothing was checked/);
  await assert.rejects(S.b6DependencyScan.importAdvisories(P(), [{ id: 'A1', package: 'left' }]), /missing/);
  const r = await t.api('POST', '/v1/admin/b6/advisories', { token: adm, body: { advisories: [{ id: 'ADV-1', package: 'left', range: '>=1.0.0 <1.3.0', severity: 'critical', summary: 'RCE', fixedIn: '1.3.0' }, { id: 'ADV-2', package: 'right', range: '<2.0.0', severity: 'low', summary: 'minor' }] } }); assert.equal(r.body.imported, 2);
  const s1 = await S.b6DependencyScan.scan(P(), { root }); assert.equal(s1.vulnerable, 1); assert.equal(s1.highOrCritical, 1); assert.equal(s1.hits[0].advisory, 'ADV-1'); assert.equal((await S.b6DependencyScan.scan(P(), { root })).vulnerable, 1); assert.equal((await t.db.query('SELECT COUNT(*) AS n FROM b6_dep_findings')).rows[0].n, 1, 'no duplicate findings');
  let rep = await S.b6QaDependencyWorkflow.report(); assert.equal(rep.open, 1); assert.equal(rep.unowned, 1); assert.equal((await S.b6QaDependencyWorkflow.gate()).ok, true); t.clock.advance(8 * 86400000); assert.equal((await S.b6QaDependencyWorkflow.gate()).ok, false, 'critical finding over its 7 day deadline blocks release');
  const id = rep.findings[0].id; await assert.rejects(S.b6QaDependencyWorkflow.triage(P(), id, { status: 'accepted', remediation: 'ok' }), /explain/); await S.b6QaDependencyWorkflow.triage(P(), id, { status: 'accepted', remediation: 'Not reachable: the package is only used in a build script' }); assert.equal((await S.b6QaDependencyWorkflow.gate()).ok, true);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'x', version: '1.0.0', dependencies: { left: '1.3.1' } })); await S.b6QaDependencyWorkflow.triage(P(), id, { status: 'open', remediation: null }); await S.b6DependencyScan.scan(P(), { root }); rep = await S.b6QaDependencyWorkflow.report(); assert.equal(rep.open, 0); assert.equal(rep.fixed, 1);
  const { rangeHit, semverCmp } = await import('../src/services/b6/_util.js'); assert.equal(rangeHit('1.2.3', '>=1.0.0 <1.3.0'), true); assert.equal(rangeHit('1.3.0', '>=1.0.0 <1.3.0'), false); assert.equal(rangeHit('0.9.0', '<1.0.0 || >=3.0.0'), true); assert.equal(semverCmp('1.10.0', '1.9.9'), 1);
});

test('backup access: grants from a different approver, time-boxed, restore single-use, every attempt logged (PRO-B6-SEC-020)', async (x) => {
  const { t, S, adm } = await rig(x); const A = P('adm1'), U = P('ops7', 'admin');
  await assert.rejects(S.b6BackupAccess.authorize(U, 'restore'), (e) => e.code === 'backup_access_denied'); await assert.rejects(S.b6BackupAccess.grant(A, 'adm1', { action: 'restore', reason: 'restoring the nightly backup' }), /different person/); await assert.rejects(S.b6BackupAccess.grant(A, 'ops7', { action: 'restore', reason: 'short' }), /reason/); await assert.rejects(S.b6BackupAccess.grant(P('c', 'candidate'), 'ops7', { action: 'list', reason: 'a long enough reason here' }), (e) => e.status === 403);
  const g = await S.b6BackupAccess.grant(A, 'ops7', { action: 'restore', minutes: 9999, reason: 'Restoring the 02:00 backup after disk failure' }); assert.ok(Date.parse(g.expiresAt) - t.clock.now() <= 120 * 60000);
  assert.equal((await S.b6BackupAccess.authorize(U, 'restore')).allowed, true); await assert.rejects(S.b6BackupAccess.authorize(U, 'restore'), /already used|no active grant/); await assert.rejects(S.b6BackupAccess.authorize(U, 'download'), (e) => e.status === 403);
  const log = await S.b6BackupAccess.log(); assert.deepEqual(log.map((l) => Number(l.allowed)).sort(), [0, 0, 0, 1]); assert.equal((await t.api('GET', '/v1/admin/b6/backup-access/log', { token: adm })).status, 200);
});

test('evidence access abuse: repeated denials, bulk viewing, export right after a denial raise one open signal each (PRO-B6-SEC-021)', async (x) => {
  const { t, S, adm } = await rig(x); await seedExam(t); const c = await startCandidate(t); const now = () => new Date(t.clock.now()).toISOString(); const ev = await insertEvidence(t.ctx, c.sid, Buffer.from('abc'));
  const log = (actor, allowed, action = 'view', evidenceId = ev.id) => t.db.query('INSERT INTO proctoring_evidence_access_logs (id,evidence_id,actor,role,action,purpose,allowed,ip,at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [Math.random().toString(36).slice(2), evidenceId, actor, 'reviewer', action, 'integrity_review: x', allowed, '1.1.1.1', now()]);
  for (let i = 0; i < 5; i++) await log('rev9', 0); for (let i = 0; i < 31; i++) await log('rev8', 1, 'view', (await insertEvidence(t.ctx, c.sid, Buffer.from('x' + i))).id); await log('rev7', 0); await log('rev7', 1, 'export');
  const r = await S.b6EvidenceAbuse.detect(); assert.deepEqual(r.flagged.map((f) => `${f.actor}:${f.kind}`).sort(), ['rev7:export_after_denial', 'rev8:bulk_access', 'rev9:repeated_denials']); assert.equal((await S.b6EvidenceAbuse.detect()).flagged.length, 0, 'no duplicate signals');
  const list = (await t.api('GET', '/v1/admin/b6/evidence-abuse', { token: adm })).body.signals; assert.equal(list.length, 3); assert.equal((await t.api('POST', `/v1/admin/b6/evidence-abuse/${list[0].id}/review`, { token: adm, body: { dismiss: true } })).body.updated, true); assert.equal((await S.b6EvidenceAbuse.list('open')).length, 2);
});

test('secret scanner, XSS scanner, client-bundle check and route/permission consistency find planted problems and pass the real tree (PRO-B6-SEC-009, SEC-003, UX-018, UX-019)', async (x) => {
  const { t, S } = await rig(x); const key = 'AKIA' + 'ABCDEFGHIJKLMNOP'; const root = tmp({ 'src/a.js': `const k = "${key}";\nconst p = 'postgres://app:S3cretPass@db/x';`, 'public/p.html': '<div onclick="x()"></div><script>el.innerHTML = user;\nel.innerHTML = safe; // xss-reviewed\n</script>', 'public/c.js': `const s = "${t.ctx.config.jwt.secret.replace(/./g, 'q')}"; process.env.PROCTOR_JWT_SECRET;` });
  const sc = await S.b6SecretScan.scan({ root, dirs: ['src'], extraFiles: [] }); assert.deepEqual(sc.findings.map((f) => f.rule).sort(), ['aws_access_key', 'connection_string_password']); assert.ok(!JSON.stringify(sc).includes('S3cretPass'), 'values never reported');
  assert.equal(S.b6SecretScan.redactLine('token=Bearer eyJabcdefghij.klmnopqrstuv.wxyzabcdefghi ok'), 'token=Bearer [secret removed] ok');
  const xs = await S.b6XssScan.scan({ root, dirs: ['public'] }); assert.equal(xs.ok, false); assert.deepEqual(xs.findings.map((f) => f.sink).sort(), ['inline_handler', 'innerHTML_assignment']);
  t.ctx.config.jwt.secret = 'q'.repeat(40); const cs = await S.b6ClientSecrets.scan({ root, dir: 'public' }); assert.ok(cs.findings.some((f) => f.kind === 'configured_secret_value_present') && cs.findings.some((f) => f.kind === 'server_env_reference_in_client'));
  assert.ok(!Object.values(S.b6ClientSecrets.publicConfig()).some((v) => String(v).includes('qqqq')));
  const real = await rig(x); for (const [name, r] of [['xss', await real.S.b6XssScan.scan()], ['secrets', await real.S.b6SecretScan.scan()], ['client', await real.S.b6ClientSecrets.scan()], ['routes', await real.S.b6RouteConsistency.check()]]) assert.equal(r.ok, true, `${name}: ${JSON.stringify(r.findings?.slice(0, 3))}`);
  const rc = S.b6RouteConsistency.clientCalls(tmp({ 'public/x.js': 'fetch(`/v1/exams/${a(b)}/enter`); fetch("/v1/nope/missing")' })); assert.deepEqual([...rc.keys()].sort(), ['/v1/exams/:p/enter', '/v1/nope/missing']);
  const rcr = await S.b6RouteConsistency.check({ root: tmp({ 'public/candidate.js': 'fetch("/v1/nope/missing"); fetch("/v1/admin/services"); fetch("/v1/exams/EX1/enter")' }) }); assert.ok(rcr.findings.some((f) => f.kind === 'unknown_route')); assert.ok(rcr.findings.some((f) => f.kind === 'audience_cannot_use_route' && f.path === '/v1/admin/services'));
});

test('test-data isolation scanner and fixture anonymiser (PRO-B6-SEC-026, QA-028)', async (x) => {
  const { t, S, adm } = await rig(x); await seedExam(t); await startCandidate(t); const root = tmp({ 'tests/a.test.js': "const e = 'jane.mwangi@gmail.com'; const p = '0798402157'; const ok = 'a@b.co', q = '0712345678';\nconst fine = 'x.y@gmail.com'; // synthetic-fixture" }); // synthetic-fixture
  const r = await S.b6TestDataIsolation.scan({ root, dirs: ['tests'] }); assert.deepEqual(r.findings.map((f) => f.rule).sort(), ['email', 'kenyan_phone']); assert.equal((await S.b6TestDataIsolation.scan()).ok, true, 'this repository tests only use synthetic data');
  assert.equal((await S.b6TestDataIsolation.assertTestDatabase()).ok, true); await t.db.query("UPDATE proctoring_sessions SET institution_id='real-college'"); assert.equal((await S.b6TestDataIsolation.assertTestDatabase()).ok, false);
  const rows = S.b6QaTestData.anonymise([{ id: 'i1', student_ref: 'REG/2020/0042', answers: 'secret', email: 'x@y.com', created_at: '2026-01-01T00:00:00.000Z', summary: 'ok' }], { shiftDays: 10 }); assert.match(rows[0].student_ref, /^anon-[0-9a-f]{10}$/); assert.equal(rows[0].answers, undefined); assert.equal(rows[0].email, undefined); assert.equal(rows[0].created_at, '2026-01-11T00:00:00.000Z');
  assert.equal(S.b6QaTestData.anonymise([{ student_ref: 'A' }])[0].student_ref, S.b6QaTestData.anonymise([{ student_ref: 'A' }])[0].student_ref, 'stable pseudonyms keep joins working'); assert.equal(S.b6QaTestData.assertClean([{ note: 'call 0798402157' }]).ok, false); // synthetic-fixture
  const s = await t.api('POST', '/v1/admin/b6/qa/fixture-sample', { token: adm, body: { table: 'proctoring_sessions' } }); assert.equal(s.status, 200, JSON.stringify(s.body)); assert.equal(s.body.clean, true); assert.equal(s.body.rows.length, 1); assert.ok(!JSON.stringify(s.body.rows).includes('"S1"')); assert.equal((await t.api('POST', '/v1/admin/b6/qa/fixture-sample', { token: adm, body: { table: 'mfa_enrolments' } })).status, 400);
});

test('structured logs carry the correlation id and redact secrets; latency percentiles per route; load shedding spares live exam traffic (PRO-B6-OBS-002, OBS-005, PERF-016)', async (x) => {
  const { t, S, adm } = await rig(x); await seedExam(t); const c = await startCandidate(t);
  await t.api('GET', '/v1/admin/b6/load-shedding', { token: adm }); for (let i = 0; i < 6; i++) await t.api('GET', '/v1/admin/b6/load-shedding', { token: adm }); const snap = S.b6ApiLatency.snapshot().find((r) => /load-shedding/.test(r.route)); assert.ok(snap && snap.count >= 7 && snap.p95 !== null && snap.errors === 0);
  await t.api('GET', '/v1/admin/nope-nothing', { token: adm }); assert.ok(S.b6ApiLatency.snapshot().some((r) => r.route === 'unmatched'), 'unknown paths grouped, not one entry per URL');
  const rec = S.b6Logs.line('warn', 'login failed', { password: 'hunter2', token: 'abc', note: 'call +254712345678 or a@b.org', nested: { authorization: 'Bearer x', ok: 1 } }); assert.equal(rec.password, '[redacted]'); assert.equal(rec.nested.authorization, '[redacted]'); assert.equal(rec.nested.ok, 1); assert.ok(!/254712345678/.test(JSON.stringify(rec)), 'free text redacted');
  const { runWithRequest } = await import('../src/kernel/reqctx.js'); runWithRequest({ correlationId: 'corr-1', trace: { traceId: 'tr-1' }, route: 'GET /x' }, () => S.b6Logs.info('in request', { a: 1 })); const mine = S.b6Logs.recent({ correlationId: 'corr-1' }); assert.equal(mine.length, 1); assert.equal(mine[0].traceId, 'tr-1');
  assert.equal((await S.b6ApiLatency.rollup()).rolledUp >= 1, true); assert.equal((await S.b6ApiLatency.history(snap.route)).length, 1);
  const L = S.b6LoadShedding; assert.equal(L.classify('POST', '/v1/live/events'), 'critical'); assert.equal(L.classify('GET', '/v1/admin/analytics/x'), 'background'); assert.equal(L.classify('GET', '/v1/sessions/x'), 'standard'); process.env.PROCTOR_SHED_BACKGROUND_AT = '2'; process.env.PROCTOR_SHED_STANDARD_AT = '4';
  try { const rel = [L.admit({ method: 'GET' }, '/v1/sessions/x'), L.admit({ method: 'GET' }, '/v1/sessions/y')]; assert.throws(() => L.admit({ method: 'GET' }, '/v1/admin/reports/q'), (e) => e.status === 503 && e.code === 'load_shed'); rel.push(L.admit({ method: 'GET' }, '/v1/sessions/z'), L.admit({ method: 'GET' }, '/v1/sessions/w')); assert.throws(() => L.admit({ method: 'GET' }, '/v1/sessions/v'), (e) => e.status === 503); const live = L.admit({ method: 'POST' }, '/v1/live/events'); assert.ok(live, 'live exam traffic is never shed'); const hb = await c.live('POST', '/v1/live/heartbeat', {}); assert.equal(hb.status, 200); rel.forEach((r) => r()); live(); rel[0](); assert.equal(L.state().inflight, 0, 'release is idempotent'); } finally { delete process.env.PROCTOR_SHED_BACKGROUND_AT; delete process.env.PROCTOR_SHED_STANDARD_AT; }
});

test('media, AI and maintenance monitoring reports; safe diagnostic export withholds secrets (PRO-B6-OBS-009, OBS-010, OBS-023, OBS-022, OPS-007)', async (x) => {
  const { t, S, adm } = await rig(x); await seedExam(t); const c = await startCandidate(t);
  for (let i = 0; i < 12; i++) await c.live('POST', '/v1/live/media-stats', { kind: 'primary_cam', iceState: i < 4 ? 'failed' : 'connected', rttMs: 50 + i, packetsLost: i * 20, packetsReceived: i * 200 + 100, jitterSec: 0.01 });
  const m = await S.b6MediaMonitoring.report(); assert.ok(m.streams.primary_cam.samples === 12 && m.streams.primary_cam.iceFailedPct > 0 && m.alerts.some((a) => a.kind === 'ice_failures')); assert.ok(m.capacity.level);
  for (let i = 0; i < 30; i++) await S.b6InferenceMetrics.record({ model: 'face', capability: 'face', latencyMs: 5000, ok: i % 2 === 0 }); const ai = await S.b6AiMonitoring.report(); assert.ok(ai.alerts.some((a) => a.kind === 'inference_slo_breach')); assert.equal(ai.advisoryOnly, true); assert.equal((await S.b6AiMonitoring.raiseAlerts()).raised >= 1, true);
  // maintenance windows drive status
  const start = new Date(t.clock.now() + 2 * 3600000).toISOString(), end = new Date(t.clock.now() + 4 * 3600000).toISOString(); await assert.rejects(S.b6Maintenance.schedule(P(), { title: 'DB upgrade', kind: 'planned', startsAt: new Date(t.clock.now() + 600000).toISOString(), endsAt: end, effects: ['read_only'] }), /an hour ahead/); await assert.rejects(S.b6Maintenance.schedule(P(), { title: 'x', startsAt: start, endsAt: end, effects: ['everything'] }), /effects must/);
  const w = await t.api('POST', '/v1/admin/b6/maintenance', { token: t.jwt('adm1', 'admin', mfa), body: { title: 'Database upgrade', startsAt: start, endsAt: end, effects: ['no_new_sessions', 'read_only'] } }); assert.equal(w.status, 200, JSON.stringify(w.body)); void 0; const st0 = (await t.api('GET', '/v1/status')).body; assert.equal(st0.level, 'operational'); assert.equal(st0.upcoming.length, 1);
  t.clock.advance(3 * 3600000); const st1 = (await t.api('GET', '/v1/status')).body; assert.equal(st1.level, 'degraded'); assert.equal(st1.blocksNewSessions, true); await assert.rejects(S.b6MaintenanceStatus.assertNewSessionsAllowed(), (e) => e.status === 503 && e.code === 'maintenance');
  await S.b6Maintenance.complete(P(), w.body.id, 'finished early'); assert.equal((await t.api('GET', '/v1/status')).body.level, 'operational'); await assert.rejects(S.b6Maintenance.complete(P(), w.body.id), (e) => e.status === 404);
  const diag = await t.api('GET', '/v1/admin/b6/diagnostics', { token: t.jwt('adm1', 'admin', mfa) }); assert.equal(diag.status, 200, JSON.stringify(diag.body).slice(0, 300)); const text = JSON.stringify(diag.body); for (const secret of [t.ctx.config.jwt.secret, t.ctx.config.tokenSecret, t.ctx.config.webhook.secret]) assert.ok(!text.includes(secret)); assert.ok(diag.body.bundle.latency && diag.body.bundle.migrations.length >= 7); assert.equal((await t.api('GET', '/v1/admin/b6/diagnostics', { token: t.jwt('eo1', 'exam_officer', mfa) })).status, 403);
});
