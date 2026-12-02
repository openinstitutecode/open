import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';

const mfa = { amr: ['mfa'] };
const P = (userRef, role) => ({ userRef, roles: [role], inst: 'measur', mfa: true });
const policy = (extra = {}) => ({ webcam: { mode: 'required', snapshotIntervalSec: 60, liveView: true, ...(extra.webcam || {}) }, microphone: { mode: 'optional', liveMonitoring: false, ...(extra.microphone || {}) },
  screen: { mode: 'optional', recording: true, requireShareGrant: true, ...(extra.screen || {}) }, liveInvigilation: { enabled: true },
  secondaryCamera: { mode: 'optional', approvedArea: 'The desk surface in front of the candidate only', placementGuide: 'Phone to the side of the desk, landscape', requireOwnershipConfirmation: false, ...(extra.secondaryCamera || {}) },
  evidence: { retentionDays: { audio: 30, ...(extra.retention || {}) } },
  privacy: { justifications: { webcam: 'Presence check for this assessment', microphone: 'Detect assistance in the room', screen: 'Detect other applications', secondaryCamera: 'Show the desk area' } } });
async function setup(x, extra = {}, bootOver = {}) {
  const t = await boot(bootOver); x.after(t.close); await seedExam(t); const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'batch 3 camera and recording tests', settings: policy(extra) } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  return { t, c: await startCandidate(t), admin, officer: t.jwt('eo1', 'exam_officer', mfa), S: t.ctx.svc, load: async (sid) => (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sid])).rows[0] };
}
async function pairPhone(t, c) {
  const q = await c.live('GET', '/v1/live/pairing/qr'); assert.equal(q.status, 200, JSON.stringify(q.body));
  const phone = await t.api('POST', '/v1/pair/redeem', { body: { token: q.body.token, label: 'Redmi Note', traits: { ua: 'phone' } } }); assert.equal(phone.status, 200, JSON.stringify(phone.body));
  return { live: t.live(phone.body), deviceId: phone.body.deviceId };
}

test('PRO-2CAM-004 smartphone camera: phone check, telemetry warnings, readiness; PRO-2CAM-001 secondary camera status', async (x) => {
  const { t, c, S, load } = await setup(x); const s = await load(c.sid);
  assert.deepEqual((await S.secondaryCamera.status(s)).blockers, ['not_paired']);
  const ph = await pairPhone(t, c);
  const bad = await ph.live('POST', '/v1/live/companion/phone-check', { wakeLock: false, rearCamera: true, batteryPct: 12, charging: false, orientation: 'portrait' }); assert.equal(bad.status, 200, JSON.stringify(bad.body));
  assert.equal(bad.body.ready, false); assert.ok(bad.body.issues.some((i) => i.code === 'battery_low')); assert.ok(bad.body.issues.some((i) => i.code === 'not_a_phone'), 'the test client has no mobile user agent');
  const ua = 'Mozilla/5.0 (Linux; Android 14; Redmi Note 12) Chrome/130 Mobile';
  assert.equal(S.smartphoneCamera.evaluate({ userAgent: ua, wakeLock: true, rearCamera: true, batteryPct: 90, charging: true, orientation: 'landscape' }).ready, true);
  assert.equal(S.smartphoneCamera.evaluate({ userAgent: ua, wakeLock: false, orientation: 'portrait' }).ready, true, 'wake-lock and orientation are advice, not blockers');
  t.clock.advance(1000); await S.smartphoneCamera.prepare(s, ph.deviceId, { userAgent: ua, wakeLock: true, rearCamera: true, batteryPct: 80, charging: true, orientation: 'landscape' });
  assert.equal((await S.smartphoneCamera.readiness(s)).ready, true);
  const tel = await ph.live('POST', '/v1/live/companion/status', { batteryPct: 10, charging: false, orientation: 'portrait' }); assert.deepEqual(tel.body.warnings, ['battery_critical']);
  assert.equal((await ph.live('POST', '/v1/live/companion/status', { batteryPct: 500 })).status, 400);
  assert.ok((await S.tamperLog.list(c.sid, { limit: 500 })).some((e) => e.type === 'stream_quality_poor' && e.payload.reason === 'battery_critical'));
  const st = await ph.live('GET', '/v1/live/secondary-camera'); assert.equal(st.body.device.kind, 'phone');
  // the phone is the publisher of the second camera feed, the laptop is not
  assert.equal((await ph.live('POST', '/v1/live/media/secondary_cam/open', {})).status, 200); assert.equal((await c.live('POST', '/v1/live/media/secondary_cam/open', {})).status, 403);
  const j = await t.api('POST', `/v1/sessions/${c.sid}/media/secondary_cam/join`, { token: t.jwt('eo1', 'exam_officer', mfa), body: { purpose: 'Check the desk view' } }); assert.equal(j.status, 200, JSON.stringify(j.body));
});

test('PRO-2CAM-003 USB camera: classification, registration, primary browser publishes the second feed', async (x) => {
  const { t, c, S, load } = await setup(x); const s = await load(c.sid);
  assert.equal(S.usbCamera.classify('Logitech C920 HD Pro Webcam'), 'external_usb_likely'); assert.equal(S.usbCamera.classify('Integrated Webcam'), 'built_in_likely'); assert.equal(S.usbCamera.classify('OBS Virtual Camera'), 'virtual'); assert.equal(S.usbCamera.classify('DroidCam Source'), 'phone_bridge');
  const devices = [{ deviceId: 'int', label: 'Integrated Webcam', groupId: 'g1' }, { deviceId: 'usb', label: 'Logitech C920', groupId: 'g2' }, { deviceId: 'v', label: 'OBS Virtual Camera', groupId: 'g3' }];
  assert.equal(S.usbCamera.evaluate({ devices: [devices[0]], primaryDeviceId: 'int' }).supported, false);
  assert.ok(S.usbCamera.evaluate({ devices, primaryDeviceId: 'int', simultaneousCameras: 1 }).blockers.includes('browser_cannot_open_two_cameras'));
  assert.equal((await c.live('POST', '/v1/live/usb-camera', { devices, primaryDeviceId: 'int', selectedDeviceId: 'v', simultaneousCameras: 2 })).status, 400, 'virtual camera is not a candidate');
  const ok = await c.live('POST', '/v1/live/usb-camera', { devices, primaryDeviceId: 'int', selectedDeviceId: 'usb', simultaneousCameras: 2 }); assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await S.secondaryCamera.status(s)).device.kind, 'usb');
  assert.equal((await c.live('POST', '/v1/live/media/secondary_cam/open', {})).status, 200, 'primary browser publishes the USB feed');
  assert.equal((await S.usbCamera.register(s, { devices, primaryDeviceId: 'int', selectedDeviceId: 'usb', simultaneousCameras: 2 })).label, 'Logitech C920');
  assert.equal((await t.db.query("SELECT COUNT(*) AS n FROM proctoring_devices WHERE role='secondary_camera' AND status='active'")).rows[0].n, 1, 're-registering replaces the earlier device');
});

test('PRO-2CAM-009 placement preview: both confirmations, per device, voided by replacement; PRO-2CAM-014 camera roles', async (x) => {
  const { t, c, S, load } = await setup(x, { secondaryCamera: { requirePlacementPreview: true } }); const s = await load(c.sid);
  const eo = P('eo1', 'exam_officer');
  await assert.rejects(S.placementPreview.candidateConfirm(s, { areaVisible: true, framesShown: 9 }), /No secondary camera/);
  const ph = await pairPhone(t, c);
  assert.equal((await c.live('POST', '/v1/live/companion/placement', { areaVisible: false, framesShown: 9 })).status, 400);
  assert.equal((await c.live('POST', '/v1/live/companion/placement', { areaVisible: true, framesShown: 9 })).status, 200);
  assert.equal((await S.placementPreview.status(c.sid)).complete, false, 'candidate alone is not enough');
  const rej = await S.placementPreview.invigilatorConfirm(eo, c.sid, { outsideAreaVisible: true, note: 'bedroom visible' }); assert.equal(rej.confirmed, false); assert.equal((await S.placementPreview.status(c.sid)).rejected, true);
  t.clock.advance(1000); assert.equal((await t.api('POST', `/v1/sessions/${c.sid}/placement-confirm`, { token: t.jwt('eo1', 'exam_officer', mfa), body: { note: 'desk only' } })).body.confirmed, true);
  assert.equal((await S.placementPreview.status(c.sid)).complete, true);
  assert.equal((await t.api('POST', `/v1/sessions/${c.sid}/placement-confirm`, { token: c.tok, body: {} })).status, 403);
  const req = (await S.waitingRoom.requirements(s)).items.find((r) => r.id === 'placement_preview'); assert.equal(req.ok, true);
  await t.db.query("UPDATE proctoring_devices SET status='replaced' WHERE id=$1", [ph.deviceId]); assert.equal((await S.placementPreview.status(c.sid)).device, null);
  // roles
  const base = { secondaryCamera: { mode: 'required', restrictedToExams: ['EX7'], view: 'desk' } };
  assert.equal(S.cameraRoles.roleOf(base, 'EX7').role, 'mandatory'); assert.deepEqual(S.cameraRoles.roleOf(base, 'EX1'), { role: 'restricted', allowed: false, reason: 'not_in_restricted_list' });
  assert.equal(S.cameraRoles.apply(base, 'EX1').settings.secondaryCamera.mode, 'off'); assert.equal(S.cameraRoles.apply(base, 'EX7').restricted, false);
  assert.equal(S.cameraRoles.roleOf({ secondaryCamera: { mode: 'optional', restrictedToExams: [] } }, 'EX1').role, 'optional');
  assert.ok(S.cameraRoles.validate({ secondaryCamera: { view: 'whole_room', restrictedToExams: [1] } }).length === 2);
});

test('PRO-2CAM-014 restriction is applied when the exam policy is frozen (snapshot builder)', async (x) => {
  const { S, c, load } = await setup(x, { secondaryCamera: { mode: 'required', restrictedToExams: ['SOMETHING_ELSE'] } });
  assert.equal(JSON.parse((await load(c.sid)).policy_snapshot).secondaryCamera.mode, 'off');
  void S;
});

test('PRO-2CAM-011 stream sync: NTP-style clock offsets per device and server-time conversion', async (x) => {
  const { t, c, S } = await setup(x);
  const samples = (off) => [8, 20, 5, 40, 6].map((d, i) => ({ t1: 1000 + i * 100, t4: 1000 + i * 100 + d, serverTime: 1000 + i * 100 + d / 2 + off }));
  const e = S.streamSync.estimateOffset(samples(250)); assert.equal(e.offsetMs, 250); assert.equal(e.bestDelayMs, 5);
  assert.throws(() => S.streamSync.estimateOffset([{ t1: 1, t4: 2, serverTime: 3 }]), /3-50/);
  assert.throws(() => S.streamSync.estimateOffset([{ t1: 5, t4: 1, serverTime: 3 }, { t1: 5, t4: 1, serverTime: 3 }, { t1: 5, t4: 1, serverTime: 3 }]), /t1 <= t4/);
  const r = await c.live('POST', '/v1/live/clock-sync', { samples: samples(-400) }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.offsetMs, -400);
  const dev = (await t.db.query("SELECT id FROM proctoring_devices WHERE role='primary'")).rows[0].id;
  const conv = await S.streamSync.toServerTime(c.sid, dev, 10000); assert.equal(conv.serverMs, 9600); assert.ok(conv.uncertaintyMs >= 0);
  assert.equal((await S.streamSync.toServerTime(c.sid, 'nope', 1)).reason, 'no_clock_samples');
  assert.equal((await c.live('GET', '/v1/live/clock')).body.serverTime, t.clock.now());
  assert.equal((await t.api('GET', `/v1/sessions/${c.sid}/clock-offsets`, { token: t.jwt('eo1', 'exam_officer', mfa) })).body.offsets.length, 1);
});

test('PRO-AUD-002 audio collection gate and PRO-AUD-008 audio evidence retention/access', async (x) => {
  const { t, c, S, load } = await setup(x, { microphone: { mode: 'optional' } }); const s = await load(c.sid);
  const d = await S.audioMonitoring.collectable(s); assert.equal(d.collect, true); assert.equal(S.audioMonitoring.disclosure(s).retentionDays, 30);
  assert.equal((await c.live('POST', '/v1/live/streams/mic', { frames: 5, bytes: 4000, level: 0.2 })).status, 200);
  const off = await setup(x); const offS = await off.load(off.c.sid); // microphone optional here too; flip the frozen snapshot to prove the gate reads it
  const snap = JSON.parse(offS.policy_snapshot); snap.privacy.justifications.microphone = ''; await off.t.db.query('UPDATE proctoring_sessions SET policy_snapshot=$1 WHERE id=$2', [JSON.stringify(snap), off.c.sid]);
  const blocked = await off.c.live('POST', '/v1/live/streams/mic', { frames: 5, bytes: 4000, level: 0.2 }); assert.equal(blocked.status, 409); assert.equal(blocked.body.error.code, 'audio_not_collected');
  assert.deepEqual((await off.S.audioMonitoring.collectable(await off.load(off.c.sid))).reasons, ['no_justification']);
  // retention cap + access
  const id = 'aud-1'; const long = new Date(t.clock.now() + 400 * 86400000).toISOString();
  await t.db.query("INSERT INTO proctoring_evidence (id, session_id, kind, source, mime, expected_bytes, received_bytes, size_bytes, storage_key, state, captured_at, policy_hash, retention_class, retention_until, legal_hold, created_at) VALUES ($1,$2,'audio','client','audio/webm',10,10,10,'k','sealed',$3,'h','audio',$4,0,$3)", [id, c.sid, new Date(t.clock.now()).toISOString(), long]);
  const r1 = await S.audioRetention.enforceCaps(); assert.equal(r1.shortened, 1);
  const sch = await S.audioRetention.schedule(c.sid); assert.ok(sch[0].daysLeft <= 90 && sch[0].daysLeft >= 89);
  assert.equal((await S.audioRetention.enforceCaps()).shortened, 0, 'idempotent');
  await t.db.query("UPDATE proctoring_evidence SET retention_until=$1, legal_hold=1 WHERE id=$2", [long, id]); assert.equal((await S.audioRetention.enforceCaps()).shortened, 0, 'a legal hold is never shortened');
  await assert.rejects(S.audioRetention.assertAccess(P('reg1', 'registrar'), { session_id: c.sid }), /restricted/); assert.equal(await S.audioRetention.assertAccess(P('rev', 'reviewer'), { session_id: c.sid }), true);
  assert.equal(S.audioRetention.validate({ evidence: { retentionDays: { audio: 365 } } }).length, 1);
  assert.equal((await t.api('GET', `/v1/sessions/${c.sid}/audio-retention`, { token: t.jwt('eo1', 'exam_officer', mfa) })).body.items.length, 1);
});

test('PRO-SCR-003 screen recording segments: sequence, gaps, idempotence, coverage manifest', async (x) => {
  const { t, c, S, load } = await setup(x); await c.live('POST', '/v1/live/screen/consent', { surface: 'monitor', understood: true });
  const mk = async (n) => { const ev = await c.live('POST', '/v1/live/evidence', { kind: 'screen', source: 'screen_recorder', mime: 'video/webm', expectedBytes: n }); assert.equal(ev.status, 200, JSON.stringify(ev.body)); const body = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(n - 4, 7)]);
    { const up = await c.live('PUT', `/v1/live/evidence/${ev.body.id}?offset=0`, null, { rawBody: body }); assert.equal(up.status, 200, JSON.stringify(up.body)); } assert.equal((await c.live('POST', `/v1/live/evidence/${ev.body.id}/seal`, {})).status, 200); return ev.body.id; };
  const t0 = t.clock.now(); const iso = (ms) => new Date(t0 + ms).toISOString();
  const e1 = await mk(100), e2 = await mk(120), e3 = await mk(140);
  assert.equal((await c.live('POST', '/v1/live/screen/segments', { evidenceId: e1, seq: 2, startedAt: iso(0), endedAt: iso(60000) })).status, 409, 'first segment must be 1');
  let r = await c.live('POST', '/v1/live/screen/segments', { evidenceId: e1, seq: 1, startedAt: iso(0), endedAt: iso(60000) }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await c.live('POST', '/v1/live/screen/segments', { evidenceId: e1, seq: 1, startedAt: iso(0), endedAt: iso(60000) })).body.duplicate, true);
  assert.equal((await c.live('POST', '/v1/live/screen/segments', { evidenceId: e2, seq: 1, startedAt: iso(0), endedAt: iso(60000) })).status, 409);
  r = await c.live('POST', '/v1/live/screen/segments', { evidenceId: e2, seq: 2, startedAt: iso(75000), endedAt: iso(135000) }); assert.equal(r.body.gapMs, 15000);
  assert.equal((await c.live('POST', '/v1/live/screen/segments', { evidenceId: e3, seq: 3, startedAt: iso(135000), endedAt: iso(120000) })).status, 400);
  assert.equal((await c.live('POST', '/v1/live/screen/segments', { evidenceId: 'nope', seq: 3, startedAt: iso(135000), endedAt: iso(195000) })).status, 400);
  assert.ok((await S.tamperLog.list(c.sid, { limit: 500 })).some((e) => e.type === 'recording_gap_detected'));
  const m = await t.api('GET', `/v1/sessions/${c.sid}/screen-recording`, { token: t.jwt('eo1', 'exam_officer', mfa) }); assert.equal(m.status, 200, JSON.stringify(m.body));
  assert.equal(m.body.segments.length, 2); assert.equal(m.body.gaps[0].gapMs, 15000); assert.equal(m.body.coveredMs, 120000);
  const off = await setup(x, { screen: { recording: false } }); await off.c.live('POST', '/v1/live/screen/consent', { surface: 'monitor', understood: true });
  assert.equal((await off.c.live('POST', '/v1/live/screen/segments', { evidenceId: e1, seq: 1, startedAt: iso(0), endedAt: iso(1000) })).status, 409);
  void load;
});
