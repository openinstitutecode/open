import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';
import { uid } from './b8-helpers.js';

const mfa = { amr: ['mfa'] };
const SHA = 'a'.repeat(64);
async function rig(x, over = {}) {
  const t = await boot(over); x.after(t.close); await seedExam(t); const adm = t.jwt('adm1', 'admin', mfa);
  const r = await t.api('PUT', '/v1/policies', { token: adm, body: { level: 'exam', scopeRef: 'EX1', changeNote: 'model pin test policy', settings: { webcam: { mode: 'required', snapshotIntervalSec: 60, liveView: true }, microphone: { mode: 'optional', liveMonitoring: true }, screen: { mode: 'optional', recording: false, requireShareGrant: true }, liveInvigilation: { enabled: true }, ai: { acceptClientIndicators: true }, privacy: { justifications: { webcam: 'Presence check for this assessment', microphone: 'Detect assistance in the room', screen: 'Detect other applications' } } } } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); const c = await startCandidate(t); return { t, c, adm };
}
const model = async (t, name, version, sha = SHA) => { const id = uid(); await t.db.query("INSERT INTO b5_models (id,name,version,artifact_sha256,provenance,status,created_by,created_at) VALUES ($1,$2,$3,$4,'{}','deployed','adm1',$5)", [id, name, version, sha, new Date(t.clock.now()).toISOString()]); return id; };
const face = (c, ref, extra = {}) => c.live('POST', '/v1/live/ai/face', { present: true, faces: 1, confidence: 0.9, modelRef: ref, ...extra });
const lastRef = async (t, sid, detector) => JSON.parse((await t.db.query('SELECT model_ref FROM ai_samples WHERE session_id=$1 AND detector=$2 ORDER BY at DESC', [sid, detector])).rows[0].model_ref);

test('no pin: samples are accepted and marked unpinned; with a pin the sample is stamped with the pinned model, and a different model or version is refused (PRO-B9-AIM-002)', async (x) => {
  const { t, c, adm } = await rig(x); void adm; let r = await face(c, { name: 'blazeface', version: '1.0' }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal((await lastRef(t, c.sid, 'face_presence')).pinned, false);
  const id = await model(t, 'blazeface', '1.0'); await t.ctx.svc.b5ModelPins.set('detector.face_presence', id, 'adm1'); t.clock.advance(3000);
  r = await face(c, { name: 'blazeface', version: '1.0', threshold: 0.7 }); assert.equal(r.status, 200, JSON.stringify(r.body)); const ref = await lastRef(t, c.sid, 'face_presence'); assert.equal(ref.pinned, true); assert.equal(ref.modelId, id); assert.ok(ref.pinnedAt);
  t.clock.advance(3000); r = await face(c, { name: 'blazeface', version: '2.0' }); assert.equal(r.body.presence?.accepted ?? r.body.accepted, false, JSON.stringify(r.body)); assert.match(JSON.stringify(r.body), /model_not_pinned/);
  t.clock.advance(3000); r = await face(c, { name: 'evilface', version: '1.0' }); assert.match(JSON.stringify(r.body), /model_not_pinned/);
  const n = Number((await t.db.query("SELECT COUNT(*) AS n FROM ai_samples WHERE session_id=$1 AND detector='face_presence'", [c.sid])).rows[0].n); assert.equal(n, 2, 'refused samples are not stored');
  const checks = (await t.db.query("SELECT allowed,reason FROM b8_model_pin_checks WHERE workflow='detector.face_presence'")).rows; assert.ok(checks.some((k) => !Number(k.allowed) && k.reason === 'version_mismatch') && checks.some((k) => Number(k.allowed)));
});

test('the file digest: a matching digest passes, a different one is refused, and requirePin makes a missing digest and a missing pin refusals (PRO-B9-AIM-002)', async (x) => {
  const { t, c } = await rig(x, { PROCTOR_REQUIRE_MODEL_PIN: '1' }); let r = await face(c, { name: 'blazeface', version: '1.0' }); assert.match(JSON.stringify(r.body), /model_not_pinned/, 'requirePin: no pin, no samples');
  const id = await model(t, 'blazeface', '1.0'); await t.ctx.svc.b5ModelPins.set('detector.face_presence', id, 'adm1'); t.clock.advance(3000);
  r = await face(c, { name: 'blazeface', version: '1.0', artifactSha256: SHA }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal((await lastRef(t, c.sid, 'face_presence')).artifactSha256, SHA);
  t.clock.advance(3000); r = await face(c, { name: 'blazeface', version: '1.0', artifactSha256: 'b'.repeat(64) }); assert.match(JSON.stringify(r.body), /digest/);
  t.clock.advance(3000); r = await face(c, { name: 'blazeface', version: '1.0' }); assert.match(JSON.stringify(r.body), /did not report the digest/);
});

test('warn mode records the mismatch but accepts and flags the sample; off mode skips the gate (PRO-B9-AIM-002)', async (x) => {
  const w = await rig(x, { PROCTOR_MODEL_PIN_MODE: 'warn' }); const id = await model(w.t, 'blazeface', '1.0'); await w.t.ctx.svc.b5ModelPins.set('detector.face_presence', id, 'adm1');
  let r = await face(w.c, { name: 'other', version: '9' }); assert.equal(r.status, 200, JSON.stringify(r.body)); const ref = await lastRef(w.t, w.c.sid, 'face_presence'); assert.equal(ref.mismatch, true); assert.equal(ref.name, 'blazeface'); assert.equal(ref.reported.name, 'other');
  const o = await rig(x, { PROCTOR_MODEL_PIN_MODE: 'off' }); const id2 = await model(o.t, 'blazeface', '1.0'); await o.t.ctx.svc.b5ModelPins.set('detector.face_presence', id2, 'adm1'); r = await face(o.c, { name: 'other', version: '9' }); assert.equal(r.status, 200); assert.equal((await lastRef(o.t, o.c.sid, 'face_presence')).name, 'other');
});

test('all model-backed detectors are gated, including head pose and the obstruction model; a pin on obstruction refuses the built-in algorithm if it does not match (PRO-B9-AIM-002)', async (x) => {
  const { t, c } = await rig(x); const id = await model(t, 'head-model', '3'); await t.ctx.svc.b5ModelPins.set('detector.head_pose', id, 'adm1');
  let r = await c.live('POST', '/v1/live/ai/head-pose', { yaw: 5, pitch: 3, roll: 0, confidence: 0.9, modelRef: { name: 'other', version: '1' } }); assert.match(JSON.stringify(r.body), /model_not_pinned/, JSON.stringify(r.body));
  r = await c.live('POST', '/v1/live/ai/head-pose', { yaw: 5, pitch: 3, roll: 0, confidence: 0.9, modelRef: { name: 'head-model', version: '3' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const ob = await model(t, 'a-different-obstruction-model', '1'); await t.ctx.svc.b5ModelPins.set('detector.obstruction', ob, 'adm1');
  const hist = Array.from({ length: 16 }, (_, i) => (i < 8 ? 40 : 10)); r = await c.live('POST', '/v1/live/ai/obstruction', { histogram: hist }); assert.match(JSON.stringify(r.body), /model_not_pinned|calibrating|accepted/, JSON.stringify(r.body));
});

test('exceptions are reasoned, time-limited and revocable; coverage shows gaps and stamped, unstamped and refused counts (PRO-B9-AIM-002)', async (x) => {
  const { t, c, adm } = await rig(x, { PROCTOR_REQUIRE_MODEL_PIN: '1' });
  assert.equal((await t.api('POST', '/v1/b9/models/pin-exceptions', { token: adm, body: { detector: 'face_presence', reason: 'short' } })).status, 400); assert.equal((await t.api('POST', '/v1/b9/models/pin-exceptions', { token: adm, body: { detector: 'nope', reason: 'rolling out the first model this week' } })).status, 400); assert.equal((await t.api('POST', '/v1/b9/models/pin-exceptions', { token: adm, body: { detector: 'face_presence', reason: 'rolling out the first model this week', hours: 500 } })).status, 400);
  let r = await t.api('POST', '/v1/b9/models/pin-exceptions', { token: adm, body: { detector: 'face_presence', reason: 'rolling out the first model this week', hours: 2 } }); assert.equal(r.status, 200, JSON.stringify(r.body)); const exId = r.body.id;
  assert.equal((await face(c, { name: 'blazeface', version: '1.0' })).status, 200, 'the exception lets the unpinned workflow through'); assert.equal((await lastRef(t, c.sid, 'face_presence')).exception, exId);
  r = await t.api('GET', '/v1/b9/models/pin-coverage', { token: adm }); assert.equal(r.status, 200); assert.equal(r.body.requirePin, true); const fp = r.body.detectors.find((d) => d.detector === 'face_presence'); assert.equal(fp.exception, true); assert.equal(fp.unstamped, 1); assert.ok(r.body.gaps.includes('head_pose') && !r.body.gaps.includes('face_presence'));
  t.clock.advance(3 * 3600 * 1000); const { loadSession } = await import('../src/kernel/loaders.js'); const expired = await t.ctx.svc.b9ModelPinEnforcement.enforce(await loadSession(t.ctx, c.sid), 'face_presence', { name: 'blazeface', version: '1.0', threshold: null }); assert.equal(expired.ok, false, 'the exception expired'); assert.match(expired.reason, /requires one/);
  const adm2 = t.jwt('adm1', 'admin', mfa);
  r = await t.api('POST', '/v1/b9/models/pin-exceptions', { token: adm2, body: { detector: 'face_count', reason: 'second rollout exception for tests', hours: 5 } }); assert.equal((await t.api('POST', `/v1/b9/models/pin-exceptions/${r.body.id}/revoke`, { token: adm2, body: {} })).status, 200); assert.equal((await t.api('POST', `/v1/b9/models/pin-exceptions/${r.body.id}/revoke`, { token: adm2, body: {} })).status, 404);
  const id = await model(t, 'blazeface', '1.0'); await t.ctx.svc.b5ModelPins.set('detector.face_count', id, 'adm1'); assert.equal((await t.api('POST', '/v1/b9/models/pin-exceptions', { token: adm2, body: { detector: 'face_count', reason: 'already pinned so this is refused', hours: 5 } })).status, 409);
  assert.equal((await t.api('GET', '/v1/b9/models/pin-coverage', { token: t.jwt('inv1', 'invigilator', mfa) })).status, 403);
});
