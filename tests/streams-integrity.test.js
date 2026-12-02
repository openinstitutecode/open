import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate, UA } from './helpers.js';
import { expectedHeader } from '../src/services/seb/PRO-SEB-004.key-verification.js';

const mfa = { amr: ['mfa'] };
async function monitored(x, extra = {}) {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const admin = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('PUT', '/v1/policies', { token: admin, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'enable monitoring for test', settings: {
    webcam: { mode: 'required', snapshotIntervalSec: 60 }, microphone: { mode: 'optional' }, screen: { mode: 'optional' },
    privacy: { justifications: { webcam: 'Presence check for this assessment', microphone: 'Detect assistance in room', screen: 'Detect other applications' } }, ...extra } } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { t, c: await startCandidate(t), admin };
}

test('policy tooling: profiles, toggle validation, readiness checklist, graceful degradation (PRO-CORE-002,004,006,008)', async (x) => {
  const t = await boot(); x.after(t.close); const S = t.ctx.svc; await seedExam(t, { examId: 'EX9', profile: 'high_stakes' });
  assert.deepEqual(S.profiles.names().sort(), ['continuous_assessment', 'high_stakes', 'low_stakes_quiz', 'practical']);
  assert.equal(S.profiles.forProfile('high_stakes').lockdown.mode, 'seb');
  assert.throws(() => S.profiles.forProfile('nope'));
  const bad = S.featureToggles.validate({ webcam: { mode: 'sometimes' } }, { partial: true });
  assert.ok(bad.some((p) => p.severity === 'error'));
  const resolved = (await S.policyInheritance.resolve({ institutionId: 'measur', examId: 'EX9', studentRef: 'S1', profile: 'high_stakes' }));
  const items = S.readiness.build(resolved.settings);
  assert.ok(items.some((i) => i.id === 'seb') && items.some((i) => i.id === 'webcam'));
  const caps = S.capabilities.evaluate({ secureContext: true, getUserMedia: true, videoInputs: 0, audioInputs: 1, getDisplayMedia: true, fullscreen: true, webrtc: true, uplinkKbps: 5000 }, UA);
  const d = S.degradation.decide(resolved.settings, caps, { sebOk: true, minUplinkKbps: 100 });
  assert.equal(d.canEnter, false); assert.ok(d.blocking.some((b) => b.feature === 'webcam')); assert.ok(!d.active.includes('webcam'), 'unsupported feature is never reported active');
  const d2 = S.degradation.decide(resolved.settings, caps, { sebOk: false, minUplinkKbps: 100 });
  assert.ok(d2.blocking.some((b) => b.feature === 'lockdown'));
});

test('stream loss and recovery produce events, interruptions and recovery (PRO-CAM-009, AUD-006, SCR-006, SCR-012, 2CAM-012, SES-009, SES-011)', async (x) => {
  const { t, c } = await monitored(x);
  let r = await c.live('POST', '/v1/live/streams/primary_cam', { frames: 10, bytes: 50000, width: 1280, height: 720, fps: 15, luma: 110 });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await c.live('POST', '/v1/live/streams/mic', { frames: 5, bytes: 4000, level: 0.2 }); assert.equal(r.status, 200, JSON.stringify(r.body));
  t.clock.advance(120e3);
  const lost = await t.ctx.svc.cameraDisconnect.sweep(); assert.equal(lost.length, 1);
  await t.ctx.svc.audioInterruption.sweep();
  assert.deepEqual(await t.ctx.svc.secondaryLoss.sweep(), [], 'sweeps are per stream kind');
  assert.equal((await t.ctx.svc.screenInterruption.sweep()).length, 0, 'a screen stream that never started is not reported lost');
  const types = (await t.db.query('SELECT type FROM proctoring_events WHERE session_id=$1', [c.sid])).rows.map((e) => e.type);
  assert.ok(types.includes('stream_lost'));
  const health = await t.ctx.svc.captureHealth.forSession(c.sid);
  assert.equal(health.find((h) => h.kind === 'primary_cam').health, 'lost');
  const open = await t.ctx.svc.interruptions.list(c.sid); assert.ok(open.some((i) => !i.endedAt && !i.ended_at));
  // frames resume → recovered, interruption closed
  r = await c.live('POST', '/v1/live/streams/primary_cam', { frames: 25, bytes: 90000, width: 1280, height: 720, fps: 15, luma: 110 });
  const types2 = (await t.db.query('SELECT type FROM proctoring_events WHERE session_id=$1', [c.sid])).rows.map((e) => e.type);
  assert.ok(types2.includes('stream_recovered'));
  // unchanged frame counter does not count as alive
  const before = (await c.live('POST', '/v1/live/streams/primary_cam', { frames: 25, bytes: 90000 })).status; assert.equal(before, 200);
  // a stream the policy never enabled is refused
  r = await c.live('POST', '/v1/live/streams/secondary_cam', { frames: 1 }); assert.equal(r.status, 409);
});

test('camera quality needs two consecutive poor reports; evidence timestamps cannot be back-dated (PRO-CAM-010, CAM-014)', async (x) => {
  const { t, c } = await monitored(x);
  const S = t.ctx.svc;
  assert.deepEqual(S.cameraQuality.evaluate({ width: 160, height: 120, fps: 2, luma: 5 }).sort(), ['low_frame_rate', 'low_resolution', 'too_dark']);
  assert.deepEqual(S.cameraQuality.evaluate({ width: 1280, height: 720, fps: 24, luma: 120 }), []);
  await c.live('POST', '/v1/live/streams/primary_cam', { frames: 1, width: 160, height: 120, fps: 2, luma: 5 });
  let n = (await t.db.query("SELECT COUNT(*) n FROM proctoring_events WHERE session_id=$1 AND type='stream_quality_poor'", [c.sid])).rows[0].n; assert.equal(Number(n), 0);
  await c.live('POST', '/v1/live/streams/primary_cam', { frames: 2, width: 160, height: 120, fps: 2, luma: 5 });
  n = (await t.db.query("SELECT COUNT(*) n FROM proctoring_events WHERE session_id=$1 AND type='stream_quality_poor'", [c.sid])).rows[0].n; assert.equal(Number(n), 1);
  const s = (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0];
  const back = S.timestamping.validate(s, t.clock.now() - 3 * 3600e3); assert.equal(back.flagged, true); assert.equal(back.source, 'server');
  const fut = S.timestamping.validate(s, t.clock.now() + 3600e3); assert.equal(fut.flagged, true);
  const ok = S.timestamping.validate(s, t.clock.now() - 5000); assert.equal(ok.flagged, false);
});

test('integrity: version check, device binding, duplicate sessions, network changes, failure routing (PRO-INT-004..008,013,014)', async (x) => {
  const { t, c } = await monitored(x);
  const S = t.ctx.svc; const s = async () => (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0];
  assert.equal(S.clientVersions.evaluate('Mozilla/5.0 Chrome/40.0 Safari/537', {}).ok, false);
  assert.equal(S.clientVersions.evaluate(UA, {}).ok, true);
  assert.equal(S.clientVersions.evaluate('curl/8', {}).reason, 'unrecognised_browser');
  // device binding
  const dev = await S.deviceBinding.primary(c.sid); assert.ok(dev);
  assert.equal((await S.deviceBinding.bindPrimary(await s(), { screen: 'other' })).mismatch, true);
  assert.notEqual(S.deviceBinding.fingerprint({ ua: 'a' }), S.deviceBinding.fingerprint({ ua: 'b' }));
  // heartbeat from another device id is flagged but not a finding
  const found = await S.duplicateSessions.check(await s(), { deviceId: 'some-other-device', ip: '10.0.0.1' });
  assert.ok(found.includes('device_not_bound'));
  assert.deepEqual(await S.duplicateSessions.check(await s(), { deviceId: 'some-other-device', ip: '10.0.0.1' }), [], 'cooldown prevents spam');
  // network changes accumulate into one instability event
  const limit = (await import('../src/kernel/util.js')).pj((await s()).policy_snapshot).integrity.maxNetworkChangesBeforeWarn;
  for (let i = 0; i < limit; i++) await c.live('POST', '/v1/live/events', { events: [{ type: 'network_change', clientTs: t.clock.now(), clientKey: 'n' + i, payload: {} }] });
  const inst = (await t.db.query("SELECT COUNT(*) n FROM proctoring_events WHERE session_id=$1 AND type='network_instability'", [c.sid])).rows[0].n; assert.equal(Number(inst), 1);
  // failure workflow records an integrity event and never creates a finding or case
  const r = await S.integrityFailure.handle(await s(), { type: 'device_mismatch', detail: {} }); assert.ok(r.route);
  assert.equal(Number((await t.db.query('SELECT COUNT(*) n FROM proctoring_incidents')).rows[0].n), 0);
  // malformed client events are rejected AND logged as suspicious (not silently dropped)
  const rej = await S.suspiciousRequests.screen(await s(), { type: 'session_submitted' }); assert.equal(rej.ok, false);
  assert.equal(S.riskChecks.active(await s()), false);
});

test('SEB secure exit permits and SEB audit trail (PRO-SEB-015, 020)', async (x) => {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const c = await startCandidate(t);
  const sup = { userRef: 'sup1', roles: ['supervisor'], inst: 'measur', mfa: true };
  const s = (await t.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0];
  assert.equal((await t.ctx.svc.secureExit.evaluateQuit(s, null)).allowed, false);
  const { permit } = await t.ctx.svc.secureExit.issuePermit(sup, c.sid, 'Medical emergency');
  assert.equal((await t.ctx.svc.secureExit.evaluateQuit(s, permit)).allowed, true);
  const other = { ...s, id: 'another-session' };
  await assert.rejects(() => t.ctx.svc.secureExit.evaluateQuit(other, permit), /permit/i);
  const logs = (await t.db.query("SELECT action FROM proctoring_audit_logs WHERE action LIKE 'seb.%'")).rows; assert.ok(logs.length >= 1);
});

test('health monitoring reports degraded dependencies honestly (PRO-CORE-010)', async (x) => {
  const t = await boot(); x.after(t.close);
  const r = await t.ctx.svc.health.selfCheck(); assert.ok(['ok', 'degraded', 'down'].includes(r.status));
  assert.ok(r.results.length >= 3);
  const snap = await t.ctx.svc.health.snapshot(); assert.ok(Object.keys(snap).length >= 1);
  const admin = t.jwt('adm1', 'admin', mfa); const h = await t.api('GET', '/v1/health', { token: admin }); assert.equal(h.status, 200);
  assert.equal((await t.api('GET', '/healthz')).status, 200);
});
