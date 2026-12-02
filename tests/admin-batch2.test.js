import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';

const mfa = { amr: ['mfa'] };
const J = { webcam: 'Presence check during the assessment' };

test('policy preview is a rolled-back dry run that shows the effective result, loosened controls and problems (PRO-ADM-001)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const admin = t.jwt('adm1', 'admin', mfa);
  const before = (await t.db.query('SELECT COUNT(*) AS n FROM proctoring_policy_versions')).rows[0].n;
  let r = await t.api('POST', '/v1/policies/preview', { token: admin, body: { level: 'exam', scopeRef: 'EX1', settings: { webcam: { mode: 'required', snapshotIntervalSec: 60 }, privacy: { justifications: J } } } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.wouldSave, true);
  assert.ok(r.body.changes.some((c) => c.path === 'webcam.mode' && c.b === 'required'));
  assert.equal(r.body.effective.webcam.mode, 'required');
  assert.equal((await t.db.query('SELECT COUNT(*) AS n FROM proctoring_policy_versions')).rows[0].n, before, 'nothing was saved');
  const live = await t.api('GET', '/v1/policies/EX1/history', { token: admin }); assert.ok(live.status === 200 || live.status === 404);
  r = await t.api('POST', '/v1/policies/preview', { token: admin, body: { level: 'exam', scopeRef: 'EX1', settings: { webcam: { mode: 'sometimes' } } } });
  assert.equal(r.body.wouldSave, false, JSON.stringify(r.body));
  assert.equal((await t.api('POST', '/v1/policies/preview', { token: t.jwt('inv1', 'invigilator', mfa), body: { level: 'exam', scopeRef: 'EX1', settings: {} } })).status, 403);
});

test('templates are validated, versioned, applied through the normal policy save and retired (PRO-ADM-002)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const admin = t.jwt('adm1', 'admin', mfa);
  let r = await t.api('POST', '/v1/policy-templates', { token: admin, body: { name: 'Bad', settings: { webcam: { mode: 'nope' } } } }); assert.equal(r.status, 400);
  r = await t.api('POST', '/v1/policy-templates', { token: admin, body: { name: 'Open-book quiz', description: 'Light touch', settings: { session: { maxPauses: 3 } } } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const tid = r.body.id;
  r = await t.api('POST', '/v1/policy-templates', { token: admin, body: { name: 'Open-book quiz', settings: { session: { maxPauses: 4 } } } }); assert.equal(r.body.version, 2); assert.equal(r.body.id, tid);
  r = await t.api('POST', `/v1/policy-templates/${tid}/apply`, { token: admin, body: { examId: 'EX1' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const snap = await t.ctx.svc.policyInheritance.resolve({ institutionId: 'measur', examId: 'EX1', studentRef: 'S1' });
  assert.equal(snap.settings.session.maxPauses, 4);
  assert.equal((await t.api('GET', '/v1/policy-templates', { token: admin })).body.templates.length, 1);
  assert.equal((await t.api('DELETE', `/v1/policy-templates/${tid}`, { token: admin })).status, 200);
  assert.equal((await t.api('GET', '/v1/policy-templates', { token: admin })).body.templates.length, 0);
});

test('device compatibility report counts real preflight outcomes (PRO-ADM-003)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t, { students: ['S1', 'S2'] });
  await startCandidate(t, { student: 'S1' });
  const r = await t.api('GET', '/v1/reports/device-compatibility?examId=EX1', { token: t.jwt('adm1', 'admin', mfa) });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.sessions, 1); assert.equal(r.body.cannotEnter, 0);
});

test('Kenya DPA alignment self-assessment reflects the live configuration (PRO-SEC-017)', async (x) => {
  const t = await boot(); x.after(t.close);
  const dpo = t.jwt('dpo1', 'admin', mfa);
  let r = await t.api('GET', '/v1/privacy/kenya-dpa', { token: dpo }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.notLegalAdvice, true); assert.equal(r.body.controls.find((c) => c.id === 'dpia').status, 'in_place');
  const t2 = await boot({ PROCTOR_REQUIRE_PIA: '0' }); x.after(t2.close);
  r = await t2.api('GET', '/v1/privacy/kenya-dpa', { token: t2.jwt('dpo1', 'admin', mfa) });
  assert.equal(r.body.controls.find((c) => c.id === 'dpia').status, 'gap');
});

test('API contract is generated from the live route table (PRO-INTG-001)', async (x) => {
  const t = await boot(); x.after(t.close);
  const r = await t.api('GET', '/v1/integration/contract', { token: t.jwt('portal', 'service') });
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300)); assert.equal(r.body.openapi, '3.0.3');
  assert.ok(r.body.paths['/v1/live/events'].post['x-session-action']); assert.ok(r.body.paths['/v1/exams/{examId}/enter'] || r.body.paths['/v1/exams/{id}/enter']);
  assert.ok(Object.keys(r.body.paths).length > 120);
});

test('PostgreSQL status and the production readiness gate fail closed on a test configuration (PRO-INTG-011, PRO-QA-015)', async (x) => {
  const t = await boot(); x.after(t.close);
  const admin = t.jwt('adm1', 'admin', mfa);
  let r = await t.api('GET', '/v1/admin/postgres', { token: admin }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.upToDate, true);
  r = await t.api('GET', '/v1/admin/production-readiness', { token: admin }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.ready, false); assert.ok(r.body.failing.includes('database') || r.body.failing.includes('https'));
  assert.ok(r.body.checks.find((c) => c.id === 'jwt_secret').ok);
  assert.equal((await t.api('GET', '/v1/admin/production-readiness', { token: t.jwt('inv1', 'invigilator', mfa) })).status, 403);
});
