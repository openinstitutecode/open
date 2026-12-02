import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { boot, seedExam, startCandidate } from './helpers.js';
import { parseIceUrl, stunMessage, parseStun } from '../src/services/b7/PRO-B7-MED-002.stun-turn-configuration.js';

const P = (u, role) => ({ userRef: u, roles: [role], inst: 'measur', mfa: true });
const adm = () => P('adm1', 'admin');
async function sess(x) { const t = await boot(); x.after(t.close); await seedExam(t); const c = await startCandidate(t); return { t, c, S: t.ctx.svc }; }

/** A tiny STUN/TURN server: answers Binding with XOR-MAPPED-ADDRESS 192.0.2.7:40000 and Allocate with 401. */
async function fakeStun() {
  const sock = dgram.createSocket('udp4'); await new Promise((r) => sock.bind(0, '127.0.0.1', r));
  sock.on('message', (msg, rinfo) => {
    const req = parseStun(msg); if (!req) return;
    if (req.type === 0x0001) { const attr = Buffer.alloc(12); attr.writeUInt16BE(0x0020, 0); attr.writeUInt16BE(8, 2); attr[5] = 1; attr.writeUInt16BE(40000 ^ 0x2112, 6); [192, 0, 2, 7].forEach((b, i) => { attr[8 + i] = b ^ [0x21, 0x12, 0xa4, 0x42][i]; }); const r = stunMessage(0x0101, req.txn, attr); sock.send(r.bytes, rinfo.port, rinfo.address); }
    else if (req.type === 0x0003) { const attr = Buffer.alloc(8); attr.writeUInt16BE(0x0009, 0); attr.writeUInt16BE(4, 2); attr[6] = 4; attr[7] = 1; const r = stunMessage(0x0113, req.txn, attr); sock.send(r.bytes, rinfo.port, rinfo.address); }
  });
  return { port: sock.address().port, close: () => sock.close() };
}

test('ICE configuration: URL and credential validation, STUN binding and TURN allocate probes against a local server, history (PRO-B7-MED-002)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const srv = await fakeStun(); x.after(() => srv.close());
  assert.deepEqual(parseIceUrl('turns:relay.example.org:5349?transport=tcp'), { scheme: 'turns', host: 'relay.example.org', port: 5349, transport: 'tcp', secure: true, isTurn: true });
  assert.equal(parseIceUrl('http://nope'), null);
  const v = S.b7IceConfig.validate([{ urls: 'turn:r.example.org' }, { urls: 'ftp://x' }]); assert.equal(v.ok, false); assert.ok(v.issues.some((i) => i.code === 'turn_credentials_missing')); assert.ok(v.issues.some((i) => i.code === 'bad_url'));
  assert.equal(S.b7IceConfig.validate([{ urls: 'stun:s.example.org' }, { urls: 'turn:r.example.org', username: 'u', credential: 'c' }]).ok, true);
  assert.equal(S.b7IceConfig.validate([{ urls: 'stun:s.example.org' }]).issues[0].code, 'no_turn');
  const st = await S.b7IceConfig.probeStun(`stun:127.0.0.1:${srv.port}`); assert.equal(st.ok, true); assert.deepEqual(st.mapped, { address: '192.0.2.7', port: 40000 });
  const tr = await S.b7IceConfig.probeTurn(`turn:127.0.0.1:${srv.port}`); assert.equal(tr.ok, true); assert.match(tr.note, /401/);
  const dead = await S.b7IceConfig.probeStun('stun:127.0.0.1:9', { timeoutMs: 300 }); assert.equal(dead.ok, false);
  const chk = await S.b7IceConfig.check(adm(), { servers: [{ urls: `stun:127.0.0.1:${srv.port}` }, { urls: `turn:127.0.0.1:${srv.port}`, username: 'u', credential: 'c' }] }); assert.equal(chk.reachable, 2);
  assert.equal((await S.b7IceConfig.history()).length, 2); assert.equal((await t.api('POST', '/v1/admin/b7/media/ice-check', { token: t.jwt('adm1', 'admin', { amr: ['mfa'] }), body: { servers: [{ urls: `stun:127.0.0.1:${srv.port}` }] } })).status, 200);
});

test('ICE failure recovery: wait, restart, force relay, switch provider, hand to support; attempts survive a reload and reset on success (PRO-B7-MED-004)', async (x) => {
  const { t, c, S } = await sess(x); const R = S.b7IceRecovery;
  assert.equal(R.decide({ iceState: 'connected' }).action, 'none'); assert.equal(R.decide({ iceState: 'disconnected' }).action, 'wait'); assert.equal(R.decide({ iceState: 'failed', attempt: 0 }).action, 'restart_ice'); assert.equal(R.decide({ iceState: 'failed', attempt: 1, hasTurn: true }).action, 'force_relay'); assert.equal(R.decide({ iceState: 'failed', attempt: 1, hasTurn: false, externalAvailable: true }).action, 'switch_provider'); assert.equal(R.decide({ iceState: 'failed', attempt: 5, hasTurn: false }).action, 'hand_to_support');
  assert.equal((await R.report(c.sid, 'primary_cam', 'failed', { hasTurn: true })).action, 'restart_ice'); assert.equal((await R.report(c.sid, 'primary_cam', 'failed', { hasTurn: true })).action, 'force_relay');
  const last = await R.report(c.sid, 'primary_cam', 'failed', { hasTurn: true }); assert.equal(last.action, 'hand_to_support'); assert.ok(last.candidateMessage);
  assert.equal((await R.history(c.sid)).length, 3); await R.reset(c.sid, 'primary_cam'); assert.equal((await R.report(c.sid, 'primary_cam', 'failed', { hasTurn: true })).action, 'restart_ice');
  const r = await c.live('POST', '/v1/live/b7/ice-state', { kind: 'screen', iceState: 'failed' }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.action, 'restart_ice');
});

test('stream quality scoring from RTT, loss, jitter, bitrate and freezes; ingest validation; summary of levels and the worst poor run (PRO-B7-MED-008)', async (x) => {
  const { c, S } = await sess(x); const Q = S.b7StreamQuality; assert.equal(Q.score({ rttMs: 40, lossPct: 0, jitterMs: 5, bitrateKbps: 900, targetKbps: 900 }).level, 'excellent');
  const bad = Q.score({ rttMs: 800, lossPct: 8, jitterMs: 120, bitrateKbps: 100, targetKbps: 900, freezeCount: 5 }); assert.equal(bad.level, 'poor'); assert.ok(bad.penalties.loss > 0);
  await assert.rejects(Q.ingest(c.sid, 'bogus', {}), /unknown stream kind/); await assert.rejects(Q.ingest(c.sid, 'screen', { lossPct: 101 }), /cannot exceed 100/); await assert.rejects(Q.ingest(c.sid, 'screen', { rttMs: -1 }), /non-negative/);
  for (let i = 0; i < 3; i++) await Q.ingest(c.sid, 'primary_cam', { rttMs: 900, lossPct: 9, jitterMs: 150, bitrateKbps: 50, targetKbps: 900, freezeCount: 6 }); await Q.ingest(c.sid, 'primary_cam', { rttMs: 30, lossPct: 0, jitterMs: 2, bitrateKbps: 900, targetKbps: 900 });
  const s = (await Q.summary(c.sid)).primary_cam; assert.equal(s.samples, 4); assert.equal(s.levels.poor, 3); assert.equal(s.longestPoorRun, 3); assert.equal((await Q.timeline(c.sid, 'primary_cam')).length, 4);
});

test('adaptive media quality: two poor readings step down, six good step up, never below the policy floor, every change recorded (PRO-B7-MED-009)', async (x) => {
  const { t, c, S } = await sess(x); const A = S.b7AdaptiveMedia; let r = await A.observe(c.sid, 'primary_cam', 'poor'); assert.equal(r.changed, false); r = await A.observe(c.sid, 'primary_cam', 'poor'); assert.equal(r.changed, true); assert.equal(r.tier, 1); assert.equal(r.target.height, 480);
  r = await A.observe(c.sid, 'primary_cam', 'poor'); r = await A.observe(c.sid, 'primary_cam', 'poor', { floorTier: 1 }); assert.equal(r.tier, 1); assert.equal(r.reason, 'at_policy_floor');
  for (let i = 0; i < 6; i++) r = await A.observe(c.sid, 'primary_cam', 'excellent'); assert.equal(r.tier, 0); assert.equal(r.reason, 'sustained_good_quality');
  assert.equal(Number((await t.db.query('SELECT COUNT(*) AS n FROM b7_quality_decisions WHERE session_id=$1', [c.sid])).rows[0].n), 2); assert.throws(() => A.ladder('nope'), /unknown stream kind/);
  const q = await c.live('POST', '/v1/live/b7/media-quality', { kind: 'mic', metrics: { rttMs: 50, lossPct: 0, jitterMs: 3 } }); assert.equal(q.status, 200, JSON.stringify(q.body)); assert.equal(q.body.quality.level, 'excellent');
});
test('clock synchronisation: NTP-style offset and round trip, implausible samples refused, lowest-latency estimate, server-time mapping (PRO-B7-MED-012)', async (x) => {
  const { t, c, S } = await sess(x); const T = S.b7TimeSync; assert.deepEqual(T.compute({ t0: 1000, t1: 1500, t2: 1510, t3: 1060 }), { offsetMs: 475, rttMs: 50 });
  assert.throws(() => T.compute({ t0: 1000, t1: 1500, t2: 1510, t3: 900 }), /negative round trip/); assert.throws(() => T.compute({ t0: 0, t1: 10, t2: 10, t3: 9000 }), /too slow/);
  await T.record(c.sid, 'dev1', { t0: 1000, t1: 1500, t2: 1510, t3: 1060 }); await T.record(c.sid, 'dev1', { t0: 2000, t1: 2900, t2: 2905, t3: 2400 }); const e = await T.estimate(c.sid, 'dev1'); assert.equal(e.samples, 2); assert.equal(e.offsetMs, 475);
  assert.equal((await T.toServerTime(c.sid, 'dev1', 10000)).serverTs, 10475); assert.equal((await T.toServerTime(c.sid, 'none', 10000)).corrected, false); assert.equal((await T.skewReport(c.sid))[0].level, 'small');
  const ex = await c.live('GET', `/v1/live/b7/time-sync?t0=${t.clock.now()}`); assert.equal(ex.status, 200); assert.ok(ex.body.t1 >= ex.body.t0);
  const rec = await c.live('POST', '/v1/live/b7/time-sync', { deviceId: 'primary', t0: t.clock.now() - 100, t1: t.clock.now(), t2: t.clock.now(), t3: t.clock.now() + 20 }); assert.equal(rec.status, 200, JSON.stringify(rec.body));
});

test('multi-camera synchronisation: devices that saw the same marker are aligned on the server clock and out-of-tolerance devices are named (PRO-B7-MED-013)', async (x) => {
  const { c, S } = await sess(x); await S.b7TimeSync.record(c.sid, 'A', { t0: 0, t1: 1000, t2: 1000, t3: 0 }); await S.b7TimeSync.record(c.sid, 'B', { t0: 0, t1: 0, t2: 0, t3: 0 });
  const ok = await S.b7MultiCameraSync.alignMarker(c.sid, [{ deviceId: 'A', clientTs: 5000 }, { deviceId: 'B', clientTs: 6100 }]); assert.equal(ok.synchronized, true); assert.equal(ok.spreadMs, 100);
  const bad = await S.b7MultiCameraSync.alignMarker(c.sid, [{ deviceId: 'A', clientTs: 5000 }, { deviceId: 'B', clientTs: 7000 }, { deviceId: 'C', clientTs: 6000 }]); assert.equal(bad.synchronized, false); assert.ok(bad.warnings[0].includes('C')); await assert.rejects(S.b7MultiCameraSync.alignMarker(c.sid, [{ deviceId: 'A', clientTs: 1 }]), /at least two/);
  assert.ok(Array.isArray((await S.b7MultiCameraSync.mergedTimeline(c.sid)).items));
});

test('stream ownership: device, role, session, stream and room must agree; every disagreement is named (PRO-B7-MED-014)', async (x) => {
  const { t, c, S } = await sess(x); const dev = (await t.db.query('SELECT id FROM proctoring_devices WHERE session_id=$1', [c.sid])).rows[0].id; const O = S.b7StreamOwnership;
  assert.equal((await O.validate({ sessionId: c.sid, kind: 'primary_cam', deviceId: dev })).ok, true); assert.ok((await O.validate({ sessionId: c.sid, kind: 'primary_cam', deviceId: 'ghost' })).violations.includes('unknown_device'));
  assert.ok((await O.validate({ sessionId: 'nope', kind: 'screen', deviceId: dev })).violations.includes('unknown_session'));
  await t.db.query("INSERT INTO media_rooms (id,session_id,kind,provider,publisher_device_id,state,created_at) VALUES ('r1',$1,'primary_cam','p2p','other-dev','open',$2)", [c.sid, new Date().toISOString()]);
  const bad = await O.validate({ sessionId: c.sid, kind: 'primary_cam', deviceId: dev, roomId: 'r1' }); assert.ok(bad.violations.includes('room_publisher_is_another_device')); assert.equal((await O.sweep(c.sid)).violations.length, 1);
});

test('device conflicts: two candidates on one device, two active devices in one role, same label as primary and secondary (PRO-B7-MED-015)', async (x) => {
  const { t, S } = await sess(x); await seedExam(t, { examId: 'EX2', students: ['S2'] }); const c2 = await startCandidate(t, { examId: 'EX2', student: 'S2' }); const rows = (await t.db.query('SELECT id,session_id,fingerprint_hash FROM proctoring_devices')).rows; assert.equal(rows.length, 2);
  await t.db.query('UPDATE proctoring_devices SET fingerprint_hash=id'); assert.equal((await S.b7DeviceConflicts.scan(adm())).findings.length, 0); await t.db.query('UPDATE proctoring_devices SET fingerprint_hash=$1', ['same-machine']); let r = await S.b7DeviceConflicts.scan(adm()); assert.equal(r.counts.same_device_two_candidates, 1);
  await t.db.query("INSERT INTO proctoring_devices (id,session_id,role,fingerprint_hash,label,kind,status,bound_at) VALUES ('d9',$1,'primary','x','cam','laptop','active',$2)", [c2.sid, new Date().toISOString()]); r = await S.b7DeviceConflicts.scan(adm(), { examId: 'EX2' }); assert.equal(r.counts.two_active_devices_same_role, 1);
  await assert.rejects(S.b7DeviceConflicts.scan(P('c', 'candidate')), /Role not permitted|forbidden|permitted/i);
});

test('camera permission recovery: browser-specific steps, automatic lower-resolution retry, escalation after three failures, resolve clears (PRO-B7-MED-016)', async (x) => {
  const { c, S } = await sess(x); const R = S.b7CameraPermissionRecovery; let r = await R.report(c.sid, { errorName: 'NotAllowedError', browser: 'Firefox 131' }); assert.equal(r.cause, 'permission_denied'); assert.match(r.steps.join(' '), /permissions icon/); assert.equal(r.escalate, false);
  const o = await R.report(c.sid, { deviceKind: 'microphone', errorName: 'OverconstrainedError', browser: 'Chrome' }); assert.ok(o.autoRetry.video); await R.report(c.sid, { errorName: 'NotReadableError' }); await R.report(c.sid, { errorName: 'NotReadableError' }); r = await R.report(c.sid, { errorName: 'NotReadableError' }); assert.equal(r.escalate, true); assert.equal(r.attempts, 4);
  assert.equal((await R.open(c.sid)).length, 5); await R.resolve(c.sid, 'camera'); assert.equal((await R.open(c.sid)).length, 1); await assert.rejects(R.report(c.sid, { errorName: 'WeirdError' }), /unrecognised/); await assert.rejects(R.report(c.sid, { deviceKind: 'toaster', errorName: 'NotFoundError' }), /deviceKind/);
  assert.equal((await c.live('POST', '/v1/live/b7/media-error', { errorName: 'NotFoundError' })).status, 200);
});

test('screen-share failure recovery: loss timed and cumulative, wrong surface refused, grace budget exceeded flagged (PRO-B7-MED-018)', async (x) => {
  const { t, c, S } = await sess(x); const R = S.b7ScreenShareRecovery; await assert.rejects(R.lost(c.sid, 'because'), /reason must be one of/); let r = await R.lost(c.sid, 'wrong_surface'); assert.match(r.steps[0], /Entire screen/); assert.equal((await R.lost(c.sid, 'track_ended')).duplicate, true);
  t.clock.advance(30000); const no = await R.restored(c.sid, { surface: 'window' }); assert.equal(no.restored, false); const ok = await R.restored(c.sid, { surface: 'monitor' }); assert.equal(ok.restored, true); assert.equal(ok.durationMs, 30000);
  await R.lost(c.sid, 'track_ended'); t.clock.advance(100000); const b = await R.budget(c.sid); assert.equal(b.exceedsGrace, true); assert.equal(b.lossCount, 2); await R.restored(c.sid); assert.equal((await R.history(c.sid)).length, 2); await assert.rejects(R.restored(c.sid), /No screen-share loss is open/);
});

test('network handover: renewals in the same network are quiet, a Wi-Fi to mobile move is a handover, a new network is recorded for people (PRO-B7-MED-019)', async (x) => {
  const { t, c, S } = await sess(x); const N = S.b7NetworkHandover; assert.equal((await c.live('POST', '/v1/live/b7/network', { connType: 'wifi' })).status, 200); assert.equal((await N.observe(c.sid, { ip: '41.80.1.10', connType: 'wifi' })).kind, 'address_change'); assert.equal((await N.observe(c.sid, { ip: '41.80.1.10', connType: 'wifi' })).kind, 'none'); assert.equal((await N.observe(c.sid, { ip: '41.80.1.99', connType: 'wifi' })).kind, 'address_renewal');
  t.clock.advance(20000); const h = await N.observe(c.sid, { ip: '105.60.2.2', connType: 'cellular' }); assert.equal(h.kind, 'handover'); assert.equal(h.needsRebind, true); t.clock.advance(600000); const a = await N.observe(c.sid, { ip: '154.1.1.1', connType: 'cellular' }); assert.equal(a.kind, 'address_change');
  assert.equal((await N.observe(c.sid, { ip: 'not-an-ip' })).kind, 'unknown'); assert.ok((await N.history(c.sid)).length >= 4);
});

test('low-bandwidth degradation: audio first, face next, snapshots when a stream cannot fit, no penalty stated (PRO-B7-MED-020)', async (x) => {
  const { c, S } = await sess(x); const L = S.b7LowBandwidth; const full = L.plan({ uplinkKbps: 4000 }); assert.equal(full.degraded.length, 0); assert.equal(full.streams[0].kind, 'mic'); const low = L.plan({ uplinkKbps: 260 }); assert.ok(low.degraded.length > 0); assert.equal(low.noPenalty, true); assert.match(low.candidateMessage, /not be held against/);
  const tiny = L.plan({ uplinkKbps: 60 }); assert.ok(tiny.streams.some((s) => s.mode === 'snapshots')); assert.equal(L.needsAlternative(tiny), true); assert.throws(() => L.plan({ uplinkKbps: 0 }), /positive/);
  assert.equal((await c.live('POST', '/v1/live/b7/bandwidth-plan', { uplinkKbps: 500 })).status, 200);
});

test('live-view authorisation: role, assignment, institution, session state, stream policy and a stated purpose are all required and every decision is recorded (PRO-B7-MED-021)', async (x) => {
  const { t, c, S } = await sess(x); const V = S.b7LiveViewAuthz; const sup = P('sup1', 'supervisor'); let d = await V.decide(sup, c.sid, 'primary_cam', { purpose: '' }); assert.ok(d.reasons.includes('purpose_required'));
  d = await V.decide(P('inv1', 'invigilator'), c.sid, 'primary_cam', { purpose: 'checking the room' }); assert.ok(d.reasons.includes('not_assigned')); d = await V.decide(P('c1', 'candidate'), c.sid, 'screen', { purpose: 'looking around' }); assert.ok(d.reasons.includes('role_not_permitted'));
  d = await V.decide({ ...sup, inst: 'other' }, c.sid, 'screen', { purpose: 'looking around' }); assert.ok(d.reasons.includes('other_institution')); assert.ok((await V.decide(sup, 'nope', 'screen', { purpose: 'looking' })).reasons.includes('unknown_session')); assert.ok((await V.decide(sup, c.sid, 'hologram', { purpose: 'looking' })).reasons.includes('unknown_stream_kind'));
  await assert.rejects(V.require(sup, c.sid, 'primary_cam', { purpose: '' }), /Live view refused/); assert.ok((await V.denials()).length >= 5); void t;
});

test('pairing security: token strength estimate, lock-out after five failures from one address, successful pairing does not clear failures (PRO-B7-MED-022)', async (x) => {
  const { t, S } = await sess(x); const P2 = S.b7PairingSecurity; assert.equal(P2.assessToken('aaaaaaaaaaaaaaaaaaaaaaaa').ok, false); assert.equal(P2.assessToken('K9x2Qm7TrB4vLw8ZpN3sYc6HdJfGaE1u').ok, true);
  for (let i = 0; i < 5; i++) await assert.rejects(P2.guard('203.0.113.9', async () => { throw new Error('bad token'); }), /bad token/); await assert.rejects(P2.guard('203.0.113.9', async () => 'ok'), (e) => e.status === 429); assert.equal(await P2.guard('203.0.113.10', async () => 'fine'), 'fine');
  const r = await t.api('POST', '/v1/pair/redeem', { body: { token: 'definitely-wrong-token-value-123456', label: 'phone' } }); assert.ok([400, 401, 403, 404, 409].includes(r.status), String(r.status)); assert.ok(Array.isArray((await P2.audit('nope')).pairings));
});

test('pairing expiry: seconds remaining, tokens of finished sessions expired, long-dead tokens purged (PRO-B7-MED-023)', async (x) => {
  const { t, c, S } = await sess(x); const E = S.b7PairingExpiry; const now = t.clock.now(); const iso = (ms) => new Date(ms).toISOString();
  await t.db.query('INSERT INTO proctoring_device_pairings (id,session_id,token_hash,role,expires_at,created_at) VALUES ($1,$2,$3,$4,$5,$6)', ['p1', c.sid, 'h1', 'secondary_camera', iso(now + 90000), iso(now)]); assert.equal((await E.remaining(c.sid)).seconds, 90);
  await t.db.query('INSERT INTO proctoring_device_pairings (id,session_id,token_hash,role,expires_at,created_at) VALUES ($1,$2,$3,$4,$5,$6)', ['p2', c.sid, 'h2', 'secondary_camera', iso(now - 3 * 86400000), iso(now - 4 * 86400000)]);
  let r = await E.sweep(); assert.equal(r.purged, 1); await t.db.query("UPDATE proctoring_sessions SET state='terminated' WHERE id=$1", [c.sid]); r = await E.sweep(); assert.equal(r.expiredForFinishedSessions, 1); assert.equal((await E.remaining(c.sid)).active, false);
  assert.equal((await E.stats(adm())).total, 1); assert.ok(t.ctx.b5Handlers.has('pairing.expire'));
});

test('media-provider circuit breaker: five failures open it, cool-down allows one trial, success closes, fallback to peer-to-peer (PRO-B7-MED-025)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; const O = S.b7MediaProviderOutage; assert.equal(await O.allow('external'), true);
  for (let i = 0; i < 4; i++) assert.equal((await O.record('external', false, 'HTTP 503')).state, 'closed'); assert.equal((await O.record('external', false, 'HTTP 503')).state, 'open'); assert.equal(await O.allow('external'), false);
  const fb = await O.run('external', async () => 'x'); assert.equal(fb.fallback, true); t.clock.advance(31000); assert.equal(await O.allow('external'), true); assert.equal(await O.allow('external'), false); await O.record('external', false, 'trial failed'); assert.equal((await O.get('external')).state, 'open'); t.clock.advance(31000);
  assert.equal(await O.run('external', async () => 'live', () => 'p2p'), 'live'); assert.equal((await O.get('external')).state, 'closed'); await O.record('external', false, 'x'); assert.equal((await O.status())[0].provider, 'external');
  assert.ok((await t.ctx.db.query("SELECT 1 FROM ops_alerts WHERE kind='media_provider_outage'")).rows.length >= 1);
});

test('stream access audit: who watched what and for how long, many sessions in an hour and unassigned views flagged (PRO-B7-MED-026)', async (x) => {
  const { t, c, S } = await sess(x); const now = new Date(t.clock.now()).toISOString(); await t.db.query("INSERT INTO media_rooms (id,session_id,kind,provider,state,created_at) VALUES ('rm1',$1,'screen','p2p','open',$2)", [c.sid, now]);
  await t.db.query("INSERT INTO media_viewers (id,room_id,user_ref,role,purpose,joined_at,left_at) VALUES ('v1','rm1','inv9','invigilator','checking',$1,$2)", [now, new Date(t.clock.now() + 60000).toISOString()]);
  const r = await S.b7StreamAccessAudit.report(adm(), { sessionId: c.sid }); assert.equal(r.count, 1); assert.equal(r.views[0].seconds, 60); const a = await S.b7StreamAccessAudit.anomalies(adm()); assert.equal(a.anomalies[0].kind, 'viewed_without_assignment');
  await assert.rejects(S.b7StreamAccessAudit.report(P('s', 'support'), {}), /permitted/i); assert.equal((await t.api('GET', '/v1/admin/b7/media/stream-access', { token: t.jwt('a', 'admin', { amr: ['mfa'] }) })).status, 200);
});

test('browser capability diagnostics: per-check remedies, blockers, version floors, fleet summary (PRO-B7-MED-028)', async (x) => {
  const { c, S } = await sess(x); const D = S.b7CapabilityDiagnostics; const good = D.diagnose({ secureContext: true, getUserMedia: true, webrtc: true, getDisplayMedia: true, fullscreen: true, videoInputs: 1, audioInputs: 1, uplinkKbps: 2000, browser: { name: 'Chrome', version: '130.0' } }); assert.equal(good.ready, true); assert.equal(good.score, 100);
  const bad = D.diagnose({ secureContext: true, getUserMedia: true, webrtc: true, getDisplayMedia: false, fullscreen: true, videoInputs: 0, audioInputs: 1, browser: { name: 'Safari', version: '15.1' } }); assert.equal(bad.ready, false); assert.deepEqual(bad.blockers.sort(), ['browserVersion', 'getDisplayMedia', 'videoInput']); assert.match(bad.checks.find((x2) => x2.id === 'getDisplayMedia').remedy, /laptop/);
  await D.record(c.sid, { getUserMedia: true, browser: { name: 'Chrome', version: '130' } }); await D.record(null, { browser: { name: 'Firefox', version: '120' } }); const f = await D.fleet(); assert.equal(f.length, 2); assert.equal(f[0].blockedPercent, 100);
  assert.equal((await c.live('POST', '/v1/live/b7/capabilities', { secureContext: true, browser: { name: 'Chrome', version: '131' } })).status, 200);
});
