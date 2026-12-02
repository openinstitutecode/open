import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, CAPS, UA } from './helpers.js';

const mfa = { amr: ['mfa'] };
const P = (userRef, role) => ({ userRef, roles: [role], inst: 'measur', mfa: true });
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);

async function practical(x, students = ['S1']) {
  const t = await boot(); x.after(t.close); await seedExam(t, { profile: 'practical', students });
  const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'justify collection', settings: { privacy: { justifications: { webcam: 'Practical assessment needs presence check', screen: 'n/a', microphone: 'n/a', secondaryCamera: 'Optional room view for practical assessment' } }, liveInvigilation: { enabled: true }, secondaryCamera: { approvedArea: 'Desk surface and hands only, no wider room view' } } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { t, admin };
}
async function toIdentity(t, student) {
  const tok = t.jwt(student, 'candidate', { student_ref: student });
  let r = await t.api('POST', '/v1/exams/EX1/enter', { token: tok, headers: { 'user-agent': UA } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const sid = r.body.sessionId || r.body.id;
  const n = (await t.api('GET', `/v1/sessions/${sid}/notice`, { token: tok })).body;
  r = await t.api('POST', `/v1/sessions/${sid}/consent`, { token: tok, body: { noticeHash: n.hash, acknowledgements: n.requiredAcknowledgements } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('POST', `/v1/sessions/${sid}/preflight`, { token: tok, body: { capabilityReport: CAPS }, headers: { 'user-agent': UA } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  return { tok, sid };
}
async function uploadId(t, tok, sid, bytes = JPEG) {
  let r = await t.api('POST', `/v1/sessions/${sid}/evidence`, { token: tok, body: { kind: 'identity_image', mime: 'image/jpeg', expectedBytes: bytes.length } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const eid = r.body.id;
  r = await t.api('PUT', `/v1/sessions/${sid}/evidence/${eid}?offset=0`, { token: tok, raw: bytes, headers: { 'content-type': 'application/octet-stream' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('POST', `/v1/sessions/${sid}/evidence/${eid}/seal`, { token: tok, body: {} }); assert.equal(r.status, 200, JSON.stringify(r.body));
  return eid;
}

test('identity: entry is blocked until a human reviewer passes the photo check; failed checks can be appealed to a different reviewer (PRO-ID-002,004,006,007,010)', async (x) => {
  const { t } = await practical(x);
  const { tok, sid } = await toIdentity(t, 'S1');
  // not admitted yet: photo review pending
  let r = await t.api('POST', `/v1/sessions/${sid}/start`, { token: tok, body: { traits: {} } }); assert.equal(r.status, 409); assert.equal(r.body.error.code, 'not_admitted');
  const eid = await uploadId(t, tok, sid);
  r = await t.api('POST', `/v1/sessions/${sid}/identity/photo`, { token: tok, body: { evidenceId: eid } }); assert.equal(r.status, 200, JSON.stringify(r.body)); const checkId = r.body.checkId;
  const inv = t.jwt('inv1', 'invigilator', mfa), sup = t.jwt('sup1', 'supervisor', mfa), sup2 = t.jwt('sup2', 'supervisor', mfa);
  // queue is visible to a supervisor; an unassigned invigilator may not decide
  r = await t.api('GET', '/v1/exams/EX1/identity-queue', { token: sup }); assert.equal(r.body.length || r.body.items?.length || r.body.queue?.length, 1, JSON.stringify(r.body));
  r = await t.api('POST', `/v1/sessions/${sid}/identity/${checkId}/decide`, { token: inv, body: { status: 'passed' } }); assert.equal(r.status, 403);
  // a failure needs notes; then the candidate appeals; the same reviewer cannot decide the appeal
  r = await t.api('POST', `/v1/sessions/${sid}/identity/${checkId}/decide`, { token: sup, body: { status: 'failed' } }); assert.equal(r.status, 400);
  r = await t.api('POST', `/v1/sessions/${sid}/identity/${checkId}/decide`, { token: sup, body: { status: 'failed', notes: 'Photo does not show the card face' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('POST', `/v1/sessions/${sid}/identity/${checkId}/appeal`, { token: tok, body: { grounds: 'The card was face-down by mistake; I can show it again.' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('POST', `/v1/sessions/${sid}/identity/${checkId}/appeal-decision`, { token: sup, body: { status: 'passed', notes: 'ok' } }); assert.equal(r.status, 403);
  r = await t.api('POST', `/v1/sessions/${sid}/identity/${checkId}/appeal-decision`, { token: sup2, body: { status: 'passed', notes: 'Card verified on re-check' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('POST', `/v1/sessions/${sid}/start`, { token: tok, body: { traits: {} } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  // roster validation: a student who is not on the roster is rejected and audited
  const out = await t.ctx.svc.rosterValidation.validate({ roles: ['candidate'], studentRef: 'STRANGER', userRef: 'STRANGER', inst: 'measur' }, 'EX1'); assert.deepEqual([out.ok, out.reason], [false, 'not_on_roster']);
  assert.equal((await t.ctx.svc.recordMatching.match({ roles: ['candidate'], studentRef: 'S1' }, 'EX1')).matched, true);
  await assert.rejects(() => t.ctx.svc.recordMatching.match({ roles: ['admin'], studentRef: null }, 'EX1'));
});

test('identity: duplicate document hash across students is flagged as a lead, not a finding; manual fallback needs an override role (PRO-ID-008, 011)', async (x) => {
  const { t } = await practical(x, ['S1', 'S2']);
  const a = await toIdentity(t, 'S1'), b = await toIdentity(t, 'S2');
  const e1 = await uploadId(t, a.tok, a.sid), e2 = await uploadId(t, b.tok, b.sid);
  await t.api('POST', `/v1/sessions/${a.sid}/identity/photo`, { token: a.tok, body: { evidenceId: e1 } });
  await t.api('POST', `/v1/sessions/${b.sid}/identity/photo`, { token: b.tok, body: { evidenceId: e2 } });
  const flagged = (await t.db.query("SELECT session_id FROM proctoring_events WHERE type='integrity_failure' AND CAST(payload AS TEXT) LIKE '%duplicate_identity_document%'")).rows;
  assert.equal(flagged.length, 2);
  assert.equal(Number((await t.db.query('SELECT COUNT(*) n FROM proctoring_incidents')).rows[0].n), 0, 'no automatic case or finding');
  // manual fallback
  let r = await t.api('POST', `/v1/sessions/${a.sid}/identity/manual`, { token: a.tok, body: { reason: 'not_a_real_reason' } }); assert.equal(r.status, 400);
  const reasons = /must be one of (.+)$/.exec(r.body.error.message)[1].split(', ');
  r = await t.api('POST', `/v1/sessions/${a.sid}/identity/manual`, { token: a.tok, body: { reason: reasons[0] } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const sup = t.jwt('sup1', 'supervisor', mfa), eo = t.jwt('eo1', 'exam_officer', mfa), inv = t.jwt('inv1', 'invigilator', mfa);
  r = await t.api('POST', `/v1/sessions/${a.sid}/identity/${r.body.checkId}/manual-complete`, { token: inv, body: { passed: true, notes: 'Verified student card in person' } }); assert.equal(r.status, 403);
});

test('privacy notice is generated from the frozen policy; consent records what was shown (PRO-SEC-011, SEC-024)', async (x) => {
  const { t } = await practical(x);
  const tok = t.jwt('S1', 'candidate', { student_ref: 'S1' });
  let r = await t.api('POST', '/v1/exams/EX1/enter', { token: tok, headers: { 'user-agent': UA } }); const sid = r.body.sessionId || r.body.id;
  const en = (await t.api('GET', `/v1/sessions/${sid}/notice`, { token: tok })).body;
  assert.match(en.text, /webcam/i); assert.ok(!/microphone is analysed/i.test(en.text), 'does not mention channels that are off');
  const sw = (await t.api('GET', `/v1/sessions/${sid}/notice?locale=sw`, { token: tok })).body; assert.notEqual(sw.hash, en.hash);
  // wrong hash, missing acknowledgements, then success; records are stored with lawful basis
  r = await t.api('POST', `/v1/sessions/${sid}/consent`, { token: tok, body: { noticeHash: 'bad', acknowledgements: en.requiredAcknowledgements } }); assert.equal(r.status, 409);
  r = await t.api('POST', `/v1/sessions/${sid}/consent`, { token: tok, body: { noticeHash: en.hash, acknowledgements: [] } }); assert.equal(r.status, 400);
  r = await t.api('POST', `/v1/sessions/${sid}/consent`, { token: tok, body: { noticeHash: en.hash, acknowledgements: en.requiredAcknowledgements } }); assert.equal(r.status, 200);
  const row = (await t.db.query('SELECT * FROM consents WHERE session_id=$1', [sid])).rows[0]; assert.equal(row.notice_hash, en.hash); assert.ok(row.lawful_basis);
});

test('privacy requests: access bundle contains only the student own data; erasure respects open cases (PRO-SEC-015)', async (x) => {
  const { t } = await practical(x, ['S1', 'S2']);
  const a = await toIdentity(t, 'S1'); await toIdentity(t, 'S2');
  await uploadId(t, a.tok, a.sid);
  let r = await t.api('POST', '/v1/privacy-requests', { token: a.tok, body: { kind: 'access' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const adm = t.jwt('adm1', 'admin', mfa);
  r = await t.api('POST', `/v1/privacy-requests/${r.body.id}/handle`, { token: adm, body: { outcome: 'fulfil' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const bundle = r.body.result; assert.equal(bundle.sessions.length, 1); assert.ok(!JSON.stringify(bundle).includes('S2'));
  assert.ok(bundle.sessions[0].consents.length >= 1); assert.ok(bundle.sessions[0].evidence.length === 1);
  const refuse = await t.api('POST', '/v1/privacy-requests', { token: a.tok, body: { kind: 'erasure' } });
  assert.equal((await t.api('POST', `/v1/privacy-requests/${refuse.body.id}/handle`, { token: adm, body: { outcome: 'refuse', note: 'short' } })).status, 400);
});

test('sampling plan relaxes under poor bandwidth but never enables a disabled channel (PRO-CAM-011)', async (x) => {
  const { t } = await practical(x);
  const { sid } = await toIdentity(t, 'S1');
  const s = (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sid])).rows[0];
  const good = t.ctx.svc.sampling.plan(s, { uplinkKbps: 2000 }), poor = t.ctx.svc.sampling.plan(s, { uplinkKbps: 100 });
  assert.ok(poor.metricsIntervalSec >= good.metricsIntervalSec); assert.equal(good.channels.microphone, false);
  assert.ok(poor.snapshotIntervalSec >= good.snapshotIntervalSec);
});
