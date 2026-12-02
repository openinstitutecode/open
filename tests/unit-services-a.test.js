// Unit tests (PRO-B9-QA-003): each service factory is called directly with a stub context, so no server, database or clock is involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BASE_SETTINGS } from '../src/services/core/PRO-CORE-002.profiles.js';
import streamPrioritization from '../src/services/accessibility/PRO-ACC-009.stream-prioritization.js';
import cameraConflicts from '../src/services/streams/PRO-2CAM-016.camera-conflicts.js';
import lowBandwidth from '../src/services/accessibility/PRO-ACC-007.low-bandwidth.js';
import riskChecks from '../src/services/integrity/PRO-INT-013.risk-based-checks.js';
import explain from '../src/services/ai/PRO-AI-009.explainable-alerts.js';
import workload from '../src/services/live/PRO-LIVE-010.workload-balancing.js';
import deviceCompatibility from '../src/services/admin/PRO-ADM-003.device-compatibility.js';
import { minUplinkKbps } from '../src/services/core/PRO-CORE-006.readiness-checklist.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const session = (patch = {}, extra = {}) => { const s = clone(BASE_SETTINGS); for (const [path, v] of Object.entries(patch)) { const keys = path.split('.'); let o = s; for (const k of keys.slice(0, -1)) o = o[k]; o[keys.at(-1)] = v; } return { id: 's1', profile: 'standard', policy_snapshot: JSON.stringify(s), ...extra }; };
const svc = (mod, ctx = {}) => mod.factory(ctx);
const PRINCIPAL = { userRef: 'u', roles: ['admin'], inst: 'inst' };

test('unit: stream prioritisation keeps required channels first, then optional ones by value while the budget lasts (PRO-ACC-009, PRO-B9-QA-003)', () => {
  const s = svc(streamPrioritization);
  const all = session({ 'webcam.mode': 'required', 'webcam.liveView': true, 'screen.mode': 'optional', 'screen.recording': false, 'microphone.mode': 'optional', 'microphone.liveMonitoring': true, 'secondaryCamera.mode': 'optional' });
  let p = s.plan(all, 2000); assert.deepEqual(p.keep, ['webcam', 'screen', 'microphone', 'secondary_camera']); assert.deepEqual(p.suspend, []); assert.equal(p.plannedKbps, 400 + 200 + 48 + 300); assert.equal(p.budgetInsufficientForRequired, false);
  p = s.plan(all, 700); assert.deepEqual(p.keep, ['webcam', 'screen', 'microphone']); assert.deepEqual(p.suspend, ['secondary_camera']); assert.equal(p.plannedKbps, 648);
  p = s.plan(all, 450); assert.deepEqual(p.keep, ['webcam', 'microphone'], 'the 48 kbps microphone still fits after the webcam'); assert.deepEqual(p.suspend, ['screen', 'secondary_camera']);
  p = s.plan(all, 100); assert.equal(p.budgetInsufficientForRequired, true); assert.deepEqual(p.keep, ['webcam'], 'a required channel is never shed');
  const off = session({ 'webcam.mode': 'off', 'screen.mode': 'off', 'microphone.mode': 'off', 'secondaryCamera.mode': 'off' }); p = s.plan(off, 0); assert.deepEqual(p, { keep: [], suspend: [], requiredKbps: 0, plannedKbps: 0, budgetKbps: 0, budgetInsufficientForRequired: false });
  const rec = session({ 'webcam.mode': 'off', 'screen.mode': 'required', 'screen.recording': true, 'microphone.mode': 'required', 'microphone.liveMonitoring': false, 'secondaryCamera.mode': 'off' }); p = s.plan(rec, 5000); assert.equal(p.requiredKbps, 800 + 16);
});

test('unit: camera conflicts name each problem separately and say when there is none (PRO-2CAM-016, PRO-B9-QA-003)', () => {
  const e = svc(cameraConflicts).evaluate; const cam = (deviceId, label, extra = {}) => ({ deviceId, label, width: 1280, height: 720, opened: true, ...extra });
  assert.deepEqual(e({ cameras: [cam('a', 'Integrated Camera')] }), { conflicts: [], ok: true }); assert.equal(e(undefined).ok, true); assert.equal(e({}).ok, true);
  const codes = (r, o) => e(r, o).conflicts.map((c) => c.code);
  assert.deepEqual(codes({ cameras: [cam('a', 'X'), cam('a', 'Y')], simultaneousCameras: 2 }), ['duplicate_device_id']);
  assert.deepEqual(codes({ cameras: [cam('a', 'Same Cam'), cam('b', 'same cam')], simultaneousCameras: 2 }), ['duplicate_label']);
  for (const name of ['OBS Virtual Camera', 'ManyCam Virtual Webcam', 'Snap Camera', 'DroidCam Source 3', 'EpocCam HD']) assert.ok(codes({ cameras: [cam('a', name)] }).includes('virtual_camera_name'), name);
  assert.deepEqual(codes({ cameras: [cam('a', 'A'), cam('b', 'B')], simultaneousCameras: 1 }), ['cannot_open_two_cameras']); assert.deepEqual(codes({ cameras: [cam('a', 'A'), cam('b', 'B')], simultaneousCameras: 1 }, { companionPaired: true }), [], 'a paired phone removes the need');
  assert.deepEqual(codes({ cameras: [cam('a', 'A', { opened: false, error: 'NotReadableError' })] }), ['camera_in_use']); assert.deepEqual(codes({ cameras: [cam('a', 'A', { opened: false })] }), [], 'not opened but no error is not a conflict');
  assert.equal(e({ cameras: [cam('a', 'A'), cam('b', 'B', { label: '' }), cam(undefined, 'C')], simultaneousCameras: 3 }).ok, true);
});

test('unit: low-bandwidth decision follows policy, measurement and force (PRO-ACC-007, PRO-B9-QA-003)', async () => {
  const events = []; const rows = []; const ctx = { db: { query: async () => ({ rows }) }, record: async (_s, ev) => events.push(ev) }; const s = svc(lowBandwidth, ctx);
  const base = session({ 'webcam.mode': 'required', 'webcam.liveView': true, 'lowBandwidth.allowed': true, 'lowBandwidth.forced': false }); const need = minUplinkKbps(JSON.parse(base.policy_snapshot));
  let d = s.decide(base, need - 1); assert.equal(d.active, true); assert.equal(d.reason, 'uplink_below_requirement'); assert.ok(d.suspendOptional.includes('live_view')); assert.ok(d.keep.includes('answer_autosave'));
  d = s.decide(base, need); assert.equal(d.active, false); assert.equal(d.reason, null); assert.deepEqual(d.suspendOptional, []); assert.equal(s.decide(base, undefined).active, false); assert.equal(s.decide(base, NaN).measuredKbps, NaN);
  assert.equal(s.decide(session({ 'lowBandwidth.allowed': false, 'lowBandwidth.forced': false }), 1).active, false, 'not allowed means never active');
  const forced = session({ 'lowBandwidth.allowed': true, 'lowBandwidth.forced': true }); d = s.decide(forced, 99999); assert.equal(d.active, true); assert.equal(d.reason, 'forced_by_accommodation_or_policy'); assert.ok(d.requiredKbps < minUplinkKbps({ ...JSON.parse(forced.policy_snapshot), lowBandwidth: { forced: false } }));
  await s.observe(base, need - 1); assert.equal(events.length, 1); assert.equal(events[0].payload.lowBandwidthMode, true);
  rows.push({ payload: JSON.stringify({ lowBandwidthMode: true }) }); await s.observe(base, need - 1); assert.equal(events.length, 1, 'no change, no event'); await s.observe(base, need + 500); assert.equal(events.length, 2); assert.equal(events[1].payload.lowBandwidthMode, false);
  rows.length = 0; await s.observe(base, need + 500); assert.equal(events.length, 2, 'never in the mode and still not: nothing to record');
});

test('unit: risk-based checks run only for high-stakes or strict exams and raise one failure per problem (PRO-INT-013, PRO-B9-QA-003)', async () => {
  const failures = []; let primary = { fingerprint_hash: 'h1' }; let now = 1_000_000;
  const ctx = { clock: { now: () => now }, svc: { deviceBinding: { primary: async () => primary, fingerprint: (t) => (t.screen === '1920x1080' ? 'h1' : 'h2') }, integrityFailure: { handle: async (_s, f) => failures.push(f.type) } } }; const s = svc(riskChecks, ctx);
  assert.equal(s.active(session()), false); assert.equal(s.active(session({}, { profile: 'high_stakes' })), true); assert.equal(s.active(session({ 'integrity.strict': true })), true);
  assert.deepEqual(await s.run(session(), { traits: { screen: '1x1' }, clientTime: 0 }), { ran: false }); assert.deepEqual(failures, []);
  const hs = session({}, { profile: 'high_stakes' });
  assert.deepEqual(await s.run(hs, { traits: { screen: '1920x1080' }, clientTime: now }), { ran: true, problems: [] });
  assert.deepEqual((await s.run(hs, { traits: { screen: '800x600' }, clientTime: now })).problems, ['fingerprint_changed']);
  assert.deepEqual((await s.run(hs, { traits: { screen: '1920x1080' }, clientTime: now - 61000 })).problems, ['clock_drift']); assert.deepEqual((await s.run(hs, { clientTime: now + 120000 })).problems, ['clock_drift']);
  assert.deepEqual((await s.run(hs, { traits: { screen: '800x600' }, clientTime: now - 90000 })).problems, ['fingerprint_changed', 'clock_drift']);
  assert.deepEqual((await s.run(hs, { clientTime: 'soon' })).problems, [], 'a non-number time is ignored'); assert.deepEqual((await s.run(hs, { clientTime: now - 60000 })).problems, [], '60 seconds exactly is allowed');
  primary = null; assert.deepEqual((await s.run(hs, { traits: { screen: 'x' }, clientTime: now })).problems, [], 'no bound device, nothing to compare'); assert.equal(failures.filter((f) => f === 'clock_drift').length, 3);
});

test('unit: an alert explanation lists contributing events with their confidence band, skips missing ones and states the limits honestly (PRO-AI-009, PRO-B9-QA-003)', async () => {
  const alert = { id: 'a1', rule_id: 'r1', kind: 'integrity', severity: 'high', title: 'Looked away', status: 'open', explanation: JSON.stringify({ contributingEvents: [{ id: 'e1' }, { id: 'gone' }, { id: 'e2' }] }) };
  const events = { e1: { id: 'e1', category: 'integrity', confidence: 0.7, seq: '4', type: 'indicator_face_absent', occurred_at: '2026-01-01T00:00:00.000Z', source: 'model:blazeface', model_ref: JSON.stringify({ name: 'blazeface', version: '1' }), payload: '{"estimate":"no_face_in_frame"}' }, e2: { id: 'e2', category: 'technical', confidence: null, seq: '5', type: 'heartbeat_missed', occurred_at: '2026-01-01T00:00:05.000Z', source: 'server', model_ref: null, payload: '{}' } };
  let current = alert; const ctx = { db: { query: async (sql, p) => ({ rows: sql.includes('proctoring_alerts') ? (current && p[0] === current.id ? [current] : []) : events[p[0]] ? [events[p[0]]] : [] }) }, svc: { confidence: { band: (e) => (e.confidence === null ? 'observed' : 'estimate') } } }; const s = svc(explain, ctx);
  let r = await s.forAlert('a1'); assert.equal(r.contributing.length, 2); assert.equal(r.contributing[0].confidenceBand, 'estimate'); assert.equal(r.contributing[0].seq, 4); assert.match(r.limits, /model estimates/); assert.ok(r.otherExplanationsToConsider.includes('camera angle or lighting'));
  current = { ...alert, kind: 'technical', explanation: JSON.stringify({ contributingEvents: [{ id: 'e2' }] }) }; r = await s.forAlert('a1'); assert.match(r.limits, /not evidence of misconduct/); assert.ok(r.otherExplanationsToConsider.includes('network or device fault'));
  current = { ...alert, explanation: null }; r = await s.forAlert('a1'); assert.deepEqual(r.contributing, []); await assert.rejects(s.forAlert('nope'), (e) => e.status === 404);
});

test('unit: workload balancing gives each session to the least loaded invigilator, breaking ties by sessions then name (PRO-LIVE-010, PRO-B9-QA-003)', async () => {
  const load = { alice: { sessions: ['s1', 's2'], alerts: 0 }, bob: { sessions: ['s3'], alerts: 1 }, cara: { sessions: [], alerts: 0 } }; const unassigned = [{ id: 'n1' }, { id: 'n2' }, { id: 'n3' }, { id: 'n4' }]; const assigned = [];
  const ctx = { db: { query: async (sql, p) => { if (sql.includes('FROM invigilator_assignments a JOIN')) return { rows: (load[p[0]]?.sessions || []).map((id) => ({ session_id: id })) }; if (sql.includes('COUNT(*)')) { const who = Object.keys(load).find((k) => load[k].sessions.includes(p[0])); return { rows: [{ n: String(load[who].alerts) }] }; } return { rows: unassigned }; } }, svc: { rbac: { hasPermission: (pr, perm) => pr.roles.includes('admin') && perm === 'assignment.manage' }, assignment: { assign: async (_p, sid, inv) => assigned.push([sid, inv]) } } }; const s = svc(workload, ctx);
  assert.deepEqual(await s.loads(['alice', 'bob', 'cara']), [{ invigilator: 'alice', sessions: 2, openHighAlerts: 0, load: 2 }, { invigilator: 'bob', sessions: 1, openHighAlerts: 1, load: 3 }, { invigilator: 'cara', sessions: 0, openHighAlerts: 0, load: 0 }]);
  const out = await s.autoAssign(PRINCIPAL, 'EX1', ['alice', 'bob', 'cara']); assert.deepEqual(assigned.map(([, inv]) => inv), ['cara', 'cara', 'alice', 'cara'], 'cara 0 -> 1 -> 2, then alice (2, fewer sessions than cara 2? tie broken by sessions then name)');
  assert.equal(out.assigned.length, 4); assert.equal(out.finalLoads.find((l) => l.invigilator === 'cara').sessions, 3);
  await assert.rejects(s.autoAssign({ ...PRINCIPAL, roles: ['reviewer'] }, 'EX1', ['alice']), (e) => e.status === 403); await assert.rejects(s.autoAssign(PRINCIPAL, 'EX1', []), (e) => e.status === 400); await assert.rejects(s.autoAssign(PRINCIPAL, 'EX1', 'alice'), (e) => e.status === 400);
});

test('unit: the device compatibility report counts what blocked candidates by feature, browser and platform (PRO-ADM-003, PRO-B9-QA-003)', async () => {
  const mk = (ua, decision, caps = {}, at = 1000) => ({ id: Math.random().toString(), user_agent: ua, created_at: 'x', preflight: JSON.stringify({ at, decision, caps }) });
  const data = [mk('Mozilla/5.0 (Windows NT 10.0) Chrome', { canEnter: true, browser: { name: 'chrome' } }, { uplinkKbps: 900 }), mk('Mozilla/5.0 (Windows NT 10.0) Firefox', { canEnter: false, browser: { name: 'firefox' }, blocking: [{ feature: 'getDisplayMedia' }, { feature: 'webrtc' }] }, { mobile: false, uplinkKbps: 120 }), mk('Mozilla/5.0 (Linux; Android 14)', { canEnter: false, browser: { name: 'chrome' }, blocking: [{ feature: 'getDisplayMedia' }] }, { mobile: true }), mk('Mozilla/5.0 (iPhone; CPU iPhone OS 17) Safari', { canEnter: true }, { mobile: true }), mk('Mozilla/5.0 (Macintosh; Intel Mac OS X 14) Safari', { canEnter: true, browser: { name: 'safari' } }), mk('Mozilla/5.0 (X11; Linux x86_64)', { canEnter: true, browser: { name: 'chrome' } }), mk('curl/8', { canEnter: true, browser: { name: 'chrome' } }), mk('Mozilla/5.0 (Windows NT 10.0) Old', { canEnter: false, browser: { name: 'ie' } }, {}, 10), { id: 'x', user_agent: 'none', preflight: JSON.stringify({ at: 5000 }) }];
  let sql = ''; const ctx = { db: { query: async (q) => { sql = q; return { rows: data }; } }, svc: { rbac: { hasPermission: (p, perm) => p.roles.includes('admin') && perm === 'report.view' } } }; const s = svc(deviceCompatibility, ctx);
  let r = await s.report(PRINCIPAL); assert.equal(r.sessions, 8); assert.equal(r.cannotEnter, 3); assert.deepEqual(r.blockedByFeature, { getDisplayMedia: 2, webrtc: 1 }); assert.equal(r.byBrowser.chrome.sessions, 4); assert.equal(r.byBrowser.chrome.blocked, 1); assert.equal(r.byBrowser.unknown.sessions, 1); assert.equal(r.mobile, 2); assert.equal(r.lowUplink, 1);
  assert.deepEqual(Object.keys(r.byPlatform).sort(), ['android', 'ios', 'linux', 'macos', 'other', 'windows']); assert.equal(r.byPlatform.windows.blocked, 2);
  r = await s.report(PRINCIPAL, { sinceMs: 2000 }); assert.equal(r.sessions, 0 + 0, 'those older than the cut-off are ignored'); assert.ok(/AND exam_id/.test((await s.report(PRINCIPAL, { examId: 'EX1' }), sql)));
  await assert.rejects(s.report({ ...PRINCIPAL, roles: ['candidate'] }), (e) => e.status === 403);
});
