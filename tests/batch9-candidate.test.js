import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';
import { uid, inv, rejects } from './b8-helpers.js';
import { judgeFrame } from '../src/services/b9/PRO-B9-CAN-013.secondary-camera-preview.js';
import { expectedHeader } from '../src/services/seb/PRO-SEB-004.key-verification.js';
import { sha256 } from '../src/kernel/util.js';

const mfa = { amr: ['mfa'] };
const J = { webcam: 'Presence check during the assessment', screen: 'Detect use of other applications', microphone: 'Detect help in the room', secondaryCamera: 'Desk view for the practical task' };
async function setup(x, settings = {}, { start = true } = {}) {
  const t = await boot(); x.after(t.close); await seedExam(t, { students: ['S1', 'S2'] });
  const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'batch 9 tests', settings: { privacy: { justifications: J }, ...settings } } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = start ? await startCandidate(t) : null;
  if (c) await t.db.query('INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)', [uid(), 'EX1', c.sid, 'inv1', 'sup1', new Date(t.clock.now()).toISOString()]);
  const cand = t.jwt('S1', 'candidate', { student_ref: 'S1' }); const staff = (who, role) => t.jwt(who, role, mfa);
  return { t, c, cand, staff, admin };
}
const GOOD_GRID = Array.from({ length: 144 }, (_, i) => 90 + ((i * 37) % 80));
const frame = (o = {}) => ({ width: 1280, height: 720, fps: 24, frames: 40, brightness: GOOD_GRID.reduce((a, b) => a + b, 0) / 144, sharpness: 120, grid: GOOD_GRID, ...o });

test('pairing page: status, a code that is rate limited, replacing a phone needs consent, and the phone can be removed before the exam only (PRO-B9-CAN-012)', async (x) => {
  const { t, c, cand } = await setup(x, { webcam: { mode: 'optional' }, secondaryCamera: { mode: 'optional', approvedArea: 'Desk surface and hands only' } });
  const base = `/v1/b8/me/sessions/${c.sid}/secondary/pairing`; let r = await t.api('GET', base, { token: cand }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.stage, 'not_paired'); assert.equal(r.body.required, false);
  r = await t.api('POST', base, { token: cand, body: {} }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.match(r.body.url, /\/pair#/); assert.ok(r.body.expiresInSec > 0);
  assert.equal((await t.api('GET', base, { token: cand })).body.stage, 'waiting_for_phone');
  const token = r.body.url.split('#')[1]; const phone = await t.api('POST', '/v1/pair/redeem', { body: { token, label: 'Redmi Note', traits: { ua: 'phone' } } }); assert.equal(phone.status, 200, JSON.stringify(phone.body));
  r = await t.api('GET', base, { token: cand }); assert.equal(r.body.stage, 'paired'); assert.equal(r.body.device.label, 'Redmi Note');
  r = await t.api('POST', base, { token: cand, body: {} }); assert.equal(r.status, 409); assert.equal(r.body.error?.code ?? r.body.code, 'already_paired');
  r = await t.api('POST', base, { token: cand, body: { replace: true } }); assert.equal(r.status, 200, 'optional camera may be replaced');
  assert.equal((await t.api('GET', base, { token: t.jwt('S2', 'candidate', { student_ref: 'S2' }) })).status, 403, 'another candidate cannot see it');
  r = await t.api('POST', `${base}/remove`, { token: cand, body: {} }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal((await t.api('GET', base, { token: cand })).body.stage === 'paired', false);
  let last; for (let i = 0; i < 6; i++) last = await t.api('POST', base, { token: cand, body: { replace: true } }); assert.equal(last.status, 409); assert.equal(last.body.error?.code ?? last.body.code, 'too_many_codes');
  const h = await t.api('GET', `${base}/history`, { token: cand }); assert.ok(h.body.items.some((i) => i.action === 'code_refused') || h.body.items.length >= 6);
});

test('pairing page: off means nothing to do, and a required camera cannot be removed during the exam (PRO-B9-CAN-012)', async (x) => {
  const a = await setup(x, {}); let r = await a.t.api('GET', `/v1/b8/me/sessions/${a.c.sid}/secondary/pairing`, { token: a.cand }); assert.equal(r.body.stage, 'not_needed'); r = await a.t.api('POST', `/v1/b8/me/sessions/${a.c.sid}/secondary/pairing`, { token: a.cand, body: {} }); assert.equal(r.status, 409); assert.equal(r.body.error?.code ?? r.body.code, 'secondary_not_enabled');
  const b = await setup(x, { webcam: { mode: 'optional' }, secondaryCamera: { mode: 'optional', approvedArea: 'Desk surface and hands only' } });
  const sid = b.c.sid; const base = `/v1/b8/me/sessions/${sid}/secondary/pairing`; r = await b.t.api('POST', base, { token: b.cand, body: {} }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const ph = await b.t.api('POST', '/v1/pair/redeem', { body: { token: r.body.url.split('#')[1], label: 'P', traits: { ua: 'p' } } }); assert.equal(ph.status, 200);
  const snap = JSON.parse((await b.t.db.query('SELECT policy_snapshot FROM proctoring_sessions WHERE id=$1', [sid])).rows[0].policy_snapshot); snap.secondaryCamera.mode = 'required'; await b.t.db.query('UPDATE proctoring_sessions SET policy_snapshot=$1 WHERE id=$2', [JSON.stringify(snap), sid]);
  r = await b.t.api('POST', `${base}/remove`, { token: b.cand, body: {} }); assert.equal(r.status, 409); assert.equal(r.body.error?.code ?? r.body.code, 'camera_required_during_exam');
  r = await b.t.api('POST', base, { token: b.cand, body: { replace: true } }); assert.equal(r.status, 409); assert.equal(r.body.error?.code ?? r.body.code, 'replace_during_exam');
});

test('preview: the phone reports numbers, the server judges them, and confirmation needs a recent good measurement (PRO-B9-CAN-013)', async (x) => {
  const { t, c, cand } = await setup(x, { webcam: { mode: 'optional' }, secondaryCamera: { mode: 'optional', approvedArea: 'Desk surface and hands only' } });
  const pr = await t.api('POST', `/v1/b8/me/sessions/${c.sid}/secondary/pairing`, { token: cand, body: {} }); const phone = await t.api('POST', '/v1/pair/redeem', { body: { token: pr.body.url.split('#')[1], label: 'Phone', traits: { ua: 'p' } } }); const live2 = t.live(phone.body);
  const prev = `/v1/b8/me/sessions/${c.sid}/secondary/preview`; let r = await t.api('GET', prev, { token: cand }); assert.equal(r.body.measurement, null); assert.match(r.body.message, /Waiting/);
  assert.equal((await t.api('POST', `${prev}/confirm`, { token: cand, body: { areaVisible: true } })).status, 409);
  r = await live2('POST', '/v1/live/companion/frame-check', frame({ brightness: 20, grid: Array(144).fill(15) })); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.ok, false); assert.ok(r.body.problems.some((p) => p.code === 'too_dark'));
  r = await t.api('POST', `${prev}/confirm`, { token: cand, body: { areaVisible: true } }); assert.equal(r.body.error?.code ?? r.body.code, 'measurement_not_ok');
  r = await live2('POST', '/v1/live/companion/frame-check', frame()); assert.equal(r.body.ok, true, JSON.stringify(r.body));
  r = await t.api('GET', prev, { token: cand }); assert.equal(r.body.canConfirm, true); assert.equal(r.body.measurement.miniPreview.values.length, 144); assert.ok(r.body.diagramSvg.startsWith('<svg'));
  assert.equal((await t.api('POST', `${prev}/confirm`, { token: cand, body: { areaVisible: false } })).status, 400);
  r = await t.api('POST', `${prev}/confirm`, { token: cand, body: { areaVisible: true } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.confirmed, true);
  t.clock.advance(200000); r = await t.api('GET', prev, { token: cand }); assert.equal(r.body.measurement.fresh, false); assert.equal(r.body.canConfirm, false);
  assert.equal((await live2('POST', '/v1/live/companion/frame-check', { ...frame(), grid: [1, 2] })).status, 400);
  assert.equal((await c.live('POST', '/v1/live/companion/frame-check', frame())).status, 403, 'the laptop is not the second camera');
  assert.equal((await live2('POST', '/v1/live/companion/frame-check', frame({ brightness: 250 }))).body.problems.some((p) => p.code === 'inconsistent_report'), true);
});

test('preview: every judging rule fires on its own measurement (PRO-B9-CAN-013)', () => {
  const base = { width: 1280, height: 720, fps: 24, brightness: 120, contrast: 40, sharpness: 120, gridDarkFraction: 0 }; assert.equal(judgeFrame(base).ok, true);
  for (const [patch, code] of [[{ width: 320, height: 240 }, 'resolution_low'], [{ fps: 3 }, 'fps_low'], [{ brightness: 30 }, 'too_dark'], [{ brightness: 240 }, 'too_bright'], [{ contrast: 3 }, 'flat_image'], [{ sharpness: 10 }, 'blurry'], [{ gridDarkFraction: 0.9 }, 'mostly_dark']]) assert.ok(judgeFrame({ ...base, ...patch }).problems.some((p) => p.code === code), code);
});

test('SEB page: not required, a normal browser fails with guidance and is never downgraded, and the exam key from a SEB-like request passes (PRO-B9-CAN-014)', async (x) => {
  const a = await setup(x, {}); let r = await a.t.api('GET', `/v1/b8/me/sessions/${a.c.sid}/seb`, { token: a.cand }); assert.equal(r.body.required, false);
  const b = await setup(x, { webcam: { mode: 'optional' }, lockdown: { mode: 'seb', minSebVersion: '3.5.0', allowedOs: ['windows', 'macos'] } }, { start: false });
  const sid = (await b.t.api('POST', '/v1/exams/EX1/enter', { token: b.cand, headers: { 'user-agent': 'x' } })).body.sessionId; const base = `/v1/b8/me/sessions/${sid}/seb`;
  r = await b.t.api('GET', base, { token: b.cand }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.required, true); assert.equal(r.body.state, 'not_checked');
  r = await b.t.api('POST', `${base}/verify`, { token: b.cand, body: {} }); assert.equal(r.status, 200); assert.equal(r.body.ok, false); assert.equal(r.body.reason, 'seb_not_detected'); assert.equal(r.body.downgradeAllowed, false); assert.match(r.body.guidance, /Safe Exam Browser/);
  for (let i = 0; i < 2; i++) r = await b.t.api('POST', `${base}/verify`, { token: b.cand, body: {} }); assert.equal(r.body.supportOffered, true); assert.equal((await b.t.api('GET', base, { token: b.cand })).body.state, 'failed');
  for (let i = 0; i < 8; i++) r = await b.t.api('POST', `${base}/verify`, { token: b.cand, body: {} }); assert.equal(r.status, 409); assert.equal(r.body.error?.code ?? r.body.code, 'too_many_checks');
  const key = sha256('b9-seb-key'); await b.t.ctx.svc.configIntegrity.register(b.staff('adm1', 'admin'), { examId: 'EX1', kind: 'browser_exam_key', keyHex: key, label: 'test key' }).catch(async () => b.t.db.query("INSERT INTO seb_config_registry (id,exam_id,key_kind,key_hex,label,status,registered_by,created_at) VALUES ($1,'EX1','browser_exam_key',$2,'k','active','adm1',$3)", [uid(), key, new Date(b.t.clock.now()).toISOString()]));
  const url = `${b.t.ctx.config.publicBaseUrl}${base}/verify`; const sebHeaders = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) SEB/3.6.0', 'x-safeexambrowser-requesthash': expectedHeader(url, key) };
  r = await b.t.api('POST', `${base}/verify`, { token: b.cand, body: {}, headers: sebHeaders }); assert.equal(r.status, 409, 'attempt cap still applies'); b.t.clock.advance(11 * 60000);
  r = await b.t.api('POST', `${base}/verify`, { token: b.cand, body: {}, headers: sebHeaders }); assert.equal(r.body.ok, true, JSON.stringify(r.body)); assert.equal(r.body.admit, true); assert.equal((await b.t.api('GET', base, { token: b.cand })).body.state, 'verified');
  r = await b.t.api('GET', `${base}/launch`, { token: b.cand }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.match(r.body.sebUrl, /^seb:\/\//);
  r = await b.t.api('GET', `${base}/instructions?os=windows`, { token: b.cand }); assert.equal(r.body.lockdown, true); assert.ok(r.body.steps.length >= 3); assert.equal((await b.t.api('GET', `${base}/instructions?os=amiga`, { token: b.cand })).status, 400);
  assert.equal((await b.t.api('GET', `/v1/b8/me/sessions/${sid}/seb`, { token: b.t.jwt('S2', 'candidate', { student_ref: 'S2' }) })).status, 403);
});

test('emergency: declaring pauses the clock without using the allowance, alerts staff, hides the free text from events, and staff close and resume with the time added back (PRO-B9-CAN-022)', async (x) => {
  const { t, c, cand, staff } = await setup(x, {}); const base = `/v1/b8/me/sessions/${c.sid}/emergency`;
  assert.equal((await t.api('POST', base, { token: cand, body: { kind: 'volcano' } })).status, 400); assert.equal((await t.api('POST', base, { token: cand, body: { kind: 'medical', detail: 'x'.repeat(600) } })).status, 400);
  const before = (await t.db.query('SELECT deadline_at, pause_count FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0];
  let r = await t.api('POST', base, { token: cand, body: { kind: 'medical', detail: 'I feel unwell, secret-detail-123' } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.clockPaused, true); const id = r.body.id;
  const s1 = (await t.db.query('SELECT state, pause_count, lock_reason FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0]; assert.equal(s1.state, 'paused'); assert.equal(Number(s1.pause_count), Number(before.pause_count)); assert.ok(s1.lock_reason.startsWith('emergency_candidate:'));
  const evs = JSON.stringify((await t.db.query("SELECT payload FROM proctoring_events WHERE session_id=$1 AND type='candidate_emergency_declared'", [c.sid])).rows); assert.ok(evs.length > 10 && !evs.includes('secret-detail-123'), 'free text stays out of the event log');
  assert.equal((await t.api('POST', base, { token: cand, body: { kind: 'power' } })).status, 409);
  r = await t.api('GET', base, { token: cand }); assert.equal(r.body.open, true); assert.equal(r.body.clockPaused, true); assert.equal(r.body.staffSeen, false);
  const inv1 = staff('inv1', 'invigilator'); r = await t.api('GET', '/v1/b8/desk/candidate-emergencies', { token: inv1 }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.items.length, 1); assert.equal(r.body.items[0].kind, 'medical');
  assert.equal((await t.api('GET', '/v1/b8/desk/candidate-emergencies', { token: staff('inv2', 'invigilator') })).body.items.length, 0, 'an invigilator not assigned to the session does not see it');
  const esc = await t.api('GET', '/v1/b8/desk/escalations', { token: staff('sup1', 'supervisor') }); assert.ok(esc.body.items.some((e) => /Candidate emergency/.test(e.reason) && e.severity === 'urgent'));
  assert.equal((await t.api('POST', `/v1/b8/desk/candidate-emergencies/${id}/acknowledge`, { token: inv1, body: {} })).status, 200); assert.equal((await t.api('GET', base, { token: cand })).body.staffSeen, true);
  r = await t.api('POST', `${base}/ready`, { token: cand, body: {} }); assert.equal(r.body.status, 'ready'); assert.equal((await t.api('GET', base, { token: cand })).body.clockPaused, true, 'ready does not resume');
  t.clock.advance(240000);
  assert.equal((await t.api('POST', `/v1/b8/desk/candidate-emergencies/${id}/close`, { token: inv1, body: { resolution: 'short' } })).status, 400);
  r = await t.api('POST', `/v1/b8/desk/candidate-emergencies/${id}/close`, { token: inv1, body: { resolution: 'Candidate recovered and is able to continue.' } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.resumed, true); assert.equal(r.body.pausedMs, 240000);
  const after = (await t.db.query('SELECT state, deadline_at FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0]; assert.equal(after.state, 'active'); assert.equal(Date.parse(after.deadline_at) - Date.parse(before.deadline_at), 240000, 'lost time is added back');
  assert.equal((await t.api('POST', `/v1/b8/desk/candidate-emergencies/${id}/close`, { token: inv1, body: { resolution: 'Closing a second time here.' } })).status, 409);
  assert.equal((await t.api('POST', `${base}/ready`, { token: cand, body: {} })).status, 409);
});

test('resumption: a dropped connection resumes on the same device, a different device is refused, a pause waits for staff, and nothing un-pauses by itself (PRO-B9-CAN-024)', async (x) => {
  const { t, c, cand, staff } = await setup(x, {}); const base = `/v1/b8/me/sessions/${c.sid}/resume`;
  let r = await t.api('GET', base, { token: cand }); assert.equal(r.body.kind, 'running'); assert.equal((await t.api('POST', base, { token: cand, body: { traits: { screen: '1920x1080' } } })).status, 400);
  await t.db.query("UPDATE proctoring_sessions SET state='disconnected' WHERE id=$1", [c.sid]); r = await t.api('GET', base, { token: cand }); assert.equal(r.body.kind, 'connection_lost'); assert.equal(r.body.canResumeYourself, true); assert.match(r.body.clockNote, /kept running/);
  r = await t.api('POST', base, { token: cand, body: { understood: true, traits: { screen: '800x600' } } }); assert.equal(r.status, 409); assert.equal(r.body.error?.code ?? r.body.code, 'device_mismatch');
  r = await t.api('POST', base, { token: cand, body: { understood: true, traits: { screen: '1920x1080' } } }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.outcome, 'resumed'); assert.ok(r.body.token);
  assert.equal((await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0].state, 'active');
  await t.ctx.svc.pauseRules.begin(c.sid, { kind: 'technical' }); r = await t.api('GET', base, { token: cand }); assert.equal(r.body.kind, 'paused'); assert.equal(r.body.whoCanResume, 'staff'); assert.match(r.body.clockNote, /added back/);
  r = await t.api('POST', base, { token: cand, body: { understood: true, traits: { screen: '1920x1080' } } }); assert.equal(r.body.outcome, 'needs_staff'); const again = await t.api('POST', base, { token: cand, body: { understood: true, traits: { screen: '1920x1080' } } }); assert.equal(again.body.duplicate, true);
  assert.equal((await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0].state, 'paused', 'confirming never un-pauses');
  const inv1 = staff('inv1', 'invigilator'); r = await t.api('GET', '/v1/b8/desk/resume-requests', { token: inv1 }); assert.equal(r.body.items.length, 1); assert.equal(r.body.items[0].stillStopped, true); const rid = r.body.items[0].id;
  assert.equal((await t.api('POST', `/v1/b8/desk/resume-requests/${rid}/handled`, { token: inv1, body: {} })).status, 409);
  assert.equal((await t.api('POST', `/v1/sessions/${c.sid}/staff-resume`, { token: inv1, body: { reason: 'Candidate is ready to continue' } })).status < 300, true);
  assert.equal((await t.api('POST', `/v1/b8/desk/resume-requests/${rid}/handled`, { token: inv1, body: { note: 'Resumed after check' } })).status, 200);
  await t.db.query("UPDATE proctoring_sessions SET state='locked', lock_reason='cheating suspected' WHERE id=$1", [c.sid]); r = await t.api('GET', base, { token: cand }); assert.equal(r.body.kind, 'locked'); assert.equal(r.body.canResumeYourself, false);
  const log = (await t.db.query('SELECT outcome FROM b9_resume_confirmations WHERE session_id=$1', [c.sid])).rows.map((q) => q.outcome); assert.ok(log.includes('resumed') && log.includes('needs_staff') && log.includes('refused'));
});
