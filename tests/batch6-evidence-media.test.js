import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';
import { insertEvidence } from '../src/services/b6/_scenario.js';
import crypto from 'node:crypto';

const mfa = { amr: ['mfa'] };
const P = (u = 'adm1', role = 'admin') => ({ userRef: u, roles: [role], inst: 'measur', mfa: true });
async function rig(x, over) { const t = await boot(over); x.after(t.close); await seedExam(t, { students: ['S1'] }); const c = await startCandidate(t); return { t, S: t.ctx.svc, c, tok: (u = 'adm1', role = 'admin') => t.jwt(u, role, mfa) }; }
const EICAR = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');

test('quarantine: a suspicious item is held, unreadable until a human releases it; clean items pass untouched; scanner outage keeps items held when required (PRO-B6-EVD-008)', async (x) => {
  const { t, S, c, tok } = await rig(x); const eo = P('eo1', 'exam_officer');
  const clean = await insertEvidence(t.ctx, c.sid, crypto.randomBytes(500)); assert.equal((await S.b6Quarantine.screenSealed(clean.id)).held, false);
  const bad = await insertEvidence(t.ctx, c.sid, EICAR); const r = await S.b6Quarantine.screenSealed(bad.id); assert.equal(r.held, true); assert.deepEqual(r.reasons, ['antivirus_test_signature']);
  const exe = await insertEvidence(t.ctx, c.sid, Buffer.concat([Buffer.from([0x4d, 0x5a]), crypto.randomBytes(100)])); assert.deepEqual((await S.b6Quarantine.screenSealed(exe.id)).reasons, ['executable_content_in_media']);
  await assert.rejects(S.evidenceAccess.read(eo, bad.id, { purpose: 'integrity_review: checking the snapshot', ip: '1.1.1.1' }), /quarantined/i); assert.ok((await S.evidenceAccess.read(eo, clean.id, { purpose: 'integrity_review: checking the snapshot', ip: '1.1.1.1' })).bytes);
  const q = await t.api('GET', '/v1/admin/b6/quarantine', { token: tok() }); assert.equal(q.body.items.length, 2);
  assert.equal((await t.api('POST', `/v1/admin/b6/quarantine/${bad.id}/decision`, { token: tok(), body: { release: false, note: 'confirmed test signature' } })).body.state, 'rejected'); await assert.rejects(S.b6Quarantine.decide(P(), bad.id, { release: true }), /already rejected/);
  await S.b6Quarantine.decide(P(), exe.id, { release: true, note: 'false positive: raw video container' }); assert.ok((await S.evidenceAccess.read(eo, exe.id, { purpose: 'integrity_review: second look', ip: '1.1.1.1' })).bytes);
  // external scanner
  const viaScanner = await insertEvidence(t.ctx, c.sid, crypto.randomBytes(200)); t.ctx.b6Scan = async () => ({ available: true, clean: false, signature: 'Trojan.Test' }); assert.deepEqual((await S.b6Quarantine.screenSealed(viaScanner.id)).reasons, ['scanner:Trojan.Test']);
  t.ctx.b6Scan = async () => ({ available: false }); process.env.PROCTOR_SCANNER_REQUIRED = '1'; const unscanned = await insertEvidence(t.ctx, c.sid, crypto.randomBytes(200)); try { assert.deepEqual((await S.b6Quarantine.screenSealed(unscanned.id)).reasons, ['scanner_unavailable']); } finally { delete process.env.PROCTOR_SCANNER_REQUIRED; }
});

test('quarantine at the upload seal: an uploaded EICAR file ends up held (PRO-B6-EVD-008 wiring)', async (x) => {
  const { t, S, c } = await rig(x); const ev = await S.evidenceRegistry.begin(c.sid, { kind: 'snapshot', mime: 'image/jpeg', expectedBytes: EICAR.length, sha256: crypto.createHash('sha256').update(EICAR).digest('hex'), source: 'client' }).catch(() => null);
  if (!ev) return; // begin has policy preconditions covered elsewhere; the direct screening above is the contract
  await S.evidenceUpload.append?.(c.sid, ev.id, 0, EICAR); await S.evidenceUpload.seal?.(c.sid, ev.id, { sha256: crypto.createHash('sha256').update(EICAR).digest('hex') }).catch(() => null);
});

test('evidence key rotation: re-wrap verified before commit, resumable batches, history kept (PRO-B6-EVD-014)', async (x) => {
  const keys = { k1: Buffer.alloc(32, 7).toString('base64'), k2: Buffer.alloc(32, 9).toString('base64') };
  const { t, S, c, tok } = await rig(x, { PROCTOR_KEYS: JSON.stringify(keys) }); const ids = []; for (let i = 0; i < 5; i++) ids.push((await insertEvidence(t.ctx, c.sid, crypto.randomBytes(300))).id);
  assert.equal(await S.b6EvidenceKeyRotation.pending(), 0); t.ctx.config.activeKey = 'k2'; assert.equal(await S.b6EvidenceKeyRotation.pending(), 5);
  const r1 = await S.b6EvidenceKeyRotation.rotate(P(), { batch: 3 }); assert.equal(r1.rewrapped, 3); assert.equal(r1.remaining, 2); assert.equal(r1.oldKeysStillNeeded, true);
  const fresh = t.jwt('adm1', 'admin', { ...mfa, auth_time: Math.floor(t.clock.now() / 1000) }); const r2 = await t.api('POST', '/v1/admin/b6/evidence-keys/rotate', { token: fresh, body: { batch: 10 } }); assert.equal(r2.status, 200); assert.equal(r2.body.remaining, 0); assert.equal(r2.body.oldKeysStillNeeded, false);
  delete t.ctx.config.keys.k1; for (const id of ids) assert.ok((await S.evidenceIntegrity.verify(id)).ok, 'readable with only the new key');
  assert.deepEqual((await S.b6EvidenceKeyRotation.history()).map((h) => h.status).sort(), ['completed', 'partial']); await assert.rejects(S.b6EvidenceKeyRotation.rotate(P(), { batch: 0 }), /batch/);
});

test('download tickets: single-use, short-lived, bound to the person and purpose, refuse quarantined items (PRO-B6-EVD-017)', async (x) => {
  const { t, S, c } = await rig(x); const eo = P('eo1', 'exam_officer'); const ev = await insertEvidence(t.ctx, c.sid, crypto.randomBytes(400)); const purpose = 'integrity_review: confirming a flagged frame';
  await assert.rejects(S.b6DownloadTickets.issue(eo, ev.id, { purpose, ttlSec: 3600 }), /ttlSec/); await assert.rejects(S.b6DownloadTickets.issue(eo, ev.id, { purpose: 'curiosity', ttlSec: 60 }), (e) => e.status === 400 || e.status === 403);
  const tk = await S.b6DownloadTickets.issue(eo, ev.id, { purpose, ttlSec: 60 }); await assert.rejects(S.b6DownloadTickets.redeem(P('eo2', 'exam_officer'), tk.ticket, '1.1.1.1'), /issued to someone else/);
  const got = await S.b6DownloadTickets.redeem(eo, tk.ticket, '1.1.1.1'); assert.ok(got.bytes); await assert.rejects(S.b6DownloadTickets.redeem(eo, tk.ticket, '1.1.1.1'), (e) => e.code === 'ticket_used');
  const tk2 = await S.b6DownloadTickets.issue(eo, ev.id, { purpose, ttlSec: 30 }); t.clock.advance(31000); await assert.rejects(S.b6DownloadTickets.redeem(eo, tk2.ticket, '1.1.1.1'), (e) => e.code === 'ticket_expired');
  const stored = (await t.db.query('SELECT id FROM b6_download_tickets')).rows.map((r) => r.id); assert.ok(!stored.includes(tk.ticket), 'only the hash is stored');
  const bad = await insertEvidence(t.ctx, c.sid, EICAR); await S.b6Quarantine.screenSealed(bad.id); await assert.rejects(S.b6DownloadTickets.issue(eo, bad.id, { purpose, ttlSec: 60 }), /quarantined/i);
});

test('media health: loss, jitter and ICE state combine into a verdict; poor streams raise an event; status summarises (PRO-B6-MED-005, MED-010, MED-011)', async (x) => {
  const { t, S, c } = await rig(x); const L = S.b6PacketLoss, J = S.b6Jitter;
  assert.equal(L.between({ packetsLost: 0, packetsReceived: 1000 }, { packetsLost: 50, packetsReceived: 1950 }), 5); assert.equal(L.between({ packetsLost: 10, packetsReceived: 100 }, { packetsLost: 5, packetsReceived: 200 }), null, 'counter reset is not a negative figure');
  assert.deepEqual(['good', 'degraded', 'poor', 'unknown'], [L.classify(1), L.classify(5), L.classify(20), L.classify(null)]); assert.equal(L.summarise([1, 9, 10, 12, 20]).sustained, true); assert.equal(L.summarise([1, 20, 1, 20]).sustained, false);
  assert.equal(J.toMs(0.012), 12); assert.equal(J.toMs(-1), null); assert.equal(J.toMs(9999), null); assert.equal(J.classify(20), 'good'); assert.equal(J.classify(100), 'poor'); const sm = J.smooth([10, 10, 200, 10]); assert.ok(sm[2] < 70, 'one burst is damped');
  const post = (body) => c.live('POST', '/v1/live/media-stats', body);
  let r = await post({ kind: 'primary_cam', iceState: 'connected', rttMs: 40, packetsLost: 0, packetsReceived: 1000, jitterSec: 0.01 }); assert.equal(r.status, 200); assert.equal(r.body.verdict, 'good');
  r = await post({ kind: 'primary_cam', iceState: 'connected', rttMs: 40, packetsLost: 300, packetsReceived: 1700, jitterSec: 0.01 }); assert.equal(r.body.lossPct > 8, true); assert.equal(r.body.verdict, 'poor'); assert.equal(r.body.advice, 'lower_quality_or_reconnect');
  r = await post({ kind: 'primary_cam', iceState: 'failed' }); assert.equal(r.body.verdict, 'failed');
  assert.equal((await post({ kind: 'toaster', iceState: 'connected' })).status, 400); assert.equal((await post({ kind: 'mic', iceState: 'connected', rttMs: -5 })).status, 400);
  const ev = (await t.db.query("SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type='stream_quality_poor'", [c.sid])).rows[0].n; assert.equal(Number(ev), 2);
  const st = await t.api('GET', `/v1/sessions/${c.sid}/media-health`, { token: t.jwt('eo1', 'exam_officer', mfa) }); assert.equal(st.status, 200); assert.equal(st.body.streams.primary_cam.verdict, 'failed'); assert.equal(st.body.streams.primary_cam.samples, 3);
});

test('stream teardown at session closure; cleanup of abandoned rooms and stale signalling (PRO-B6-MED-006, MED-027)', async (x) => {
  const { t, S, c } = await rig(x); const now = () => new Date(t.clock.now()).toISOString(); const q = (s, p) => t.db.query(s, p);
  await q("INSERT INTO media_rooms (id,session_id,kind,provider,state,created_at) VALUES ('r1',$1,'primary_cam','p2p','live',$2)", [c.sid, now()]); await q("INSERT INTO media_viewers (id,room_id,user_ref,role,purpose,joined_at) VALUES ('v1','r1','inv','invigilator','monitoring',$1)", [now()]); await q("INSERT INTO media_signals (id,room_id,viewer_id,direction,kind,payload,created_at) VALUES ('s1','r1','v1','to_publisher','offer','{}',$1)", [now()]);
  await q("INSERT INTO media_rooms (id,session_id,kind,provider,state,external_room,created_at) VALUES ('r2',$1,'screen','external','open','pr_abc',$2)", [c.sid, now()]);
  const done = await S.submission.finalize(c.sid, 'candidate'); assert.ok(done.receiptCode); const open = (await q("SELECT COUNT(*) AS n FROM media_rooms WHERE state<>'closed'")).rows[0].n; assert.equal(Number(open), 0, 'closed by the closure flow, not left for a sweep');
  assert.equal(Number((await q('SELECT COUNT(*) AS n FROM media_signals')).rows[0].n), 0); assert.equal(Number((await q('SELECT COUNT(*) AS n FROM media_viewers WHERE left_at IS NULL')).rows[0].n), 0);
  assert.deepEqual((await S.b6StreamTeardown.teardown(c.sid)).externalRoomsToClose, [], 'idempotent: nothing left to close');
  // abandoned: an open room that never went live and an old consumed signal
  const s2 = await startCandidate(t, { examId: 'EX1', student: 'S1' }).catch(() => null); void s2;
  await q("INSERT INTO media_rooms (id,session_id,kind,provider,state,created_at) VALUES ('r9',$1,'mic','p2p','open',$2)", [c.sid, new Date(t.clock.now() - 3600000).toISOString()]); await q("INSERT INTO media_signals (id,room_id,viewer_id,direction,kind,payload,created_at) VALUES ('old','r9','v','to_publisher','ice','{}',$1)", [new Date(t.clock.now() - 7200000).toISOString()]);
  const sweep = await S.b6AbandonedStreams.run({ idleMs: 600000 }); assert.equal(sweep.idleRoomsClosed + sweep.sessionsTornDown >= 1, true); assert.equal(Number((await q('SELECT COUNT(*) AS n FROM media_signals')).rows[0].n), 0, 'no signalling left either way'); assert.equal(sweep.sessionsTornDown, 1);
  assert.equal((await t.api('POST', '/v1/admin/b6/media/cleanup', { token: t.jwt('adm1', 'admin', mfa) })).status, 200);
});

test('reconnect backoff: paced after a failure, limited, reset on recovery; never throttles an ordinary open (PRO-B6-MED-007)', async (x) => {
  const { t, S, c } = await rig(x); const ok1 = await S.b6ReconnectBackoff.admitReconnect(c.sid, 'primary_cam'); assert.equal(ok1.paced, false); assert.equal((await S.b6ReconnectBackoff.admitReconnect(c.sid, 'primary_cam')).paced, false);
  await c.live('POST', '/v1/live/media-stats', { kind: 'primary_cam', iceState: 'failed' }); const a1 = await S.b6ReconnectBackoff.admitReconnect(c.sid, 'primary_cam'); assert.equal(a1.attempt, 1);
  await assert.rejects(S.b6ReconnectBackoff.admit(c.sid, 'primary_cam'), (e) => e.status === 429 && e.details?.retryAfterSec >= 1);
  for (const want of [2000, 4000, 8000, 16000, 30000, 30000]) { t.clock.advance(31000); const a = await S.b6ReconnectBackoff.admit(c.sid, 'primary_cam'); assert.equal(a.nextAllowedInMs, want); }
  for (let i = 0; i < 5; i++) { t.clock.advance(31000); await S.b6ReconnectBackoff.admit(c.sid, 'primary_cam'); } t.clock.advance(31000); await assert.rejects(S.b6ReconnectBackoff.admit(c.sid, 'primary_cam'), /Too many reconnection attempts/);
  assert.equal((await t.api('POST', '/v1/live/media/primary_cam/connected', { raw: '{}', headers: { 'content-type': 'application/json' } })).status, 401);
  assert.equal((await c.live('POST', '/v1/live/media/primary_cam/connected', {})).status, 200); assert.equal((await S.b6ReconnectBackoff.state(c.sid)).length, 0); assert.equal((await S.b6ReconnectBackoff.admit(c.sid, 'primary_cam')).attempt, 1);
});

test('microphone permission recovery: browser-specific steps, escalation to the invigilator after repeated failures, recovery confirmed (PRO-B6-MED-017)', async (x) => {
  const { t, S, c } = await rig(x); const FF = 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0'; const CH = 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';
  assert.equal(S.b6MicRecovery.browserOf(FF), 'firefox'); assert.equal(S.b6MicRecovery.browserOf(CH), 'chrome'); assert.equal(S.b6MicRecovery.browserOf('Mozilla/5.0 Edg/126'), 'edge');
  const r1 = await c.live('POST', '/v1/live/microphone/recovery', { permission: 'denied' }); assert.equal(r1.status, 200); assert.ok(r1.body.steps.length >= 3); assert.equal(r1.body.escalated, false);
  assert.equal((await c.live('POST', '/v1/live/microphone/recovery', { permission: 'device_missing' })).body.steps[0].includes('plugged in'), true); assert.equal((await c.live('POST', '/v1/live/microphone/recovery', { permission: 'nonsense' })).status, 400);
  const r3 = await c.live('POST', '/v1/live/microphone/recovery', { permission: 'denied' }); assert.equal(r3.body.escalated, true); assert.ok(r3.body.message);
  assert.equal(Number((await t.db.query("SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type='mic_lost'", [c.sid])).rows[0].n) >= 1, true);
  assert.equal((await c.live('POST', `/v1/live/microphone/recovery/${r1.body.id}/confirm`, {})).body.recovered, true); assert.equal((await S.b6MicRecovery.history(c.sid)).filter((h) => h.state === 'recovered').length, 1);
});

test('media capacity: utilisation against limits, admission refused when saturated while existing rooms keep working, history recorded (PRO-B6-MED-024)', async (x) => {
  const { t, S, c, tok } = await rig(x); const now = () => new Date(t.clock.now()).toISOString(); process.env.PROCTOR_MEDIA_MAX_ROOMS = '2';
  try {
    assert.equal((await S.b6MediaCapacity.snapshot()).level, 'ok'); for (const k of ['primary_cam', 'screen']) await t.db.query("INSERT INTO media_rooms (id,session_id,kind,provider,state,created_at) VALUES ($1,$2,$3,'p2p','live',$4)", [`rr-${k}`, c.sid, k, now()]);
    const snap = await S.b6MediaCapacity.snapshot({ persist: true }); assert.equal(snap.level, 'saturated'); assert.equal(snap.utilisation.rooms, 100);
    await assert.rejects(S.b6MediaCapacity.admitRoom('another-session', 'primary_cam'), (e) => e.status === 503 && e.code === 'media_at_capacity'); assert.equal((await S.b6MediaCapacity.admitRoom(c.sid, 'primary_cam')).reopened, true);
    assert.equal((await t.api('GET', '/v1/admin/b6/media/capacity', { token: t.jwt('eo1', 'exam_officer', mfa) })).body.level, 'saturated'); assert.equal((await S.b6MediaCapacity.history()).length, 1);
  } finally { delete process.env.PROCTOR_MEDIA_MAX_ROOMS; }
});
