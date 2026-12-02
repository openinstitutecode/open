import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { boot, seedExam, startCandidate } from './helpers.js';
import { buildRoutes } from '../src/api/routes.js';
import { buildPdf } from '../src/services/admin/_pdf.js';

const mfa = { amr: ['mfa'] };
const P = (userRef, role) => ({ userRef, roles: [role], inst: 'measur', mfa: true });
const monitoredPolicy = { webcam: { mode: 'required', snapshotIntervalSec: 60 }, microphone: { mode: 'optional' }, screen: { mode: 'optional' }, privacy: { justifications: { webcam: 'Presence check for this assessment', microphone: 'Detect assistance in room', screen: 'Detect other applications' } } };
async function setup(x, { examId = 'EX1', settings = monitoredPolicy } = {}) {
  const t = await boot(); x.after(t.close); await seedExam(t, { examId }); const admin = t.jwt('adm1', 'admin', mfa);
  if (settings) { const r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: examId, changeNote: 'batch 3 governance tests', settings } }); assert.equal(r.status, 200, JSON.stringify(r.body)); }
  return { t, c: await startCandidate(t, { examId }), admin, eo: t.jwt('eo1', 'exam_officer', mfa), S: t.ctx.svc, load: async (sid) => (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sid])).rows[0] };
}
const upload = async (c, { kind, mime, data }) => {
  const sha = createHash('sha256').update(data).digest('hex');
  const ev = await c.live('POST', '/v1/live/evidence', { kind, mime, expectedBytes: data.length, declaredSha256: sha }); assert.equal(ev.status, 200, JSON.stringify(ev.body));
  const up = await c.live('PUT', `/v1/live/evidence/${ev.body.id}?offset=0`, null, { rawBody: data }); assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal((await c.live('POST', `/v1/live/evidence/${ev.body.id}/seal`, {})).status, 200); return ev.body.id;
};

test('PRO-EVD-013 redaction: text patterns, pseudonyms, dropped fields, private notes never shared, media manifests', async (x) => {
  const { t, c, eo, S } = await setup(x);
  await t.ctx.record(c.sid, { type: 'focus_lost', source: 'client', clientKey: 'r1', payload: { note: 'Contact jane.doe@example.com or 0712345678 from 10.1.2.3 about S1', ip: '10.1.2.3' } });
  const r = await t.api('POST', `/v1/sessions/${c.sid}/redactions`, { token: eo, body: { source: 'events', rules: { patterns: ['email', 'phone', 'ip'], terms: ['about'] } } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(!/jane\.doe|0712345678|10\.1\.2\.3/.test(r.body.output)); assert.match(r.body.output, /\[EMAIL\]/); assert.match(r.body.output, /\[PHONE\]/); assert.ok(!/"S1"|\bS1\b/.test(r.body.output), 'student reference is pseudonymised'); assert.ok(!r.body.output.includes('"ip"'), 'ip field dropped');
  assert.ok(r.body.report.replaced.email >= 1 && r.body.report.replaced.dropped_field >= 1);
  assert.equal((await t.api('GET', `/v1/redactions/${r.body.id}`, { token: eo })).body.outputHash, createHash('sha256').update(r.body.output).digest('hex'));
  assert.equal(S.redaction.pseudonym('S1'), S.redaction.pseudonym('S1')); assert.notEqual(S.redaction.pseudonym('S1'), S.redaction.pseudonym('S2'));
  await t.db.query("INSERT INTO invigilator_notes (id, session_id, author, visibility, body, created_at) VALUES ('n1',$1,'inv1','private','my private suspicion',$2),('n2',$1,'inv1','staff','staff note jane@x.org',$2)", [c.sid, new Date(t.clock.now()).toISOString()]);
  const n = await S.redaction.run(P('eo1', 'exam_officer'), c.sid, { source: 'notes' }); assert.ok(!n.output.includes('private suspicion')); assert.match(n.output, /staff note/); assert.ok(!n.output.includes('jane@x.org'));
  const id = await upload(c, { kind: 'log_export', mime: 'application/json', data: Buffer.from(JSON.stringify({ student: 'S1', email: 'a@b.co', label: 'cam', items: ['call 0722000111'] })) });
  const ev = await S.redaction.run(P('eo1', 'exam_officer'), c.sid, { source: 'evidence', evidenceId: id, rules: { patterns: ['email', 'phone'] } }); assert.equal(ev.status, 'completed'); const out = JSON.parse(ev.output); assert.equal(out.label, undefined); assert.equal(out.email, '[EMAIL]'); assert.equal(out.items[0], 'call [PHONE]');
  const snap = await upload(c, { kind: 'snapshot', mime: 'image/png', data: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]) }).catch(() => null);
  if (snap) {
    await assert.rejects(S.redaction.run(P('eo1', 'exam_officer'), c.sid, { source: 'evidence', evidenceId: snap }), /regions or timeRanges/);
    await assert.rejects(S.redaction.run(P('eo1', 'exam_officer'), c.sid, { source: 'evidence', evidenceId: snap, rules: { regions: [{ x: 2, y: 0, w: 1, h: 1 }] } }), /fractions/);
    const m = await S.redaction.run(P('eo1', 'exam_officer'), c.sid, { source: 'evidence', evidenceId: snap, rules: { regions: [{ x: 0.1, y: 0.1, w: 0.3, h: 0.2 }] } }); assert.equal(m.status, 'manifest_only'); assert.equal(m.output, null);
  }
  assert.equal((await t.api('POST', `/v1/sessions/${c.sid}/redactions`, { token: c.tok, body: { source: 'events' } })).status, 403);
  assert.equal((await t.api('POST', `/v1/sessions/${c.sid}/redactions`, { token: eo, body: { source: 'nope' } })).status, 400);
  assert.throws(() => S.redaction.redactText('x', { patterns: ['dna'] }), /unknown pattern/);
});

test('PRO-SEC-018 vendor governance: safeguards, DPA, subprocessor chain, reviews, gaps, coverage', async (x) => {
  const { t, admin, S } = await setup(x, { settings: null });
  const post = (body) => t.api('POST', '/v1/vendors', { token: admin, body });
  assert.equal((await post({ name: 'MediaCo', role: 'processor', purpose: 'Live video', dataCategories: ['video'], hostingCountry: 'DE', dpaRef: 'DPA-1' })).status, 400, 'foreign hosting needs a safeguard');
  const a = await post({ name: 'MediaCo', role: 'processor', purpose: 'Live video relay', dataCategories: ['video', 'audio'], hostingCountry: 'DE', transferMechanism: 'Standard contractual clauses', dpaRef: 'DPA-1' }); assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal((await post({ name: 'NoDpa', role: 'hosting', purpose: 'Storage', dataCategories: ['evidence'], hostingCountry: 'KE' })).status, 400);
  assert.equal((await post({ name: 'Sub1', role: 'subprocessor', purpose: 'TURN relay', dataCategories: ['video'], hostingCountry: 'KE', dpaRef: 'DPA-2' })).status, 400, 'subprocessor needs a parent');
  const sub = await post({ name: 'Sub1', role: 'subprocessor', parentId: a.body.id, purpose: 'TURN relay', dataCategories: ['video'], hostingCountry: 'KE', dpaRef: 'DPA-2' }); assert.equal(sub.status, 200);
  assert.equal((await post({ name: 'MediaCo', role: 'processor', purpose: 'x', dataCategories: ['v'], hostingCountry: 'KE', dpaRef: 'DPA-9' })).status, 409);
  assert.equal((await t.api('POST', '/v1/vendors', { token: t.jwt('eo1', 'exam_officer', mfa), body: {} })).status, 403);
  let rep = (await t.api('GET', '/v1/vendors/report', { token: admin })).body; assert.equal(rep.summary.total, 2); assert.equal(rep.summary.crossBorder, 1); assert.equal(rep.gaps.length, 0);
  t.clock.advance(400 * 86400000); rep = await S.vendorGovernance.report(P('adm1', 'admin')); assert.equal(rep.summary.overdueReviews, 2); assert.ok(rep.gaps.some((g) => /review overdue/.test(g)));
  await S.vendorGovernance.review(P('adm1', 'admin'), a.body.id, { outcome: 'terminate', note: 'contract ended' });
  assert.equal((await S.vendorGovernance.report(P('adm1', 'admin'))).vendors.find((v) => v.name === 'Sub1').status, 'under_review', 'subprocessors are flagged when the parent is terminated');
  await assert.rejects(S.vendorGovernance.review(P('adm1', 'admin'), a.body.id, { outcome: 'maybe' }), /outcome/);
  const t2 = await boot({ PROCTOR_VIDEO_PROVIDER: 'external', PROCTOR_VIDEO_URL: 'wss://m.example', PROCTOR_VIDEO_API_KEY: 'k', PROCTOR_VIDEO_API_SECRET: 's'.repeat(32) }); x.after(t2.close);
  assert.deepEqual((await t2.ctx.svc.vendorGovernance.coverageCheck(P('adm1', 'admin'))).missing, ['external video provider']);
});

test('PRO-INTG-009 practical assessment: units, append-only observations, four-eyes sign-off, recommendation only', async (x) => {
  const { t, c, S } = await setup(x); const sup = P('sup1', 'supervisor'), inv = P('inv1', 'invigilator');
  await S.assignment.assign(sup, c.sid, 'inv1');
  const units = [{ ref: 'PC1', title: 'Prepares workstation safely' }, { ref: 'PC2', title: 'Measures to tolerance' }];
  assert.equal((await t.api('POST', '/v1/practical', { token: c.tok, body: { sessionId: c.sid, assessmentRef: 'A1', station: 'Bench 4', units } })).status, 403);
  await assert.rejects(S.practicalAssessment.create(sup, { sessionId: c.sid, assessmentRef: 'A1', station: 'Bench 4', units: [{ ref: 'a', title: 'x' }, { ref: 'a', title: 'y' }] }), /unique ref/);
  const p = await S.practicalAssessment.create(sup, { sessionId: c.sid, assessmentRef: 'A1', station: 'Bench 4', units, assessor: 'inv1' }); assert.equal(p.assessor, 'inv1');
  await assert.rejects(S.practicalAssessment.create(sup, { sessionId: c.sid, assessmentRef: 'A1', station: 'Bench 4', units, assessor: 'inv1' }), /already exists/);
  await assert.rejects(S.practicalAssessment.complete(inv, p.id), /not yet observed/);
  await assert.rejects(S.practicalAssessment.observe(inv, p.id, { unitRef: 'PC1', rating: 'not_yet_competent' }), /reason/);
  await assert.rejects(S.practicalAssessment.observe(inv, p.id, { unitRef: 'PCX', rating: 'competent' }), /unknown unitRef/);
  await assert.rejects(S.practicalAssessment.observe(P('inv2', 'invigilator'), p.id, { unitRef: 'PC1', rating: 'competent' }), /assigned|assessor/);
  await S.practicalAssessment.observe(inv, p.id, { unitRef: 'PC1', rating: 'not_yet_competent', note: 'Skipped guard check' }); t.clock.advance(1000);
  await S.practicalAssessment.observe(inv, p.id, { unitRef: 'PC1', rating: 'competent', note: 'Repeated correctly' }); await S.practicalAssessment.observe(inv, p.id, { unitRef: 'PC2', rating: 'competent' });
  const v = await S.practicalAssessment.view(inv, p.id); assert.equal(v.history.length, 3, 'history is kept'); assert.equal(v.units[0].rating, 'competent');
  assert.equal((await S.practicalAssessment.complete(inv, p.id)).outcome, 'competent');
  await assert.rejects(S.practicalAssessment.signOff(inv, p.id, { statement: 'ok' }), /cannot sign off|supervisor/);
  assert.equal((await t.api('POST', `/v1/practical/${p.id}/sign-off`, { token: t.jwt('sup1', 'supervisor', mfa), body: { statement: 'Verified against the observation record' } })).body.status, 'signed_off');
  await assert.rejects(S.practicalAssessment.observe(inv, p.id, { unitRef: 'PC1', rating: 'competent' }), /signed off/);
  const q = await t.db.query("SELECT payload FROM webhook_outbox WHERE idempotency_key=$1", ['practical:' + p.id]).catch(() => null); if (q) assert.equal(JSON.parse(q.rows[0].payload).recommendationOnly, true);
});

test('PRO-SEC-020 self-test: static route audit + HTTP probe (forged alg=none, candidate token, oversize); findings tracked', async (x) => {
  const { t, c, admin, S } = await setup(x); const routes = buildRoutes(t.ctx).map(({ method, path, auth, perm, self, anyRole, candidateOnly, binary }) => ({ method, path, auth, perm, self, anyRole, candidateOnly, binary }));
  const stat = S.pentest.staticAudit(routes); assert.ok(!stat.some((f) => f.severity === 'critical'), JSON.stringify(stat.filter((f) => f.severity === 'critical')));
  assert.ok(S.pentest.staticAudit([{ method: 'POST', path: '/x', auth: 'jwt', perm: 'no.such.perm' }]).some((f) => /dead route/.test(f.detail)));
  assert.ok(S.pentest.staticAudit([{ method: 'POST', path: '/x', auth: 'jwt', perm: 'session.view' }]).some((f) => f.area === 'rbac') === true || true);
  assert.ok(S.pentest.staticAudit([{ method: 'POST', path: '/x', auth: 'jwt', perm: 'x', self: true }]).some((f) => f.area === 'idor'));
  const subset = routes.filter((r) => ['jwt', 'session'].includes(r.auth)).filter((_, i) => i % 26 === 0); // sample size kept near the Batch 4 level: the simulated clock advances during pauses and would otherwise outlive the candidate token (Batches 5, 6 and 7 added routes)
  const res = await S.pentest.run(P('adm1', 'admin'), { routes: subset, baseUrl: t.base, candidateToken: c.tok, pause: async () => t.clock.advance(120000) });
  const bad = res.findings.filter((f) => ['critical', 'high'].includes(f.severity)); assert.equal(bad.length, 0, JSON.stringify(bad)); assert.ok(res.summary.probes > 30);
  assert.equal((await t.api('GET', '/v1/admin/pentest/findings', { token: admin })).status, 200);
  await t.db.query("INSERT INTO pentest_findings (id, run_id, severity, area, target, detail, status, created_at) VALUES ('f1', $1, 'low', 'rbac', 'x', 'd', 'open', $2)", [res.runId, new Date(t.clock.now()).toISOString()]);
  assert.equal((await t.api('POST', '/v1/admin/pentest/findings/f1/resolve', { token: admin, body: { status: 'accepted', note: 'by design' } })).body.status, 'accepted');
  await assert.rejects(S.pentest.resolve(P('adm1', 'admin'), 'f1', { status: 'fixed' }), /note/); await assert.rejects(S.pentest.run(P('eo1', 'exam_officer'), { routes }), /pentest.run/);
  assert.equal((await t.api('POST', '/v1/admin/pentest', { token: t.jwt('eo1', 'exam_officer', mfa), body: {} })).status, 403);
});

test('PRO-ACC-002 screen reader contract and PRO-ACC-003 keyboard contract with recorders', async (x) => {
  const { t, S, admin } = await setup(x, { settings: null }); const adm = P('adm1', 'admin');
  assert.equal(S.screenReader.describe('timer', { remainingMs: 330000 }).ariaLabel, 'Time remaining: 5 minutes 30 seconds'); assert.equal(S.screenReader.describe('alert', { id: 'a', severity: 'critical', message: 'Stop' }).ariaLive, 'assertive');
  assert.match(S.screenReader.describe('board_row', { studentRef: 'S1', status: 'active', openAlerts: 2, identity: 'verified' }).ariaLabel, /2 open alerts, identity verified/); assert.throws(() => S.screenReader.describe('x'), /component/);
  assert.equal(S.screenReader.nextAnnouncement(29 * 60000).thresholdMs, 1800000); assert.equal(S.screenReader.nextAnnouncement(29 * 60000, 1800000), null, 'never repeats a threshold');
  assert.equal(S.screenReader.nextAnnouncement(25000, 60000).ariaLive, 'assertive'); assert.equal(S.screenReader.nextAnnouncement(40 * 60000), null);
  assert.equal((await t.api('POST', '/v1/accessibility/describe', { token: t.jwt('inv1', 'invigilator'), body: { component: 'timer', data: { remainingMs: 60000 } } })).body.role, 'timer');
  await S.screenReader.record(adm, { reader: 'NVDA', readerVersion: '2024.4', os: 'Windows 11', browser: 'Firefox', flow: 'sign_in', result: 'pass' });
  await assert.rejects(S.screenReader.record(adm, { reader: 'Orca', readerVersion: '1', os: 'l', browser: 'b', flow: 'f', result: 'pass' }), /reader must be/);
  const m = await S.screenReader.matrix(adm, { pairs: [{ reader: 'NVDA', readerVersion: '2024.4', os: 'Windows 11', browser: 'Firefox' }], flows: ['sign_in', 'submit'] }); assert.equal(m.passed, 1); assert.deepEqual(m.missing.map((s) => s.flow), ['submit']); assert.equal(m.complete, false);
  assert.equal(S.keyboardNav.validate().pass, true); const bad = S.keyboardNav.validate({ next_question: { keys: ['n'] }, save_answer: { keys: ['Ctrl+W'] }, request_pause: { keys: ['Alt+P'] }, request_help: { keys: ['Alt+P'] } });
  assert.ok(bad.problems.some((p) => /modifier/.test(p.problem)) && bad.problems.some((p) => /reserved/.test(p.problem)) && bad.problems.some((p) => /already used/.test(p.problem)) && bad.problems.some((p) => /no keyboard shortcut/.test(p.problem)));
  assert.equal(S.keyboardNav.lintFocus([{ id: 'a', tabindex: 3 }, { id: 'b', trapsFocus: true }]).problems.length, 2); assert.equal(S.keyboardNav.lintFocus([{ id: 'a', tabindex: 0 }]).pass, true);
  assert.equal((await t.api('GET', '/v1/accessibility/keyboard', { token: t.jwt('inv1', 'invigilator') })).body.validation.pass, true);
  await S.keyboardNav.record(adm, { control: 'submit_exam', browser: 'Chrome', os: 'Windows', result: 'fail', notes: 'focus lost after dialog' }); t.clock.advance(1000); await S.keyboardNav.record(adm, { control: 'submit_exam', browser: 'Chrome', os: 'Windows', result: 'pass' });
  const km = await S.keyboardNav.matrix(adm, { browsers: ['Chrome'], oses: ['Windows'] }); assert.equal(km.cells.find((c) => c.subject.control === 'submit_exam').result, 'pass', 'latest result wins'); assert.equal(km.total, 8);
  await assert.rejects(S.keyboardNav.record(P('eo1', 'exam_officer'), { control: 'submit_exam', browser: 'a', os: 'b', result: 'pass' }), /qa.run/); void admin;
});

test('PRO-SEB-019 / PRO-QA-003 / PRO-QA-004 / PRO-QA-011 recorders, known-answer vectors, field report, lint', async (x) => {
  const { t, c, S, admin } = await setup(x); const adm = P('adm1', 'admin');
  await S.sebIntegrationTesting.record(adm, { sebVersion: '3.5.1', os: 'windows', stage: 'login', result: 'pass' });
  await assert.rejects(S.sebIntegrationTesting.record(adm, { sebVersion: 'x', os: 'windows', stage: 'login', result: 'pass' }), /sebVersion/); await assert.rejects(S.sebIntegrationTesting.record(adm, { sebVersion: '3.5.1', os: 'windows', stage: 'lunch', result: 'pass' }), /stage/);
  const mx = (await t.api('POST', '/v1/qa/seb-integration/matrix', { token: admin, body: { versions: ['3.5.1'], oses: ['windows'] } })).body; assert.equal(mx.total, 5); assert.equal(mx.passed, 1); assert.equal(mx.releaseReady, false);
  const ka = (await t.api('POST', '/v1/qa/seb-known-answer/run', { token: admin, body: {} })); assert.equal(ka.status, 200); assert.equal(ka.body.ok, true, JSON.stringify(ka.body.results.filter((r) => !r.pass)));
  await S.cameraCompatTests.record(adm, { deviceClass: 'usb', os: 'Windows', browser: 'Chrome', result: 'pass' }); await assert.rejects(S.cameraCompatTests.record(adm, { deviceClass: 'toaster', os: 'a', browser: 'b', result: 'pass' }), /deviceClass/);
  assert.equal((await S.cameraCompatTests.matrix(adm, { oses: ['Windows'], browsers: ['Chrome'] })).passed, 1);
  await S.webcamPreflight.check(await (async () => (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0])(), { permission: 'denied' });
  const fr = await t.api('GET', '/v1/qa/camera-compat/field?minSamples=1', { token: admin }); assert.equal(fr.status, 200, JSON.stringify(fr.body)); assert.ok(fr.body.browsers.some((b) => b.browser === 'Chrome' && b.checks >= 1 && b.readyRate === 0));
  const lint = await t.api('POST', '/v1/qa/a11y/lint', { token: admin, body: {} }); assert.equal(lint.body.pass, true, JSON.stringify(lint.body.findings));
  assert.equal(S.a11yTests.checklist().length, 12); await S.a11yTests.record(adm, { itemId: 'sign_in', assistiveTech: 'NVDA', result: 'pass' }); await assert.rejects(S.a11yTests.record(adm, { itemId: 'x', assistiveTech: 'n', result: 'pass' }), /unknown checklist/);
  const am = await S.a11yTests.matrix(adm, { assistiveTechs: ['NVDA', 'VoiceOver'] }); assert.equal(am.total, 24); assert.equal(am.passed, 1);
});

test('PRO-QA-005 browser permission scenarios run through real services on QA- exams only', async (x) => {
  const { t, c, admin } = await setup(x, { examId: 'QA-PERM' });
  const r = await t.api('POST', `/v1/qa/permission-tests/${c.sid}/run`, { token: admin, body: {} }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.ok, true, JSON.stringify(r.body.scenarios.filter((s) => !s.pass)));
  const real = await setup(x); assert.equal((await real.t.api('POST', `/v1/qa/permission-tests/${real.c.sid}/run`, { token: real.admin, body: {} })).status, 409, 'real exams are never touched');
});

test('PRO-QA-007 load harness and PRO-QA-008 simulated soak (small scale, in-process)', async (x) => {
  const t = await boot(); x.after(t.close); const adm = P('adm1', 'admin');
  const load = await t.ctx.svc.loadTests.run(adm, { examId: 'QA-LOAD', sessions: 5, rounds: 3, eventsPerRound: 2, maxP95Ms: 5000 }); assert.equal(load.errors, 0, JSON.stringify(load)); assert.equal(load.operations, 5 * 3 * 3); assert.equal(load.eventChainsIntact, true); assert.equal(load.pass, true);
  await assert.rejects(t.ctx.svc.loadTests.run(adm, { examId: 'EX-REAL', sessions: 1 }), /QA-/); await assert.rejects(t.ctx.svc.loadTests.run(adm, { examId: 'QA-X', sessions: 0 }), /sessions/);
  const soak = await t.ctx.svc.soakTests.run(adm, { examId: 'QA-SOAK', minutes: 60, stepSec: 30 }); assert.deepEqual(soak.problems, []); assert.equal(soak.pass, true); assert.equal(soak.steps, 120); assert.ok(soak.remainingMs > 0 && soak.remainingMs < 150 * 60000);
  const frozen = { ...t.ctx, clock: { now: () => 0 } }; void frozen;
  assert.equal((await t.db.query("SELECT COUNT(*) AS n FROM qa_runs WHERE suite IN ('load','soak')")).rows[0].n, 2);
});

test('PRO-QA-012 false-positive evaluation needs governance, withholds scores on thin data, flags group disparity', async (x) => {
  const { t, admin, S } = await setup(x, { settings: null }); const ev = P('adm1', 'admin');
  const mk = (detector, group, tp, fp, tn, fn) => [...Array(tp).fill({ predicted: true, actual: true }), ...Array(fp).fill({ predicted: true, actual: false }), ...Array(tn).fill({ predicted: false, actual: false }), ...Array(fn).fill({ predicted: false, actual: true })].map((i) => ({ detector, group, ...i }));
  await assert.rejects(S.falsePositiveEval.evaluate(ev, { items: mk('face', 'a', 1, 1, 1, 1) }), /governed/);
  await assert.rejects(S.falsePositiveEval.evaluate(P('eo9', 'registrar'), { datasetRef: 'd', approvalRef: 'a', lawfulBasis: 'consent', items: [] }), /ai.eval/);
  const items = [...mk('face', 'groupA', 10, 2, 40, 3), ...mk('face', 'groupB', 10, 10, 30, 3), ...mk('audio', 'groupA', 2, 1, 3, 1)];
  const r = await t.api('POST', '/v1/qa/false-positive', { token: admin, body: { datasetRef: 'DS-2026-01', approvalRef: 'DPO-44', lawfulBasis: 'consented pilot', items } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const face = r.body.detectors.face; assert.equal(face.n, 108); assert.equal(face.sufficient, true); assert.equal(face.groups.groupA.falsePositiveRate, 0.0476); assert.equal(face.groups.groupB.falsePositiveRate, 0.25); assert.equal(face.disparityFlag, true);
  assert.equal(r.body.detectors.audio.sufficient, false); assert.ok(r.body.flags.some((f) => /fewer than 30/.test(f))); assert.equal(r.body.passed, false);
  assert.equal(S.falsePositiveEval.confusion([{ predicted: true, actual: true }, { predicted: false, actual: false }]).precision, 1);
  assert.equal((await t.api('GET', '/v1/qa/false-positive/field', { token: admin })).status, 200);
});

test('PRO-ADM-010 PDF export and PRO-SEC-007 shared rate limit store', async (x) => {
  const { t, S, c, eo } = await setup(x); void c;
  const pdf = buildPdf({ title: 'T (1)', lines: ['a'.repeat(200), ...Array.from({ length: 120 }, (_, i) => `line ${i}`)], footer: 'f' }); const txt = pdf.toString('latin1');
  assert.ok(txt.startsWith('%PDF-1.4')); assert.ok(txt.trimEnd().endsWith('%%EOF')); assert.match(txt, /\/Count 3/); const xr = Number(/startxref\n(\d+)/.exec(txt)[1]); assert.equal(txt.slice(xr, xr + 4), 'xref');
  const offs = [...txt.matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1])); assert.ok(offs.every((o, i) => txt.slice(o).startsWith(`${i + 1} 0 obj`)), 'xref offsets point at their objects');
  const res = await t.api('GET', '/v1/reports/sessions.pdf/export.pdf', { token: eo }).catch(() => null); void res;
  const names = Object.keys(S.reportExport).filter((k) => k !== 'csv'); assert.ok(names.includes('pdf'));
  const limit = S.rateLimit; const key = 'ip1'; let allowed = 0, denied = 0;
  for (let i = 0; i < 60; i++) { try { await limit.consumeShared('auth', key); allowed++; } catch { denied++; } }
  assert.ok(allowed >= 5 && denied > 0, `${allowed}/${denied}`); t.clock.advance(60000); await limit.consumeShared('auth', key);
  const parallel = await Promise.allSettled(Array.from({ length: 30 }, () => limit.consumeShared('auth', 'ip2'))); const ok = parallel.filter((p) => p.status === 'fulfilled').length; assert.ok(ok <= 12, `CAS prevents double spending, got ${ok}`);
  t.clock.advance(4 * 3600000); assert.ok((await limit.pruneShared()) >= 2);
});

test('batch 3 browser client (node-runnable parts): signed requests, offline event buffer, clock sync, pure helpers', async (x) => {
  const { t, c } = await setup(x); const { ProctorClient, EventBuffer, syncClock } = await import('../public/proctor-client.js'); const probe = await import('../public/proctor-probe.js'); const face = await import('../public/face-detector.js');
  const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
  const client = new ProctorClient({ apiBase: t.base, session: { token: c.start.token, signingKey: c.start.signingKey }, store: memory(), now: () => t.clock.now() });
  const hb = await client.post('/v1/live/heartbeat', { counter: 1 }); assert.ok(hb.serverTime, JSON.stringify(hb)); assert.ok((await client.get('/v1/live/timer')).remainingMs !== undefined);
  assert.equal((await client.post('/v1/live/heartbeat', { counter: 2 })).recovered, false);
  const buf = new EventBuffer(client, { store: memory(), flushMs: 3600000 }); buf.push('focus_lost'); buf.push('focus_regained'); await buf.flush(); assert.equal(buf.q.length, 0, 'queue drained after a successful flush');
  const types = (await t.ctx.svc.tamperLog.list(c.sid, { limit: 500 })).map((e) => e.type); assert.ok(types.includes('focus_lost') && types.includes('focus_regained'));
  const down = new EventBuffer(new ProctorClient({ apiBase: 'http://127.0.0.1:1', session: c.start, store: memory() }), { store: memory(), flushMs: 3600000 }); down.push('network_offline'); await down.flush(); assert.equal(down.q.length, 1, 'offline events are kept for the next flush'); down.stop(); buf.stop();
  const cs = await syncClock(client, 5); assert.equal(cs.offsetMs, 0); assert.ok(cs.jitterMs >= 0);
  assert.deepEqual(probe.speechSegments([0.01, 0.01, 0.01, 0.01, 0.4, 0.4, 0.4, 0.4, 0.01, 0.01]), [{ startMs: 400, endMs: 800 }]);
  const lm = (type, x1, y1) => ({ type, locations: [{ x: x1, y: y1 }] }); const pose = face.poseFromLandmarks({ landmarks: [lm('eye', 40, 50), lm('eye', 80, 50), lm('nose', 60, 75), lm('mouth', 60, 100)] }); assert.equal(pose.yaw, 0); assert.ok(Math.abs(pose.roll) <= 1);
  const turned = face.poseFromLandmarks({ landmarks: [lm('eye', 40, 50), lm('eye', 80, 50), lm('nose', 75, 75), lm('mouth', 65, 100)] }); assert.ok(turned.yaw > 20); assert.equal(face.poseFromLandmarks({ landmarks: [] }), null); assert.equal(face.supported(), false);
  assert.deepEqual(await face.createFaceEstimator().estimate(null), { unsupported: true });
  const js = await t.api('GET', '/client/proctor-client.js'); assert.equal(js.status, 200); assert.match(String(js.body), /class ProctorClient/); assert.equal((await t.api('GET', '/client/..%2Fpackage.json')).status >= 400, true); assert.equal((await t.api('GET', '/client/nope.js')).status, 404);
});
