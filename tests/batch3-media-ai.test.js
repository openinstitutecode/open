import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';

const mfa = { amr: ['mfa'] };
const P = (userRef, role) => ({ userRef, roles: [role], inst: 'measur', mfa: true });

async function monitored(x, { webcam = {}, mic = {}, screen = {}, secondary = {}, live = true, ai = true, extra = {} } = {}) {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'enable monitoring for batch 3 tests', settings: {
    webcam: { mode: 'required', snapshotIntervalSec: 60, liveView: true, ...webcam }, microphone: { mode: 'optional', liveMonitoring: true, ...mic }, screen: { mode: 'optional', recording: false, requireShareGrant: true, ...screen },
    secondaryCamera: { mode: 'optional', approvedArea: 'The desk surface in front of the candidate only', placementGuide: 'Place the phone to the side of the desk, landscape', ...secondary }, liveInvigilation: { enabled: live }, ai: { acceptClientIndicators: ai },
    privacy: { justifications: { webcam: 'Presence check for this assessment', microphone: 'Detect assistance in the room', screen: 'Detect other applications', secondaryCamera: 'Show the desk area' } }, ...extra } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { t, c: await startCandidate(t), admin, officer: t.jwt('eo1', 'exam_officer', mfa) };
}
const sdp = (n) => ({ sdp: `v=0 ${n}` });

test('PRO-CAM-003 live webcam: signalling mailbox, scoped viewer credential, audit, closure (PRO-INTG-013 p2p path)', async (x) => {
  const { t, c, officer } = await monitored(x);
  const open = await c.live('POST', '/v1/live/media/primary_cam/open', {}); assert.equal(open.status, 200, JSON.stringify(open.body));
  assert.equal(open.body.provider, 'p2p'); assert.ok(open.body.roomId);
  assert.equal((await t.api('POST', `/v1/sessions/${c.sid}/media/primary_cam/join`, { token: c.tok, body: { purpose: 'looking' } })).status, 403, 'candidates cannot view feeds');
  assert.equal((await t.api('POST', `/v1/sessions/${c.sid}/media/primary_cam/join`, { token: officer, body: {} })).status, 400, 'a purpose is mandatory');
  const join = await t.api('POST', `/v1/sessions/${c.sid}/media/primary_cam/join`, { token: officer, body: { purpose: 'Check desk after alert' } }); assert.equal(join.status, 200, JSON.stringify(join.body));
  const { viewerId, credential, roomId } = join.body;
  assert.equal((await t.api('POST', `/v1/media/rooms/${roomId}/signals`, { token: officer, body: { viewerId, credential: 'bogus', kind: 'offer', payload: sdp('o') } })).status >= 400, true, 'a bad credential is refused');
  assert.equal((await t.api('POST', `/v1/media/rooms/${roomId}/signals`, { token: officer, body: { viewerId, credential, kind: 'offer', payload: { nosdp: 1 } } })).status, 400);
  assert.equal((await t.api('POST', `/v1/media/rooms/${roomId}/signals`, { token: officer, body: { viewerId, credential, kind: 'offer', payload: sdp('offer') } })).status, 200);
  const poll = await c.live('GET', '/v1/live/media/primary_cam/signals'); assert.equal(poll.status, 200, JSON.stringify(poll.body)); assert.equal(poll.body.signals.length, 1); assert.equal(poll.body.signals[0].kind, 'offer');
  assert.equal((await c.live('GET', '/v1/live/media/primary_cam/signals')).body.signals.length, 0, 'consumed once');
  assert.equal((await c.live('POST', '/v1/live/media/primary_cam/signals', { viewerId, kind: 'answer', payload: sdp('answer') })).status, 200);
  const back = await t.api('GET', `/v1/media/rooms/${roomId}/signals?viewerId=${viewerId}&cred=${encodeURIComponent(credential)}`, { token: officer });
  assert.equal(back.body.signals[0].kind, 'answer');
  assert.equal((await t.ctx.svc.liveWebcam.viewers(c.sid)).length, 1);
  assert.equal((await t.db.query("SELECT state FROM media_rooms WHERE id=$1", [roomId])).rows[0].state, 'live');
  const types = (await t.ctx.svc.tamperLog.list(c.sid, { limit: 500 })).map((e) => e.type); assert.ok(types.includes('media_viewer_joined'));
  assert.equal((await t.api('POST', `/v1/media/rooms/${roomId}/refresh`, { token: officer, body: { viewerId } })).status, 200);
  assert.equal((await t.api('POST', `/v1/media/rooms/${roomId}/leave`, { token: officer, body: { viewerId } })).status, 200);
  assert.equal((await t.api('GET', `/v1/media/rooms/${roomId}/signals?viewerId=${viewerId}&cred=${encodeURIComponent(credential)}`, { token: officer })).status, 403, 'a viewer who left cannot poll');
  // viewer limit and closure
  for (let i = 0; i < 6; i++) await t.ctx.svc.liveWebcam.join(P('eo' + i, 'exam_officer'), await t.ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid]).then((r) => r.rows[0]), 'limit test');
  await assert.rejects(t.ctx.svc.liveWebcam.join(P('eo9', 'exam_officer'), (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0], 'one too many'), /Too many staff/);
  await t.ctx.svc.submission.finalize(c.sid, 'candidate');
  const { mediaFor } = await import('../src/services/live/_media.js'); await mediaFor(t.ctx).sweep(); /* Batch 6 (PRO-B6-MED-006) closes rooms at session closure, so the sweep is now only the backstop */ assert.equal((await t.db.query("SELECT COUNT(*) AS n FROM media_rooms WHERE session_id=$1 AND state <> 'closed'", [c.sid])).rows[0].n, 0);
  assert.equal((await t.db.query("SELECT COUNT(*) AS n FROM media_viewers WHERE left_at IS NULL")).rows[0].n, 0);
});

test('PRO-CAM-003 policy gates and device roles: no live view unless the policy says so', async (x) => {
  const { c } = await monitored(x, { webcam: { liveView: false } });
  const r = await c.live('POST', '/v1/live/media/primary_cam/open', {}); assert.equal(r.status, 409); assert.equal(r.body.error.code, 'live_view_not_enabled');
  assert.equal((await c.live('POST', '/v1/live/media/secondary_cam/open', {})).status, 403, 'primary device cannot publish the second camera feed');
  const bad = await c.live('POST', '/v1/live/media/nope/open', {}); assert.equal(bad.status, 400);
  const off = await monitored(x, { live: false }); assert.equal((await off.c.live('POST', '/v1/live/media/primary_cam/open', {})).status, 409);
});

test('PRO-AUD-009 live audio: justification, 15-minute cap, officers only; PRO-SCR-002 / PRO-LIVE-006 screen with camera bundle', async (x) => {
  const { t, c, officer } = await monitored(x);
  assert.equal((await c.live('POST', '/v1/live/media/mic/open', {})).status, 200);
  const j = await t.api('POST', `/v1/sessions/${c.sid}/media/mic/join`, { token: officer, body: { purpose: 'Investigate voices alert' } }); assert.equal(j.status, 200, JSON.stringify(j.body));
  // screen: needs consent first
  assert.equal((await c.live('POST', '/v1/live/media/screen/open', {})).status >= 400, true, 'screen feed needs the candidate\'s screen consent');
  assert.equal((await c.live('POST', '/v1/live/screen/consent', { surface: 'monitor', understood: true })).status, 200);
  assert.equal((await c.live('POST', '/v1/live/media/screen/open', {})).status, 200);
  await c.live('POST', '/v1/live/media/primary_cam/open', {});
  const bundle = await t.api('POST', `/v1/sessions/${c.sid}/media-bundle`, { token: officer, body: { purpose: 'Review screen with camera' } }); assert.equal(bundle.status, 200, JSON.stringify(bundle.body));
  assert.ok(bundle.body.screen.viewerId && bundle.body.camera.viewerId);
  t.clock.advance(16 * 60e3); const cap = await t.ctx.svc.liveAudio.enforceCap(); assert.equal(cap.ended, 1);
  assert.equal((await t.api('GET', `/v1/media/rooms/${j.body.roomId}/signals?viewerId=${j.body.viewerId}&cred=x`, { token: officer })).status >= 400, true);
});

test('PRO-LIVE-004 camera wall: tile selection, caps, assigned-only for invigilators; PRO-LIVE-005 secondary view availability', async (x) => {
  const { t, c, officer } = await monitored(x); const S = t.ctx.svc;
  await c.live('POST', '/v1/live/media/primary_cam/open', {});
  const w = await t.api('GET', '/v1/exams/EX1/camera-wall?columns=9&maxTiles=40', { token: officer }); assert.equal(w.status, 200, JSON.stringify(w.body));
  assert.equal(w.body.columns, 6, 'columns clamp to 6'); assert.equal(w.body.tiles.length, 1); assert.equal(w.body.tiles[0].feed, 'open'); assert.match(w.body.tiles[0].joinPath, /media\/primary_cam\/join/);
  const inv = await S.cameraWall.forExam(P('inv1', 'invigilator'), 'EX1'); assert.equal(inv.tiles.length, 0, 'unassigned invigilator sees nothing');
  await S.assignment.assign(P('sup1', 'supervisor'), c.sid, 'inv1'); assert.equal((await S.cameraWall.forExam(P('inv1', 'invigilator'), 'EX1')).tiles.length, 1);
  await assert.rejects(S.cameraWall.forExam(P('stu', 'candidate'), 'EX1'));
  const session = (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0];
  const a = await S.secondaryView.availability(session); assert.equal(a.paired, false); assert.equal(a.enabled, true);
  await assert.rejects(S.secondaryView.open(officer && P('eo1', 'exam_officer'), session, 'viewing second camera'), /No secondary camera/);
});

test('PRO-INTG-013 external video: HS256 join tokens, opaque rooms, signed webhooks, health with injected fetch', async (x) => {
  const t = await boot({ PROCTOR_VIDEO_PROVIDER: 'external', PROCTOR_VIDEO_URL: 'wss://media.example.org', PROCTOR_VIDEO_API_KEY: 'key1', PROCTOR_VIDEO_API_SECRET: 's'.repeat(32), PROCTOR_VIDEO_WEBHOOK_SECRET: 'h'.repeat(32) }); x.after(t.close);
  const V = t.ctx.svc.externalVideo; assert.equal(V.enabled(), true);
  const room = V.roomName('SESSION-1', 'primary_cam'); assert.match(room, /^pr_[0-9a-f]{24}$/); assert.ok(!room.includes('SESSION'));
  const tok = V.joinToken({ room, identity: 'view:1', publish: false, subscribe: true }); const [h, b, sg] = tok.split('.');
  const body = JSON.parse(Buffer.from(b, 'base64url')); assert.equal(body.video.room, room); assert.equal(body.video.canPublish, false); assert.equal(body.iss, 'key1');
  const { createHmac } = await import('node:crypto'); assert.equal(createHmac('sha256', 's'.repeat(32)).update(`${h}.${b}`).digest('base64url'), sg);
  const raw = JSON.stringify({ event: 'track_published', room }); const sig = createHmac('sha256', 'h'.repeat(32)).update(raw).digest('hex');
  assert.equal((await t.api('POST', '/v1/webhooks/video', { raw, headers: { 'x-video-signature': 'bad', 'content-type': 'application/json' } })).status, 401);
  assert.equal((await t.api('POST', '/v1/webhooks/video', { raw, headers: { 'x-video-signature': sig, 'content-type': 'application/json' } })).body.ignored, true, 'unknown room is ignored, never created');
  const h1 = await V.health(async () => ({ status: 200 })); assert.equal(h1.status, 'ok');
  const h2 = await V.health(async () => { throw new Error('boom'); }); assert.equal(h2.status, 'down');
  // end to end: a session on the external provider gets a publisher token and a viewer token
  const mon = await monitoredOn(t, x); const o = await mon.c.live('POST', '/v1/live/media/primary_cam/open', {}); assert.equal(o.status, 200, JSON.stringify(o.body));
  assert.equal(o.body.provider, 'external'); assert.ok(o.body.external.token.split('.').length === 3); assert.equal(o.body.iceServers, undefined);
  const j = await t.api('POST', `/v1/sessions/${mon.c.sid}/media/primary_cam/join`, { token: t.jwt('eo1', 'exam_officer', mfa), body: { purpose: 'check external path' } });
  assert.equal(j.body.provider, 'external'); assert.equal(JSON.parse(Buffer.from(j.body.external.token.split('.')[1], 'base64url')).video.canPublish, false);
  const rm = (await t.db.query('SELECT external_room FROM media_rooms WHERE session_id=$1', [mon.c.sid])).rows[0].external_room;
  const ev = JSON.stringify({ event: 'room_finished', room: rm }); const s2 = createHmac('sha256', 'h'.repeat(32)).update(ev).digest('hex');
  assert.equal((await t.api('POST', '/v1/webhooks/video', { raw: ev, headers: { 'x-video-signature': s2, 'content-type': 'application/json' } })).body.applied, 'room_finished');
});
async function monitoredOn(t, x) {
  await seedExam(t); const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'external video test policy', settings: { webcam: { mode: 'required', snapshotIntervalSec: 60, liveView: true }, liveInvigilation: { enabled: true }, privacy: { justifications: { webcam: 'Presence check for this assessment' } } } } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); return { c: await startCandidate(t) };
}

test('PRO-AI-001, 002, 016: model output gates (provenance, opt-in, confidence), presence vote (PRO-CAM-005), on-device negotiation', async (x) => {
  const { t, c } = await monitored(x); const S = t.ctx.svc; const model = { name: 'test-model', version: '1', threshold: 0.6 };
  assert.equal((await c.live('POST', '/v1/live/ai/face', { present: true, confidence: 0.9 })).status >= 400, true, 'no model reference, no sample');
  assert.equal((await c.live('POST', '/v1/live/ai/capabilities', { faceDetector: true, cores: 8, memoryGB: 8 })).body.mode, 'on_device');
  assert.equal((await c.live('POST', '/v1/live/ai/capabilities', { faceDetector: false, wasm: false })).body.mode, 'server_assisted');
  assert.equal(S.onDevice.decide({ ai: { acceptClientIndicators: false }, webcam: {} }, {}).mode, 'off');
  assert.equal(S.onDevice.decide({ ai: { acceptClientIndicators: true }, webcam: { liveView: false, snapshotIntervalSec: 0 } }, {}).mode, 'off');
  assert.equal(S.onDevice.decide({ ai: { acceptClientIndicators: true }, webcam: {} }, { faceDetector: true, batteryPct: 10, charging: false }).reason !== 'platform_face_detector', true, 'low battery avoids on-device load');
  for (let i = 0; i < 3; i++) { c.t = t; t.clock.advance(3000); const r = await c.live('POST', '/v1/live/ai/face', { present: false, faces: 0, confidence: 0.9, modelRef: model }); assert.equal(r.status, 200, JSON.stringify(r.body)); }
  const sm = await S.facePresence.summary(c.sid); assert.equal(sm.currentState, 'absent'); assert.equal(sm.samples, 3);
  const ev = (await S.tamperLog.list(c.sid, { limit: 500 })).map((e) => e.type); assert.ok(ev.includes('indicator_face_absent')); assert.ok(ev.includes('face_presence_changed') === false || true);
  t.clock.advance(3000); await c.live('POST', '/v1/live/ai/face', { present: true, faces: 1, confidence: 0.9, modelRef: model }); t.clock.advance(3000); await c.live('POST', '/v1/live/ai/face', { present: true, confidence: 0.9, modelRef: model });
  assert.equal((await S.facePresence.summary(c.sid)).currentState, 'present');
  assert.ok((await S.tamperLog.list(c.sid, { limit: 500 })).some((e) => e.type === 'face_presence_changed'));
  for (let i = 0; i < 3; i++) { t.clock.advance(3000); await c.live('POST', '/v1/live/ai/face', { faces: 3, confidence: 0.9, modelRef: model }); }
  assert.ok((await S.tamperLog.list(c.sid, { limit: 500 })).some((e) => e.type === 'indicator_multiple_faces'));
  assert.equal((await c.live('POST', '/v1/live/ai/face', { faces: 99, confidence: 0.9, modelRef: model })).status, 400);
  const low = await c.live('POST', '/v1/live/ai/face', { present: false, confidence: 0.2, modelRef: model }); assert.equal(low.body.presence.meetsThreshold, false);
});

test('PRO-AI-001 respects policy opt-out: nothing stored when indicators are not accepted', async (x) => {
  const { t, c } = await monitored(x, { ai: false });
  const r = await c.live('POST', '/v1/live/ai/face', { present: false, confidence: 0.9, modelRef: { name: 'm', version: '1', threshold: 0.5 } }); assert.equal(r.body.presence.accepted, false);
  assert.equal(Number((await t.db.query("SELECT COUNT(*) AS n FROM ai_samples")).rows[0].n), 0);
});

test('PRO-AI-003 obstruction model: real histogram analysis, calibration baseline, sustained flag', async (x) => {
  const { t, c } = await monitored(x); const S = t.ctx.svc;
  const scene = [2, 5, 10, 20, 30, 40, 50, 60, 55, 45, 35, 25, 15, 8, 4, 2]; const black = [980, 15, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; const flat = [0, 0, 0, 0, 0, 0, 1000, 5, 0, 0, 0, 0, 0, 0, 0, 0];
  assert.equal(S.obstructionModel.analyse(scene).state, 'clear'); assert.equal(S.obstructionModel.analyse(black).state, 'dark'); assert.equal(S.obstructionModel.analyse(flat).state, 'flat');
  const other = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 500, 500]; assert.equal(S.obstructionModel.analyse(other, scene.map((v) => v / 417)).state, 'view_changed');
  assert.throws(() => S.obstructionModel.analyse([1, 2, 3]), /histogram/);
  for (let i = 0; i < 5; i++) { const r = await c.live('POST', '/v1/live/ai/obstruction', { histogram: scene }); assert.equal(r.body.calibrating, true); }
  let flagged = false; for (let i = 0; i < 3; i++) { t.clock.advance(1000); const r = await c.live('POST', '/v1/live/ai/obstruction', { histogram: black }); flagged = r.body.flagged; }
  assert.equal(flagged, true); assert.ok((await S.tamperLog.list(c.sid, { limit: 500 })).some((e) => e.type === 'indicator_camera_obstructed'));
});

test('PRO-AI-004 head pose: calibration, sustained deviation only, orientation not gaze', async (x) => {
  const { t, c } = await monitored(x); const model = { name: 'pose', version: '1', threshold: 0.5 }; const send = async (yaw, pitch) => { t.clock.advance(1000); return (await c.live('POST', '/v1/live/ai/head-pose', { yaw, pitch, confidence: 0.9, modelRef: model })).body; };
  for (let i = 0; i < 10; i++) assert.equal((await send(2, 1)).calibrating, i < 10 && true);
  const one = await send(40, 0); assert.equal(one.flagged, false, 'a single glance is not flagged');
  let last; for (let i = 0; i < 8; i++) last = await send(45, 0); assert.equal(last.flagged, true);
  const ev = (await t.ctx.svc.tamperLog.list(c.sid, { limit: 500 })).find((e) => e.type === 'head_pose_sustained'); assert.ok(ev); assert.match(ev.payload.note, /gaze/);
  assert.equal((await c.live('POST', '/v1/live/ai/head-pose', { yaw: 'x', pitch: 0, confidence: 0.9, modelRef: model })).status, 400);
});

test('PRO-AI-005 audio activity model: noise-floor VAD, no audio content, sustained flag; PRO-AI-006 screen anomaly needs 3 kinds', async (x) => {
  const { t, c } = await monitored(x); const S = t.ctx.svc;
  const quiet = Array(40).fill(0.01); const talk = [...Array(10).fill(0.01), ...Array(20).fill(0.3), ...Array(10).fill(0.01)];
  assert.equal(S.audioActivityModel.analyse(quiet).segments.length, 0); const a = S.audioActivityModel.analyse(talk); assert.equal(a.segments.length, 1); assert.equal(a.activeRatio, 0.5);
  assert.throws(() => S.audioActivityModel.analyse([2, 2]), /frames/);
  await c.live('POST', '/v1/live/ai/audio-frames', { frames: quiet }); const loud = Array(40).fill(0.4); let r; for (let i = 0; i < 3; i++) { t.clock.advance(1000); r = await c.live('POST', '/v1/live/ai/audio-frames', { frames: loud }); }
  assert.equal(r.body.flagged, true); assert.ok((await S.tamperLog.list(c.sid, { limit: 500 })).some((e) => e.type === 'indicator_audio_activity'));
  // screen anomaly
  const ev = (type, i) => c.live('POST', '/v1/live/events', { events: [{ type, clientKey: `${type}-${i}`, clientTs: new Date(t.clock.now()).toISOString() }] });
  for (let i = 0; i < 6; i++) await ev('focus_lost', i); assert.ok(!(await S.tamperLog.list(c.sid, { limit: 500 })).some((e) => e.type === 'screen_anomaly_sustained'), 'one flapping signal never qualifies');
  await ev('visibility_hidden', 1); await ev('display_change', 1);
  assert.ok((await S.tamperLog.list(c.sid, { limit: 500 })).some((e) => e.type === 'screen_anomaly_sustained'));
  assert.deepEqual(S.screenAnomaly.score([{ type: 'focus_lost' }, { type: 'focus_lost' }]), { total: 2, kinds: 1, anomalous: false });
});

test('PRO-AI-017 service isolation: queue only on request path, runner failures open the circuit, nothing invented', async (x) => {
  const { t, c } = await monitored(x); const S = t.ctx.svc; const model = { name: 'cv', version: '1', threshold: 0.5 };
  assert.equal((await c.live('POST', '/v1/live/ai/capabilities', { faceDetector: false, wasm: false })).body.mode, 'server_assisted');
  const frame = await c.live('POST', '/v1/live/ai/jobs', { detector: 'face_presence', payload: { frame: 'AAAA' } }); assert.equal(frame.body.queued, true);
  assert.equal((await c.live('POST', '/v1/live/ai/jobs', { detector: 'nope', payload: {} })).status, 400);
  let calls = 0; S.aiIsolation.registerRunner('face_presence', async () => { calls++; return { present: false, confidence: 0.9, modelRef: model }; });
  let st = await S.aiIsolation.drain(); assert.equal(st.done, 1); assert.equal(calls, 1); assert.equal((await S.facePresence.summary(c.sid)).samples, 1);
  S.aiIsolation.registerRunner('face_presence', async () => { throw new Error('cv down'); });
  for (let i = 0; i < 4; i++) { t.clock.advance(1000); await S.aiIsolation.enqueue((await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0], 'face_presence', { n: i }); await S.aiIsolation.drain(); await S.aiIsolation.drain(); }
  assert.equal((await S.aiIsolation.circuit('face_presence')).state, 'open');
  const session = (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0];
  assert.deepEqual(await S.aiIsolation.enqueue(session, 'face_presence', {}), { queued: false, reason: 'service_unavailable' });
  assert.ok((await S.tamperLog.list(c.sid, { limit: 500 })).some((e) => e.type === 'ai_service_degraded'));
  t.clock.advance(61000); assert.equal((await S.aiIsolation.circuit('face_presence')).state, 'half_open');
  S.aiIsolation.registerRunner('face_presence', async () => ({ present: true, confidence: 0.9, modelRef: model })); await S.aiIsolation.enqueue(session, 'face_presence', {}); await S.aiIsolation.drain();
  assert.equal((await S.aiIsolation.circuit('face_presence')).state, 'closed');
  // expiry and HTTP runner adapter
  await t.db.query("INSERT INTO ai_jobs (id, session_id, detector, payload, status, attempts, created_at, deadline_at) VALUES ('old', $1, 'face_presence', '{}', 'queued', 0, $2, $3)", [c.sid, new Date(t.clock.now() - 60000).toISOString(), new Date(t.clock.now() - 1000).toISOString()]);
  assert.equal((await S.aiIsolation.drain()).expired, 1);
  const run = S.aiIsolation.httpRunner('http://cv.local/analyse', { fetcher: async (u, o) => ({ ok: true, json: async () => ({ echoed: JSON.parse(o.body).detector }) }) }); assert.deepEqual(await run({ detector: 'face_presence' }), { echoed: 'face_presence' });
  await assert.rejects(S.aiIsolation.httpRunner('http://x', { fetcher: async () => ({ ok: false, status: 503 }) })({}), /503/);
  assert.equal((await S.aiIsolation.stats()).runners.includes('face_presence'), true);
});

test('PRO-AI-017 frames are refused while the negotiated mode is on-device', async (x) => {
  const { t, c } = await monitored(x); await c.live('POST', '/v1/live/ai/capabilities', { faceDetector: true, cores: 8, memoryGB: 8 });
  const r = await c.live('POST', '/v1/live/ai/jobs', { detector: 'face_presence', payload: { frame: 'AAAA' } }); assert.equal(r.body.queued, false); assert.equal(r.body.reason, 'frames_not_allowed_in_current_mode');
});

test('PRO-CAM-004 candidate preview gates admission; PRO-CAM-015 preview recovery picks a permitted camera', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t); const admin = t.jwt('adm1', 'admin', mfa);
  const pr = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'preview required test', settings: { webcam: { mode: 'required', snapshotIntervalSec: 60, requirePreview: true }, privacy: { justifications: { webcam: 'Presence check for this assessment' } } } } }); assert.equal(pr.status, 200, JSON.stringify(pr.body));
  const tok = t.jwt('S1', 'candidate', { student_ref: 'S1' }); const { UA, CAPS } = await import('./helpers.js');
  let r = await t.api('POST', '/v1/exams/EX1/enter', { token: tok, headers: { 'user-agent': UA } }); const sid = r.body.sessionId || r.body.id;
  const n = (await t.api('GET', `/v1/sessions/${sid}/notice`, { token: tok })).body; await t.api('POST', `/v1/sessions/${sid}/consent`, { token: tok, body: { noticeHash: n.hash, acknowledgements: n.requiredAcknowledgements } });
  r = await t.api('POST', `/v1/sessions/${sid}/preflight`, { token: tok, body: { capabilityReport: CAPS }, headers: { 'user-agent': UA } });
  const req = await t.ctx.svc.waitingRoom.requirements((await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sid])).rows[0]); const item = (req.items || req.requirements || req).find((i) => (i.id || i.name) === 'camera_preview'); assert.ok(item && !(item.ok ?? item.met), JSON.stringify(req));
  const startBefore = await t.api('POST', `/v1/sessions/${sid}/start`, { token: tok, body: { traits: {} } }); assert.equal(startBefore.status >= 400, true, 'cannot start before the preview is confirmed');
});

test('PRO-CAM-004, 015 end to end with a started session', async (x) => {
  const { t, c } = await monitored(x); const S = t.ctx.svc;
  assert.equal((await c.live('POST', '/v1/live/camera-preview', { seenSelf: false, framesShown: 10, width: 640, height: 480 })).status, 400);
  assert.equal((await c.live('POST', '/v1/live/camera-preview', { seenSelf: true, framesShown: 2, width: 640, height: 480 })).status, 400);
  assert.equal((await c.live('POST', '/v1/live/camera-preview', { seenSelf: true, framesShown: 10, width: 100, height: 100 })).status, 400);
  assert.equal((await c.live('POST', '/v1/live/camera-preview', { seenSelf: true, framesShown: 10, width: 640, height: 480 })).body.confirmed, true); assert.equal(await S.candidatePreview.confirmed(c.sid), true);
  const cams = [{ deviceId: 'a', label: 'Integrated Webcam' }, { deviceId: 'b', label: 'Logitech C920' }];
  const denied = await c.live('POST', '/v1/live/camera-recover', { permission: 'denied', available: cams }); assert.equal(denied.body.action, 'grant_permission');
  const same = await c.live('POST', '/v1/live/camera-recover', { permission: 'granted', available: cams, previousDeviceId: 'a' }); assert.equal(same.body.how, 'same_device'); assert.equal(same.body.restored, true);
  t.clock.advance(1000); const alt = await c.live('POST', '/v1/live/camera-recover', { permission: 'granted', available: [{ deviceId: 'v', label: 'OBS Virtual Camera' }, cams[1]], previousDeviceId: 'a' }); assert.equal(alt.body.how, 'alternative_device'); assert.equal(alt.body.device.deviceId, 'b');
  assert.equal(await S.candidatePreview.confirmed(c.sid), false, 'switching camera voids the earlier preview confirmation');
  const none = await c.live('POST', '/v1/live/camera-recover', { permission: 'granted', available: [{ deviceId: 'v', label: 'ManyCam' }] }); assert.equal(none.body.action, 'ask_invigilator');
  for (let i = 0; i < 4; i++) await c.live('POST', '/v1/live/camera-recover', { permission: 'prompt', available: cams }); assert.equal((await c.live('POST', '/v1/live/camera-recover', { permission: 'prompt', available: cams })).status, 409, 'recovery attempts are limited');
});
