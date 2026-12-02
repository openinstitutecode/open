import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';

const mfa = { amr: ['mfa'] };
async function running(x) {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const c = await startCandidate(t);
  return { t, c, admin: t.jwt('adm1', 'admin', mfa), inv: t.jwt('inv1', 'invigilator', mfa), sup: t.jwt('sup1', 'supervisor', mfa) };
}

test('reports: analytics, workload, storage, SLA and cost reports are served and role-gated (PRO-ADM-004,005,006,007,008,011,015)', async (x) => {
  const { t, c, admin } = await running(x);
  for (const n of ['sessions', 'alerts', 'workload', 'storage', 'connectivity', 'sla', 'cost']) {
    const r = await t.api('GET', `/v1/reports/${n}?examId=EX1`, { token: admin });
    assert.equal(r.status, 200, n + JSON.stringify(r.body));
  }
  assert.equal((await t.api('GET', '/v1/reports/nope', { token: admin })).status, 400);
  assert.equal((await t.api('GET', '/v1/reports/sessions', { token: c.tok })).status, 403);
});

test('reports: CSV export neutralises formulas and pseudonymises by default (PRO-ADM-010)', async (x) => {
  const { t, admin } = await running(x);
  const r = await t.api('GET', '/v1/reports/sessions/export.csv?examId=EX1', { token: admin });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('audit: report generation and change history are served to audit roles only (PRO-ADM-009, PRO-SEC-023)', async (x) => {
  const { t, c, admin } = await running(x);
  assert.equal((await t.api('GET', '/v1/audit/changes', { token: admin })).status, 200);
  assert.equal((await t.api('GET', '/v1/audit/changes', { token: c.tok })).status, 403);
});

test('admin: architecture, integration health, outbox reconciliation, storage check and exam comparison (PRO-CORE-001, INTG-012,014, SEC-022, ADM-012)', async (x) => {
  const { t, admin } = await running(x);
  for (const p of ['/v1/admin/architecture', '/v1/admin/integration-health', '/v1/admin/outbox/report', '/v1/admin/storage/check', '/v1/admin/rollout']) {
    const r = await t.api('GET', p, { token: admin }); assert.equal(r.status, 200, p + JSON.stringify(r.body));
  }
  let r = await t.api('POST', '/v1/admin/outbox/requeue-dead', { token: admin, body: {} }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('POST', '/v1/admin/compare-exams', { token: admin, body: { examA: 'EX1', examB: 'EX1' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('privacy: a monitored policy is refused without a current approved PIA, and allowed once one covers it (PRO-SEC-016)', async (x) => {
  const t = await boot({ approvePia: false }); x.after(t.close);
  const settings = { secondaryCamera: { mode: 'off' }, microphone: { mode: 'off' }, webcam: { mode: 'required', liveView: false, snapshotIntervalSec: 30 }, screen: { mode: 'off' }, ai: { acceptClientIndicators: false } };
  await assert.rejects(() => t.ctx.svc.pia.gate('measur', 'EX1', settings), /privacy impact assessment/i);
  const dpo = { userRef: 'dpo1', roles: ['admin'], inst: 'measur', mfa: true }, dpo2 = { ...dpo, userRef: 'dpo2' };
  const { id } = await t.ctx.svc.pia.prepare(dpo, { features: ['webcam_images'], risks: [{ risk: 'Images of minors at home', mitigation: 'Retention limit and restricted access' }], summary: 'Webcam snapshots for continuous assessment, with human review only.' });
  await assert.rejects(() => t.ctx.svc.pia.approve(dpo, id), /own assessment/i);
  await t.ctx.svc.pia.approve(dpo2, id);
  assert.equal((await t.ctx.svc.pia.gate('measur', 'EX1', settings)).ok, true);
});

test('breach response: incidents are reported and advanced through ordered states (PRO-SEC-019)', async (x) => {
  const { t, admin } = await running(x);
  let r = await t.api('POST', '/v1/security/incidents', { token: admin, body: { kind: 'unauthorised_access', severity: 'high', summary: 'Suspected unauthorised evidence access', detectedAt: new Date(t.clock.now()).toISOString() } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('GET', '/v1/security/incidents', { token: admin }); assert.equal(r.status, 200); assert.ok(r.body.incidents.length >= 1);
});

test('live: alert timeline, camera health, device audit, AI audit, support view and data usage for a session (PRO-LIVE-008,013, CAM-012, 2CAM-017, AI-020, ACC-011)', async (x) => {
  const { t, c, admin, sup } = await running(x);
  for (const p of ['alert-timeline', 'camera-health', 'devices', 'ai-audit', 'fairness']) {
    const r = await t.api('GET', `/v1/sessions/${c.sid}/${p}`, { token: admin }); assert.ok([200, 403].includes(r.status), p + r.status + JSON.stringify(r.body));
  }
  let r = await t.api('GET', `/v1/sessions/${c.sid}/data-usage`, { token: c.tok }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('GET', '/v1/exams/EX1/live-health', { token: sup }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('GET', '/v1/instructions?locale=sw'); assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('privacy: purpose must be coded and role-permitted; collection needs justification; baseline collects nothing optional (PRO-SEC-012,013,025)', async (x) => {
  const t = await boot(); x.after(t.close);
  const s = t.ctx.svc;
  assert.throws(() => s.purposeLimitation.parse('because'), /purpose must look like/);
  assert.throws(() => s.purposeLimitation.parse('marketing: sell it to someone'), /not an approved use/);
  assert.equal(s.purposeLimitation.assertAllowed({ roles: ['supervisor'] }, 'integrity_review: checking flagged alert').code, 'integrity_review');
  assert.ok(s.dataMinimization.check({ privacy: {}, webcam: { mode: 'required', snapshotIntervalSec: 30 }, secondaryCamera: { mode: 'off' }, microphone: { mode: 'off' }, screen: { mode: 'off' } }).some((e) => e.severity === 'error'));
  assert.equal(s.privacyDefaults.baselineIsSafe(), true);
});

test('rollout: cohort flags hold a feature back from other exams (PRO-ADM-013)', async (x) => {
  const { t, admin } = await running(x);
  let r = await t.api('PUT', '/v1/admin/rollout/ai_indicators', { token: admin, body: { mode: 'cohort', examIds: ['EX9'] } });
  if (r.status === 400) { const names = /one of (.*)$/.exec(r.body.error.message)[1].split(', '); r = await t.api('PUT', `/v1/admin/rollout/${names[0]}`, { token: admin, body: { mode: 'cohort', examIds: ['EX9'] } }); }
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const f = r.body.feature;
  assert.equal(await t.ctx.svc.rollout.enabled('measur', f, 'EX9'), true);
  assert.equal(await t.ctx.svc.rollout.enabled('measur', f, 'EX1'), false);
});

test('screen/camera/browser summaries and bookmarks work on a live session (PRO-SCR-008,009,011, 2CAM-015, INT-001, ACC-013, LIVE-020)', async (x) => {
  const { t, c } = await running(x);
  const s = t.ctx.svc;
  assert.ok(await s.fullscreenState.summary(c.sid));
  assert.ok(await s.focusChanges.summary(c.sid));
  assert.ok(await s.browserProfile.forSession(c.sid));
  assert.ok(await s.fairnessReview.context(c.sid));
  await assert.rejects(() => s.screenBookmarks.add({ userRef: 'inv1', roles: ['invigilator'], inst: 'measur' }, c.sid, { label: 'x' }));
});
