import test from 'node:test';
import assert from 'node:assert/strict';
import { enterOnly, readyWaiting } from './g3-helpers.js';
import { world, alert, rejects, sup, inv, inv2, rev, uid, iso } from './b8-helpers.js';
import { startCandidate } from './helpers.js';

/** A second candidate, started, optionally assigned. */
const second = async (w, student = 'S2', assignTo = null) => {
  const c = await startCandidate(w.t, { student });
  if (assignTo) {
    await w.db.query(
      'INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [uid(), 'EX1', c.sid, assignTo, 'sup1', iso(w.t)],
    );
  }
  return c;
};

test('board preferences: saved per person, validated, reset to the defaults (PRO-G3-DSK-201)', async (x) => {
  const w = await world(x);
  const P = w.S.g3DskBoardPrefs;
  const first = await P.get(inv);
  assert.equal(first.density, 'comfortable');
  assert.equal(first.sound, false);
  assert.equal(first.flash, true);
  assert.deepEqual(first.sort, { key: 'priority', dir: 'asc' });
  const saved = await P.save(inv, {
    density: 'large',
    sound: true,
    sort: { key: 'time_left', dir: 'desc' },
  });
  assert.equal(saved.density, 'large');
  assert.equal(saved.sound, true);
  assert.deepEqual(saved.sort, { key: 'time_left', dir: 'desc' });
  assert.equal((await P.get(inv2)).density, 'comfortable', 'another person is untouched');
  await rejects(assert, P.save(inv, { density: 'enormous' }), 400);
  await rejects(assert, P.save(inv, {}), 400, 'empty_patch');
  await rejects(assert, P.save(inv, { sort: { key: 'colour' } }), 400);
  await rejects(assert, P.get(rev), 403);
  assert.equal((await P.reset(inv)).density, 'comfortable');
});

test('board filters and sorting: scoped, validated, faceted and ordered (PRO-G3-DSK-202)', async (x) => {
  const w = await world(x);
  const c2 = await second(w, 'S2', 'inv1');
  await alert(w, { severity: 'critical' });
  const Q = w.S.g3DskBoardQuery;
  const all = await Q.query(inv, {});
  assert.equal(all.total, 2);
  assert.equal(all.items.length, 2);
  assert.equal(all.items[0].studentRef, 'S1', 'the session with a critical alert is first');
  assert.ok(all.items[0].why.some((s) => /critical/.test(s)));
  assert.equal(all.facets.exams[0].count, 2);
  const crit = await Q.query(inv, { band: 'critical' });
  assert.deepEqual(
    crit.items.map((t) => t.studentRef),
    ['S1'],
  );
  assert.equal(crit.hiddenByFilters, 1);
  const byName = await Q.query(inv, { sort: 'candidate', dir: 'desc' });
  assert.deepEqual(
    byName.items.map((t) => t.studentRef),
    ['S2', 'S1'],
  );
  assert.equal((await Q.query(inv, { search: 's2' })).items[0].sessionId, c2.sid);
  assert.equal((await Q.query(inv, { state: 'paused' })).items.length, 0);
  assert.equal((await Q.query(inv2, {})).total, 0, 'a person with no assignments sees nothing');
  assert.equal((await Q.query(sup, {})).total, 2);
  await rejects(assert, Q.query(inv, { band: 'purple' }), 400);
  await rejects(assert, Q.query(inv, { sort: 'luck' }), 400);
  await rejects(assert, Q.query(inv, { search: 'x'.repeat(61) }), 400);
  await rejects(assert, Q.query(rev, {}), 403);
});

test('saved views: validated, limited, one default, private to the person (PRO-G3-DSK-205)', async (x) => {
  const w = await world(x);
  const V = w.S.g3DskSavedViews;
  const a = await V.create(inv, {
    name: 'Trouble only',
    config: { band: ['critical', 'attention'], sort: 'time_left', junk: 'dropped' },
  });
  assert.deepEqual(a.config, { band: 'critical,attention', sort: 'time_left' });
  await rejects(
    assert,
    V.create(inv, { name: 'trouble only', config: { band: 'critical' } }),
    409,
    'view_name_taken',
  );
  await rejects(assert, V.create(inv, { name: 'Empty', config: {} }), 400, 'empty_view');
  await rejects(assert, V.create(inv, { name: 'Bad', config: { sort: 'luck' } }), 400);
  const b = await V.create(inv, {
    name: 'Everything',
    config: { examId: 'EX1' },
    makeDefault: true,
  });
  assert.equal(b.isDefault, true);
  await V.setDefault(inv, a.id);
  const list = await V.list(inv);
  assert.equal(list.items.filter((v) => v.isDefault).length, 1);
  assert.equal(list.items.find((v) => v.isDefault).id, a.id);
  assert.equal((await w.S.g3DskBoardPrefs.get(inv)).defaultView, a.id);
  await rejects(assert, V.update(inv2, a.id, { config: { examId: 'EX1' } }), 404);
  assert.equal((await V.rename(inv, a.id, { name: 'Needs me' })).name, 'Needs me');
  await V.remove(inv, a.id);
  assert.equal(
    (await w.S.g3DskBoardPrefs.get(inv)).defaultView,
    null,
    'removing the default clears it',
  );
  for (let i = 0; i < 11; i += 1)
    await V.create(inv, { name: `View ${i}`, config: { examId: 'EX1' } });
  await rejects(
    assert,
    V.create(inv, { name: 'One too many', config: { examId: 'EX1' } }),
    409,
    'view_limit',
  );
});

test('new red tile: announced once, forgotten when it calms down, announced again when it turns red again (PRO-G3-DSK-206)', async (x) => {
  const w = await world(x);
  const A = w.S.g3DskBoardAttention;
  assert.equal((await A.poll(inv)).newCritical.length, 0);
  const id = await alert(w, { severity: 'critical' });
  const first = await A.poll(inv);
  assert.equal(first.newCritical.length, 1);
  assert.equal(first.newCritical[0].studentRef, 'S1');
  assert.equal((await A.poll(inv)).newCritical.length, 0, 'announced once');
  assert.equal(
    (await A.poll(inv2)).newCritical.length,
    0,
    'another person with no assignment hears nothing',
  );
  await w.db.query("UPDATE proctoring_alerts SET status='dismissed' WHERE id=$1", [id]);
  assert.equal((await A.poll(inv)).criticalNow, 0);
  await alert(w, { severity: 'critical', rule: 'rule.other' });
  assert.equal((await A.poll(inv)).newCritical.length, 1, 'announced again after it calmed down');
  await w.S.g3DskBoardPrefs.save(inv, { sound: true, flash: false });
  const cue = (await A.poll(inv, { markSeen: false })).cue;
  assert.deepEqual(cue, { sound: true, flash: false });
  await A.resetSeen(inv);
  assert.equal((await A.poll(inv)).newCritical.length, 1);
});

test('roster progress: counts by stage, scoped names, clock (PRO-G3-DSK-208)', async (x) => {
  const w = await world(x);
  await enterOnly(w.t, 'S2');
  const R = w.S.g3DskRosterProgress;
  const p = await R.progress(inv, 'EX1');
  assert.equal(p.enrolled, 3);
  assert.equal(p.arrived, 2);
  assert.equal(p.percentArrived, 66.7);
  const stage = (k) => p.stages.find((s) => s.key === k);
  assert.equal(stage('not_arrived').count, 1);
  assert.equal(stage('in_exam').count, 1);
  assert.equal(stage('in_exam').names[0].studentRef, 'S1');
  assert.equal(p.clock.open, true);
  const other = await R.progress(inv2, 'EX1');
  assert.equal(other.arrived, 2, 'the counts are the same for everyone');
  assert.equal(stage('in_exam').count, other.stages.find((s) => s.key === 'in_exam').count);
  assert.equal(
    other.stages.find((s) => s.key === 'in_exam').names.length,
    0,
    'but names are only for sessions you can see',
  );
  await rejects(assert, R.progress(inv, 'NOPE'), 404);
});

test('late candidates: grace, waiting too long, window arithmetic and contact notes (PRO-G3-DSK-209)', async (x) => {
  const w = await world(x);
  await enterOnly(w.t, 'S2');
  const L = w.S.g3DskLateCandidates;
  assert.equal((await L.list(inv, 'EX1')).count, 0, 'inside the grace period nobody is late');
  w.t.clock.advance(11 * 60000);
  const late = await L.list(inv, 'EX1');
  assert.equal(late.notArrived, 1);
  assert.equal(late.items[0].studentRef, 'S3');
  assert.ok(late.items[0].lateMinutes >= 11);
  assert.equal(late.items[0].canStillFinishInWindow, true);
  assert.equal(late.stuckWaiting, 0);
  w.t.clock.advance(10 * 60000);
  assert.equal(
    (await L.list(inv, 'EX1')).stuckWaiting,
    1,
    'S2 has waited longer than fifteen minutes',
  );
  w.t.clock.advance(2 * 3600000);
  assert.equal(
    (await L.list(inv, 'EX1')).items.every((i) => i.canStillFinishInWindow === false),
    true,
  );
  const rec = await L.recordContact(inv, 'EX1', 'S3', {
    outcome: 'on_the_way',
    note: 'Said ten minutes',
  });
  assert.equal(rec.outcome, 'on_the_way');
  assert.equal(
    (await L.list(inv, 'EX1')).items.find((i) => i.studentRef === 'S3').lastContact.outcome,
    'on_the_way',
  );
  await rejects(assert, L.recordContact(inv, 'EX1', 'NOBODY', { outcome: 'reached' }), 404);
  await rejects(assert, L.recordContact(inv, 'EX1', 'S3', { outcome: 'shrugged' }), 400);
  await rejects(assert, L.list(inv, 'EX1', { graceMinutes: 90 }), 400);
});

test('readiness details: every check reported with its state (PRO-G3-DSK-211)', async (x) => {
  const w = await world(x, { start: false });
  const t = w.t;
  const c = await enterOnly(t, 'S1');
  await w.db.query(
    'INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [uid(), 'EX1', c.sid, 'inv1', 'sup1', iso(t)],
  );
  const R = w.S.g3DskReadiness;
  const r = await R.details(inv, c.sid);
  assert.equal(r.state, 'waiting');
  assert.equal(r.ready, false);
  const identity = r.checks.find((k) => k.key === 'identity');
  assert.ok(['waiting', 'ok', 'problem'].includes(identity.state));
  assert.ok(r.checks.some((k) => k.key === 'consent'));
  assert.ok(r.checks.every((k) => ['ok', 'waiting', 'problem', 'info'].includes(k.state)));
  assert.ok(Array.isArray(r.blockers));
  await rejects(assert, R.details(inv2, c.sid), 404);
});

test('bulk admit: previews who is ready, refuses a stale count, admits only the ready ones (PRO-G3-DSK-210)', async (x) => {
  const w = await world(x, { start: false });
  const ready = await readyWaiting(w.t, 'S1');
  const notReady = await enterOnly(w.t, 'S2');
  // A ready candidate is let in by the system straight away unless a person is holding the door, so put this one back to waiting.
  await w.db.query("UPDATE proctoring_sessions SET state='waiting' WHERE id=$1", [ready.sid]);
  for (const c of [ready, notReady]) {
    await w.db.query(
      'INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [uid(), 'EX1', c.sid, 'inv1', 'sup1', iso(w.t)],
    );
  }
  const B = w.S.g3DskBulkAdmit;
  const ids = [ready.sid, notReady.sid];
  const plan = await B.preview(inv, { sessionIds: ids });
  assert.equal(plan.count, 2);
  assert.equal(plan.willAdmit, 1);
  assert.equal(plan.willSkip, 1);
  assert.equal(plan.items.find((i) => i.sessionId === notReady.sid).willAdmit, false);
  assert.ok(plan.items.find((i) => i.sessionId === notReady.sid).problems.length > 0);
  await rejects(
    assert,
    B.preview(inv, { sessionIds: [ready.sid, 'not-a-session'] }),
    400,
    'not_in_scope',
  );
  await rejects(
    assert,
    B.admit(inv, { sessionIds: ids, expected: 2, reason: 'Everyone finished checks' }),
    409,
    'list_changed',
  );
  await rejects(assert, B.admit(inv, { sessionIds: ids, expected: 1, reason: 'no' }), 400);
  await rejects(
    assert,
    B.admit(inv2, { sessionIds: ids, expected: 1, reason: 'Everyone finished checks' }),
    400,
    'not_in_scope',
  );
  const done = await B.admit(inv, {
    sessionIds: ids,
    expected: 1,
    reason: 'Everyone finished checks',
  });
  assert.equal(done.admitted, 1);
  assert.equal(done.skipped, 1);
  assert.equal(done.results.find((r) => r.sessionId === notReady.sid).outcome, 'skipped');
  const state = (await w.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [ready.sid]))
    .rows[0].state;
  assert.equal(state, 'admitted');
  // A candidate someone chose to hold is never let in by a group action, even when everything else is ready.
  const held = await readyWaiting(w.t, 'S3');
  await w.db.query("UPDATE proctoring_sessions SET state='waiting' WHERE id=$1", [held.sid]);
  await w.db.query(
    'INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [uid(), 'EX1', held.sid, 'inv1', 'sup1', iso(w.t)],
  );
  await w.S.b8InvWaiting.decide(
    inv,
    held.sid,
    'hold',
    'Waiting for their invigilator to call them',
  );
  const heldPlan = await B.preview(inv, { sessionIds: [held.sid] });
  assert.equal(heldPlan.willAdmit, 0);
  assert.match(heldPlan.items[0].problems[0], /Held by inv1/);
  assert.equal(
    (await w.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [notReady.sid])).rows[0]
      .state,
    'waiting',
  );
  assert.equal((await B.history(inv)).items.length, 1);
  await rejects(
    assert,
    B.admit(inv, { sessionIds: [notReady.sid], expected: 0, reason: 'Trying again' }),
    409,
    'nobody_ready',
  );
});

test('pins: private, limited, dropped when the session ends, and shown first on the board (PRO-G3-DSK-270)', async (x) => {
  const w = await world(x);
  const c2 = await second(w, 'S2', 'inv1');
  const PIN = w.S.g3DskSessionPins;
  await alert(w, { severity: 'critical' });
  const before = await w.S.g3DskBoardQuery.query(inv, {});
  assert.equal(before.items[0].studentRef, 'S1');
  const pinned = await PIN.pin(inv, c2.sid, { note: 'Asked about the clock' });
  assert.equal(pinned.count, 1);
  const after = await w.S.g3DskBoardQuery.query(inv, {});
  assert.equal(after.items[0].studentRef, 'S2', 'pinned sessions come first');
  assert.equal(after.items[0].pinNote, 'Asked about the clock');
  assert.equal((await w.S.g3DskBoardQuery.query(inv, { pinned: '1' })).items.length, 1);
  assert.equal(
    (await w.S.g3DskBoardQuery.query(inv, { pinnedFirst: '0' })).items[0].studentRef,
    'S1',
  );
  assert.equal(
    (await w.S.g3DskBoardQuery.query(sup, {})).items.some((t) => t.pinned),
    false,
    'nobody else sees it',
  );
  assert.equal((await PIN.isPinned(inv, c2.sid)).pinned, true);
  await rejects(assert, PIN.pin(inv2, c2.sid, {}), 404);
  await w.db.query("UPDATE proctoring_sessions SET state='submitted' WHERE id=$1", [c2.sid]);
  assert.equal((await PIN.list(inv)).items.length, 0, 'a pin on a finished session is dropped');
  await rejects(assert, PIN.pin(inv, c2.sid, {}), 409, 'session_ended');
  await rejects(assert, PIN.unpin(inv, c2.sid), 404);
});
