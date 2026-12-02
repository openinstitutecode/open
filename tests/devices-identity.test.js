import test from 'node:test';
import assert from 'node:assert/strict';
import { pj } from '../src/kernel/util.js';
import { boot, seedExam, startCandidate, CAPS } from './helpers.js';

const mfa = { amr: ['mfa'] };
const J = { webcam: 'Presence check during the assessment', screen: 'Detect use of other applications', microphone: 'Detect help in the room', secondaryCamera: 'Desk view for the practical task' };

async function setup(x, settings = {}, { profile = 'continuous_assessment', start = true } = {}) {
  const t = await boot(); x.after(t.close); await seedExam(t, { profile });
  const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'device tests', settings: { privacy: { justifications: J }, ...settings } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = start ? await startCandidate(t) : null;
  const ev = async (type) => (await t.db.query('SELECT payload FROM proctoring_events WHERE session_id=$1 AND type=$2', [c.sid, type])).rows;
  return { t, admin, c, ev, inv: t.jwt('inv1', 'invigilator', mfa), sup: t.jwt('sup1', 'supervisor', mfa) };
}

test('camera and microphone preflight judge the reported measurements; virtual cameras are flagged (PRO-CAM-001,002, AUD-001)', async (x) => {
  const { c, ev } = await setup(x, { webcam: { mode: 'required' }, microphone: { mode: 'required' } });
  const good = { permission: 'granted', width: 1280, height: 720, fps: 24, framesReceived: 30, luma: 120, lumaStdDev: 40 };
  let r = await c.live('POST', '/v1/live/camera-check', good); assert.equal(r.body.ready, true, JSON.stringify(r.body));
  r = await c.live('POST', '/v1/live/camera-check', { ...good, width: 320, height: 240, luma: 10 });
  assert.equal(r.body.ready, false); assert.deepEqual(r.body.issues.map((i) => i.code).sort(), ['resolution_low', 'too_dark']);
  r = await c.live('POST', '/v1/live/camera-check', { permission: 'denied' }); assert.equal(r.body.issues[0].code, 'permission_not_granted');
  assert.equal((await c.live('POST', '/v1/live/camera-check', { permission: 'maybe' })).status, 400);
  const cams = [{ deviceId: 'a', label: 'Integrated Webcam' }, { deviceId: 'b', label: 'OBS Virtual Camera' }];
  r = await c.live('POST', '/v1/live/camera-select', { selected: cams[0], available: cams }); assert.equal(r.body.accepted, true);
  r = await c.live('POST', '/v1/live/camera-select', { selected: cams[1], available: cams }); assert.equal(r.body.accepted, false); assert.equal(r.body.changed, true);
  assert.equal((await ev('virtual_camera_suspected')).length, 1);
  assert.equal((await c.live('POST', '/v1/live/camera-select', { selected: { deviceId: 'zz', label: 'x' }, available: cams })).status, 400);
  r = await c.live('POST', '/v1/live/mic-check', { permission: 'granted', levels: [0.01, 0.2, 0.15, 0.3, 0.05, 0.1, 0.22, 0.08, 0.12, 0.09] }); assert.equal(r.body.ready, true, JSON.stringify(r.body));
  r = await c.live('POST', '/v1/live/mic-check', { permission: 'granted', levels: new Array(12).fill(0) }); assert.equal(r.body.ready, false);
  assert.equal((await c.live('POST', '/v1/live/mic-check', { permission: 'granted', levels: [5] })).status, 400);
});

test('speech activity is stored as information; repeated multiple-voice reports yield one advisory indicator (PRO-AUD-004,005)', async (x) => {
  const { c, ev, t } = await setup(x, { microphone: { mode: 'optional' }, ai: { acceptClientIndicators: true } });
  const now = t.clock.now();
  let r = await c.live('POST', '/v1/live/audio/speech', { segments: [{ startMs: now - 5000, endMs: now - 2000, level: 0.3 }] }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.totalMs, 3000);
  assert.equal((await c.live('POST', '/v1/live/audio/speech', { segments: [{ startMs: now, endMs: now - 1 }] })).status, 400);
  assert.equal((await t.db.query("SELECT 1 FROM proctoring_alerts WHERE session_id=$1", [c.sid])).rows.length, 0, 'speech information raises no alert');
  for (let i = 0; i < 2; i++) assert.equal((await c.live('POST', '/v1/live/audio/speakers', { speakers: 2, confidence: 0.9 })).body.flagged, false);
  r = await c.live('POST', '/v1/live/audio/speakers', { speakers: 3, confidence: 0.9 }); assert.equal(r.body.flagged, true);
  const e = await ev('multiple_speakers_sustained'); assert.equal(e.length, 1);
  r = await c.live('POST', '/v1/live/audio/speakers', { speakers: 2 }); assert.equal(r.body.flagged, false, 'only one indicator per episode');
});

test('audio exemption: an approved accommodation removes the microphone and its indicators entirely (PRO-AUD-010)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const admin = t.jwt('adm1', 'admin', mfa), reg = t.jwt('off1', 'exam_officer', mfa);
  await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'mic on', settings: { privacy: { justifications: J }, microphone: { mode: 'required' }, ai: { acceptClientIndicators: true } } } });
  let r = await t.api('POST', '/v1/accommodations', { token: reg, body: { studentRef: 'S1', examId: 'EX1', kind: 'audio_exempt', params: { reason: 'Hearing impairment, audio cues unsuitable' } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('POST', `/v1/accommodations/${r.body.id}/approve`, { token: t.jwt('adm2', 'admin', mfa), body: {} }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = await startCandidate(t);
  const st = await t.ctx.svc.audioExceptions.status(c.sid);
  assert.equal(st.exempt, true); assert.equal(st.microphone, 'off'); assert.equal(st.compensatingControls.liveInvigilation, true);
  r = await c.live('POST', '/v1/live/events', { events: [{ clientKey: 'k1', type: 'indicator_audio_activity', confidence: 0.9, modelRef: { name: 'm', version: '1' } }] });
  assert.equal(r.body.rejected[0].reason, 'microphone_not_enabled');
  assert.equal((await c.live('POST', '/v1/live/audio/speech', { segments: [{ startMs: 1, endMs: 2 }] })).status, 400);
  assert.deepEqual(await t.ctx.svc.audioExceptions.violations(c.sid), []);
});

test('screen sharing: explicit grant when required, display awareness, layout changes and surface checks (PRO-SCR-001,004,005,010)', async (x) => {
  const { c, ev, t } = await setup(x, { screen: { mode: 'optional', requireShareGrant: true } });
  let r = await c.live('POST', '/v1/live/streams/screen', { frames: 10, bytes: 1000, width: 1280, height: 720, fps: 5 });
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'screen_consent_required');
  assert.equal((await c.live('POST', '/v1/live/screen/consent', { surface: 'monitor', understood: false })).status, 400);
  r = await c.live('POST', '/v1/live/screen/consent', { surface: 'monitor', understood: true }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await c.live('POST', '/v1/live/streams/screen', { frames: 10, bytes: 1000, width: 1280, height: 720, fps: 5 }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const one = [{ width: 1920, height: 1080, primary: true }], two = [...one, { width: 1280, height: 1024 }];
  r = await c.live('POST', '/v1/live/screen/displays', { displays: one }); assert.equal(r.body.awareness.ok, true); assert.equal(r.body.changes.first, true);
  r = await c.live('POST', '/v1/live/screen/displays', { displays: one }); assert.equal(r.body.changes.changed, false);
  r = await c.live('POST', '/v1/live/screen/displays', { displays: two }); assert.equal(r.body.awareness.ok, false); assert.equal(r.body.changes.changed, true);
  assert.equal((await ev('extra_display_detected')).length, 1); assert.equal((await ev('display_change')).length, 1);
  assert.equal((await c.live('POST', '/v1/live/screen/displays', { displays: [] })).status, 400);
  r = await c.live('POST', '/v1/live/screen/surface', { surface: 'window' }); assert.equal(r.body.ok, false);
  r = await c.live('POST', '/v1/live/screen/surface', { surface: 'monitor' }); assert.equal(r.body.ok, true);
  assert.equal((await ev('screen_surface_not_approved')).length, 1);
});

test('secondary camera: capability check, ownership confirmation as admission requirement, dashboard, reconnection limits (PRO-2CAM-002,006,010,013)', async (x) => {
  const { t, c, sup, inv } = await setup(x, { webcam: { mode: 'optional' }, secondaryCamera: { mode: 'optional', approvedArea: 'Desk surface and hands only, no wider room view', requireOwnershipConfirmation: true } }, { start: false });
  const tok = t.jwt('S1', 'candidate', { student_ref: 'S1' });
  const c2 = await startCandidate(t);
  let r = await c2.live('GET', '/v1/live/pairing/qr'); assert.equal(r.status, 200, JSON.stringify(r.body));
  const phone = await t.api('POST', '/v1/pair/redeem', { body: { token: r.body.token, label: 'Redmi Note', traits: { ua: 'phone' } } }); assert.equal(phone.status, 200, JSON.stringify(phone.body));
  const live2 = t.live(phone.body);
  r = await live2('POST', '/v1/live/companion/capability', { secureContext: true, getUserMedia: true, videoInputs: 2, width: 1920, height: 1080, batteryPct: 15, charging: false, orientation: 'portrait' });
  assert.equal(r.body.ready, false); assert.ok(r.body.issues.some((i) => i.code === 'battery_low'));
  r = await live2('POST', '/v1/live/companion/capability', { secureContext: true, getUserMedia: true, videoInputs: 2, width: 1920, height: 1080, batteryPct: 80, orientation: 'landscape' }); assert.equal(r.body.ready, true);
  assert.equal(await t.ctx.svc.deviceOwnership.confirmedFor(c2.sid), false);
  assert.equal((await c2.live('POST', '/v1/live/companion/confirm', { deviceId: phone.body.deviceId, statement: 'x' })).status, 400);
  assert.equal((await live2('POST', '/v1/live/companion/confirm', { deviceId: phone.body.deviceId, statement: 'this_is_my_device' })).status, 403, 'only the primary device may confirm');
  r = await c2.live('POST', '/v1/live/companion/confirm', { deviceId: phone.body.deviceId, statement: 'this_is_my_device' }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(await t.ctx.svc.deviceOwnership.confirmedFor(c2.sid), true);
  await t.api('POST', `/v1/sessions/${c2.sid}/assign`, { token: sup, body: { invigilator: 'inv1' } });
  r = await t.api('POST', `/v1/sessions/${c2.sid}/device-countersign`, { token: sup, body: { deviceId: phone.body.deviceId } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('GET', '/v1/exams/EX1/camera-dashboard', { token: sup }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.summary.total, 1);
  r = await c2.live('POST', '/v1/live/companion/reconnect'); assert.equal(r.status, 409, 'already connected');
  await t.db.query("UPDATE proctoring_devices SET status='disconnected', ended_at=$1 WHERE id=$2", [new Date(t.clock.now()).toISOString(), phone.body.deviceId]);
  for (let i = 1; i <= 3; i++) { t.clock.advance(60000); r = await c2.live('POST', '/v1/live/companion/reconnect'); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.attempt, i); }
  assert.ok(r.body.missingMs >= 60000);
  r = await c2.live('POST', '/v1/live/companion/reconnect'); assert.equal(r.body.error.code, 'reconnect_limit');
});

test('student ID verification by a human reviewer, live identity requests and alternative verification (PRO-ID-003,005, ACC-005)', async (x) => {
  const { t, admin, sup, inv } = await setup(x, { webcam: { mode: 'required' }, identity: { methods: ['roster', 'photo_review'] }, liveInvigilation: { enabled: true } }, { start: false });
  const tok = t.jwt('S1', 'candidate', { student_ref: 'S1' });
  let r = await t.api('POST', '/v1/exams/EX1/enter', { token: tok, headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const sid = r.body.sessionId;
  await t.api('POST', `/v1/sessions/${sid}/assign`, { token: sup, body: { invigilator: 'inv1' } });
  const check = (await t.ctx.svc.identityStatus.list(sid)).find((c) => c.method === 'photo_review');
  // no ID image yet
  r = await t.api('POST', `/v1/sessions/${sid}/identity/id-card`, { token: inv, body: { checkId: check.id, cardNumber: 'S1', photoMatches: true, cardLooksGenuine: true } });
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'no_id_image');
  await t.db.query("INSERT INTO proctoring_evidence (id, session_id, kind, state, mime, bytes, sha256, created_at) VALUES ('ev-id', $1, 'identity_image','sealed','image/jpeg',10,'abc',$2)", [sid, new Date(t.clock.now()).toISOString()]).catch(() => null);
  const have = (await t.db.query("SELECT id FROM proctoring_evidence WHERE id='ev-id'")).rows.length;
  if (have) await t.db.query("UPDATE identity_checks SET evidence_id='ev-id' WHERE id=$1", [check.id]);
  else await t.db.query("UPDATE identity_checks SET evidence_id='ev-x' WHERE id=$1", [check.id]);
  r = await t.api('POST', `/v1/sessions/${sid}/identity/id-card`, { token: inv, body: { checkId: check.id, cardNumber: 'X9', photoMatches: true, cardLooksGenuine: true } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.status, 'failed'); assert.equal(r.body.numberMatches, false);
  assert.equal(JSON.stringify((await t.db.query("SELECT payload FROM session_attestations WHERE kind='student_id_check'")).rows).includes('X9'), false, 'card number not stored');
  r = await t.api('POST', `/v1/sessions/${sid}/identity/live-request`, { token: inv, body: {} }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('GET', '/v1/exams/EX1/identity/live-pending', { token: inv }); assert.equal(r.body.pending.length, 1); assert.equal(r.body.pending[0].overdue, false);
  t.clock.advance(11 * 60000);
  r = await t.api('GET', '/v1/exams/EX1/identity/live-pending', { token: inv }); assert.equal(r.body.pending[0].overdue, true);
  r = await t.api('POST', `/v1/sessions/${sid}/identity/alternative`, { token: inv, body: {} }); assert.equal(r.status, 409, 'no accommodation');
});

test('biometric methods are refused by policy validation and the data holds no automated identity decisions (PRO-ID-012)', async (x) => {
  const t = await boot(); x.after(t.close);
  const errs = t.ctx.svc.featureToggles.validate({ identity: { methods: ['roster', 'face_match'], faceEmbedding: true } }, { partial: true });
  assert.equal(errs.filter((e) => e.severity === 'error').length, 2);
  const a = await t.ctx.svc.biometricControls.audit(); assert.equal(a.ok, true);
});

test('alternative route and assistive technology: supervised sitting needs staff attendance; declared software is compared with the approved list (PRO-ACC-012, ACC-006)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const admin = t.jwt('adm1', 'admin', mfa), sup = t.jwt('sup1', 'supervisor', mfa), inv = t.jwt('inv1', 'invigilator', mfa), off = t.jwt('off1', 'exam_officer', mfa);
  await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'webcam on', settings: { privacy: { justifications: J }, webcam: { mode: 'required', liveView: true }, liveInvigilation: { enabled: true } } } });
  for (const [kind, params] of [['alternative_route', { reason: 'Cannot use a personal computer at home' }], ['assistive_tech', { software: ['NVDA', 'Dragon NaturallySpeaking'] }]]) {
    const a = await t.api('POST', '/v1/accommodations', { token: off, body: { studentRef: 'S1', examId: 'EX1', kind, params } }); assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal((await t.api('POST', `/v1/accommodations/${a.body.id}/approve`, { token: t.jwt('adm2', 'admin', mfa), body: {} })).status, 200);
  }
  const tok = t.jwt('S1', 'candidate', { student_ref: 'S1' });
  let r = await t.api('POST', '/v1/exams/EX1/enter', { token: tok, headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const sid = r.body.sessionId;
  const snap = pj((await t.db.query('SELECT policy_snapshot FROM proctoring_sessions WHERE id=$1', [sid])).rows[0].policy_snapshot);
  assert.equal(snap.webcam.mode, 'off'); assert.equal(snap.screen.mode, 'off'); assert.deepEqual(snap.identity.methods, ['roster', 'manual_fallback']);
  const req = await t.ctx.svc.waitingRoom.requirements(await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sid]).then((q) => q.rows[0]));
  assert.equal(req.items.find((i) => i.id === 'venue_attendance').ok, false);
  await t.api('POST', `/v1/sessions/${sid}/assign`, { token: sup, body: { invigilator: 'inv1' } });
  assert.equal((await t.api('POST', `/v1/sessions/${sid}/attendance`, { token: inv, body: { venue: 'x' } })).status, 400);
  r = await t.api('POST', `/v1/sessions/${sid}/attendance`, { token: inv, body: { venue: 'Hall B, Main Campus' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sid])).rows[0];
  const dec = await t.ctx.svc.assistiveTech.declare(s, { software: ['nvda.exe', 'Dragon NaturallySpeaking', 'MysteryTool'] });
  assert.deepEqual(dec.approved.sort(), ['dragon naturallyspeaking', 'nvda']); assert.deepEqual(dec.unapproved, ['mysterytool']);
});

test('adaptive quality steps down at once and up slowly; AI indicator budget collapses bursts (PRO-ACC-008, AI-015)', async (x) => {
  const { t, c } = await setup(x, { webcam: { mode: 'required', liveView: true }, liveInvigilation: { enabled: true }, ai: { acceptClientIndicators: true } });
  const s = (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0];
  const q = (k) => t.ctx.svc.adaptiveQuality.choose(s, { uplinkKbps: k });
  assert.equal(q(5000).profile.level, 0);
  assert.equal(q(900).profile.level, 2, 'worse network: down immediately');
  assert.equal(q(5000).profile.level, 2); assert.equal(q(5000).profile.level, 1, 'one rung up after two good reports');
  assert.equal(q(100).mode, 'snapshots_only');
  const b = t.ctx.svc.processingBudget;
  assert.equal(b.admit('s', 'indicator_face_absent').ok, true); assert.equal(b.admit('s', 'indicator_face_absent').reason, 'ai_duplicate_collapsed');
  t.clock.advance(3000);
  let n = 0; for (let i = 0; i < 40; i++) { t.clock.advance(2100); if (b.admit('s', 'indicator_head_pose').ok) n++; if (i > 25 && n < 29) break; }
  const flood = t.ctx.svc.processingBudget.limits(); assert.equal(flood.maxPerWindow, 30);
});

test('model evaluation reports false-positive rates with intervals and refuses to over-claim on small samples (PRO-AI-013)', async (x) => {
  const { t, admin } = await setup(x, {}, { start: false });
  const r = await t.api('GET', '/v1/reports/ai', { token: admin }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.labelled, 0);
  const { wilson } = await import('../src/services/ai/PRO-AI-013.model-performance.js');
  const w = wilson(8, 10); assert.ok(w.low > 0.4 && w.high < 0.97 && w.low < 0.8);
});
