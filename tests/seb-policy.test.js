import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, CAPS, UA } from './helpers.js';
import { expectedHeader } from '../src/services/seb/PRO-SEB-004.key-verification.js';

const SEB_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 SEB/3.8.0 Chrome/120';
const KEY = 'ab'.repeat(32);

async function sebSetup(t) {
  await seedExam(t, { profile: 'high_stakes' });
  const admin = t.jwt('adm1', 'admin', { amr: ['mfa'] });
  let r = await t.api('POST', '/v1/seb-keys', { token: admin, body: { examId: 'EX1', kind: 'browser_exam_key', keyHex: KEY, label: 'v1' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // data-minimisation gate: collecting webcam/mic/screen needs a written justification in the policy
  r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'institution', scopeRef: 'measur', changeNote: 'justify collection', settings: { privacy: { justifications: { webcam: 'Identity and presence for high-stakes exams', microphone: 'Detect assistance in the room', screen: 'Detect use of other applications' } } } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const cand = t.jwt('S1', 'candidate', { student_ref: 'S1' });
  r = await t.api('POST', '/v1/exams/EX1/enter', { token: cand, headers: { 'user-agent': SEB_UA } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { admin, cand, sid: r.body.sessionId || r.body.id };
}

test('SEB: normal browser claiming SEB without a valid key is refused; correct key accepted (PRO-SEB-001,004,005,016,017)', async (x) => {
  const t = await boot(); x.after(t.close);
  const { cand, sid } = await sebSetup(t);
  const url = `http://localhost/v1/sessions/${sid}/seb-check`;
  // 1. plain browser
  let r = await t.api('POST', `/v1/sessions/${sid}/seb-check`, { token: cand, headers: { 'user-agent': UA } });
  assert.equal(r.status, 403); assert.equal(r.body.reason, 'seb_not_detected');
  // 2. spoofed User-Agent, no hash
  r = await t.api('POST', `/v1/sessions/${sid}/seb-check`, { token: cand, headers: { 'user-agent': SEB_UA } });
  assert.equal(r.status, 403);
  // 3. hash for the wrong URL
  r = await t.api('POST', `/v1/sessions/${sid}/seb-check`, { token: cand, headers: { 'user-agent': SEB_UA, 'x-safeexambrowser-requesthash': expectedHeader('http://localhost/other', KEY) } });
  assert.equal(r.status, 403);
  // 4. correct key + URL
  r = await t.api('POST', `/v1/sessions/${sid}/seb-check`, { token: cand, headers: { 'user-agent': SEB_UA, 'x-safeexambrowser-requesthash': expectedHeader(url, KEY) } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const ev = (await t.db.query("SELECT type FROM proctoring_events WHERE session_id=$1 AND type LIKE 'seb_%'", [sid])).rows.map((e) => e.type);
  assert.ok(ev.includes('seb_verified')); assert.ok(ev.some((e) => e !== 'seb_verified'), 'failures are logged as events');
});

test('SEB: too-old version and revoked key are rejected (PRO-SEB-006, 016)', async (x) => {
  const t = await boot(); x.after(t.close);
  const { admin, cand, sid } = await sebSetup(t);
  const url = `http://localhost/v1/sessions/${sid}/seb-check`;
  let r = await t.api('POST', `/v1/sessions/${sid}/seb-check`, { token: cand, headers: { 'user-agent': SEB_UA.replace('3.8.0', '2.0.0'), 'x-safeexambrowser-requesthash': expectedHeader(url, KEY) } });
  assert.equal(r.status, 403); assert.equal(r.body.reason, 'seb_version_too_old');
  const id = (await t.db.query('SELECT id FROM seb_config_registry')).rows[0].id;
  await t.ctx.svc.configIntegrity.setStatus({ userRef: 'adm1', roles: ['admin'], inst: 'measur', mfa: true }, id, 'revoked');
  r = await t.api('POST', `/v1/sessions/${sid}/seb-check`, { token: cand, headers: { 'user-agent': SEB_UA, 'x-safeexambrowser-requesthash': expectedHeader(url, KEY) } });
  assert.equal(r.status, 403);
});

test('SEB: generated config is a plist and never embeds the keys (PRO-SEB-002,003)', async (x) => {
  const t = await boot(); x.after(t.close);
  const { cand, sid } = await sebSetup(t);
  const link = await t.api('GET', '/v1/exams/EX1/seb-launch', { token: cand });
  assert.equal(link.status, 200, JSON.stringify(link.body));
  const lt = new URL(link.body.configUrl || link.body.url || link.body.httpsUrl || Object.values(link.body).find((v) => /lt=/.test(String(v)))).searchParams.get('lt');
  const cfg = await t.api('GET', `/v1/exams/EX1/seb-config?lt=${lt}`);
  assert.equal(cfg.status, 200);
  assert.match(String(cfg.body), /<plist/); assert.ok(!String(cfg.body).includes(KEY));
});

test('policy inheritance: later levels override, locked keys cannot be loosened without an approved exception (PRO-CORE-003,005,009, SEC-010)', async (x) => {
  const t = await boot(); x.after(t.close);
  await seedExam(t, { profile: 'continuous_assessment' });
  const admin = t.jwt('adm1', 'admin', { amr: ['mfa'] });
  let r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'institution', scopeRef: 'measur', settings: { webcam: { mode: 'required' } }, lockedKeys: ['webcam.mode'], changeNote: 'institution baseline' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', settings: { webcam: { mode: 'off' } }, changeNote: 'try to loosen' } });
  assert.equal(r.status, 200);
  const res = await t.ctx.svc.policyInheritance.resolve({ institutionId: 'measur', examId: 'EX1', studentRef: 'S1' });
  assert.equal(res.settings.webcam.mode, 'required', 'locked key survives a lower-level override');
  assert.ok(JSON.stringify(res.conflicts || res.blocked || res.sources).length > 2);
  // versioned and stale-write protected
  const h = await t.api('GET', `/v1/policies/${r.body.id}/history`, { token: admin });
  assert.equal(h.body.versions.length, 1);
  r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', settings: { webcam: { mode: 'optional' } }, changeNote: 'again', expectedVersion: 0 } });
  assert.equal(r.status, 409);
  // invalid policy rejected
  r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', settings: { webcam: { mode: 'sometimes' } }, changeNote: 'bad value' } });
  assert.equal(r.status, 400);
});

test('MFA is required for privileged roles (PRO-SEC-002)', async (x) => {
  const t = await boot(); x.after(t.close);
  const r = await t.api('PUT', '/v1/policies', { token: t.jwt('adm1', 'admin'), body: { level: 'exam', scopeRef: 'EX1', settings: {}, changeNote: 'no mfa here' } });
  assert.equal(r.status, 403);
});
