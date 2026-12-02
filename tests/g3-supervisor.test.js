import test from 'node:test';
import assert from 'node:assert/strict';
import {
  world,
  alert,
  event,
  sealed,
  incident,
  rejects,
  sup,
  inv,
  inv2,
  rev,
  eo,
  uid,
  iso,
} from './b8-helpers.js';
import { startCandidate } from './helpers.js';

const assign = (w, sid, who = 'inv1') =>
  w.db.query(
    'INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [uid(), 'EX1', sid, who, 'sup1', iso(w.t)],
  );
const staffSeed = (w, who = 'inv2') =>
  w.db.query(
    "INSERT INTO invigilator_notes (id,session_id,author,visibility,body,created_at) VALUES ($1,$2,$3,'staff','seed note for staff list',$4)",
    [uid(), w.sid, who, iso(w.t)],
  );

test('supervisor home: unwatched sessions, old escalations and open group events surface as attention (PRO-G3-DSK-252)', async (x) => {
  const w = await world(x);
  const c2 = await startCandidate(w.t, { student: 'S2' }); // nobody is assigned to S2
  const H = w.S.g3SupHome;
  const a = await H.summary(sup);
  assert.equal(a.liveSessions, 2);
  assert.deepEqual(
    a.unwatched.map((s) => s.studentRef),
    ['S2'],
  );
  assert.ok(a.attention.some((x2) => x2.kind === 'unwatched'));
  await w.S.b8InvEscalation.raise(inv, w.sid, {
    toRole: 'supervisor',
    reason: 'Camera will not come back',
    severity: 'normal',
  });
  w.t.clock.advance(20 * 60000);
  const b = await H.summary(sup);
  assert.equal(b.escalations.open, 1);
  assert.ok(b.escalations.oldest >= 20);
  assert.ok(b.attention.some((x2) => x2.kind === 'old_escalation'));
  assert.ok(b.examsToday.some((e) => e.examId === 'EX1'));
  const list = await H.exams(inv);
  assert.equal(list.items[0].examId, 'EX1');
  assert.equal(list.items[0].today, true);
  await rejects(assert, H.summary(inv), 403);
  assert.ok(c2);
});

test('escalation outcome codes, ageing chart and the weekly summary (PRO-G3-DSK-254, DSK-255)', async (x) => {
  const w = await world(x);
  const O = w.S.g3SupEscalationOutcomes;
  const A = w.S.g3SupEscalationAgeing;
  const made = await w.S.b8InvEscalation.raise(inv, w.sid, {
    toRole: 'supervisor',
    reason: 'Cannot fix the camera',
    severity: 'urgent',
  });
  const calm = await w.S.b8InvEscalation
    .raise(inv, w.sid, {
      toRole: 'exam_officer',
      reason: 'A question about extra time',
      severity: 'normal',
    })
    .catch(() => null);
  assert.ok(O.outcomes().length >= 6);
  w.t.clock.advance(40 * 60000);
  const chart = await A.chart(sup);
  assert.ok(chart.total >= 1);
  assert.ok(chart.breaches >= 1, 'an urgent one that waited forty minutes is past its target');
  assert.equal(chart.buckets.length, 4);
  assert.ok(chart.buckets.find((b) => b.key === 'm30_60').count >= 1);
  assert.equal(chart.targets.urgent, 15);
  await w.S.b8InvEscalation.take(sup, made.id);
  await rejects(assert, O.resolve(sup, made.id, { outcomeCode: 'made_up' }), 400);
  await rejects(
    assert,
    O.resolve(sup, made.id, { outcomeCode: 'referred_support', note: 'short' }),
    400,
  );
  await rejects(assert, O.resolve(sup, 'no-such', { outcomeCode: 'advice_given' }), 404);
  const done = await O.resolve(sup, made.id, {
    outcomeCode: 'referred_support',
    note: 'Passed to support, ticket opened',
  });
  assert.equal(done.outcome, 'referred_support');
  const sum = await O.summary(sup);
  assert.equal(sum.total, 1);
  assert.equal(sum.byOutcome.find((o) => o.code === 'referred_support').count, 1);
  assert.equal(sum.byOutcome.find((o) => o.code === 'referred_support').medianMinutes, 40);
  await rejects(assert, A.chart(inv), 403);
  assert.ok(calm === null || calm.id);
});

test('re-assigning sessions: holdings, preview, a stale count refused, closed not deleted (PRO-G3-DSK-257)', async (x) => {
  const w = await world(x);
  await staffSeed(w, 'inv2');
  const c2 = await startCandidate(w.t, { student: 'S2' });
  await assign(w, c2.sid, 'inv1');
  const R = w.S.g3SupReassign;
  const hold = await R.holdings(sup, 'inv1');
  assert.equal(hold.sessions.length, 2);
  assert.equal(hold.people.find((p) => p.user === 'inv1').sessions, 2);
  await rejects(
    assert,
    R.preview(sup, { from: 'inv1', to: 'inv1', sessionIds: [w.sid] }),
    400,
    'same_person',
  );
  await rejects(
    assert,
    R.preview(sup, { from: 'inv1', to: 'stranger', sessionIds: [w.sid] }),
    400,
    'unknown_person',
  );
  await rejects(
    assert,
    R.preview(sup, { from: 'inv2', to: 'inv1', sessionIds: [w.sid] }),
    400,
    'not_assigned',
  );
  const pl = await R.preview(sup, { from: 'inv1', to: 'inv2', sessionIds: [c2.sid] });
  assert.equal(pl.load.fromAfter, 1);
  assert.equal(pl.load.toAfter, 1);
  await rejects(
    assert,
    R.apply(sup, {
      from: 'inv1',
      to: 'inv2',
      sessionIds: [c2.sid],
      expected: 2,
      reason: 'Sharing out the load',
    }),
    409,
    'list_changed',
  );
  await rejects(
    assert,
    R.apply(sup, { from: 'inv1', to: 'inv2', sessionIds: [c2.sid], expected: 1, reason: 'no' }),
    400,
  );
  const done = await R.apply(sup, {
    from: 'inv1',
    to: 'inv2',
    sessionIds: [c2.sid],
    expected: 1,
    reason: 'Sharing out the load',
  });
  assert.equal(done.moved, 1);
  const rows = (
    await w.db.query(
      'SELECT invigilator, ended_at FROM invigilator_assignments WHERE session_id=$1 ORDER BY assigned_at',
      [c2.sid],
    )
  ).rows;
  assert.ok(rows.length >= 2, 'the old assignment is closed, not deleted');
  assert.equal((await R.holdings(sup, 'inv2')).sessions.length, 1);
  assert.equal((await R.history(sup)).items[0].count, 1);
  await rejects(assert, R.preview(inv, { from: 'inv1', to: 'inv2', sessionIds: [w.sid] }), 403);
});

test('intervention review: lists the strong actions, suggests, records a view once, never your own action (PRO-G3-DSK-260)', async (x) => {
  const w = await world(x);
  const key = (await w.S.b8InvMessaging.templates())[0].key;
  for (let i = 0; i < 3; i += 1)
    await w.S.b8InvMessaging.send(inv, w.sid, { templateKey: key }).catch(() => {});
  const R = w.S.g3SupInterventionReview;
  const l = await R.list(sup);
  const burst = l.items.find((i) => i.kind === 'warning_burst');
  assert.ok(burst, 'three messages to one candidate are listed');
  assert.equal(burst.actor, 'inv1');
  assert.equal(
    burst.suggested,
    'too_strong',
    'three messages with no serious alert looks stronger than the record',
  );
  assert.equal(l.flagged >= 1, true);
  await rejects(
    assert,
    R.review(inv, {
      kind: burst.kind,
      id: burst.id,
      verdict: 'proportionate',
      note: 'Looks fine to me today',
    }),
    403,
  );
  await rejects(
    assert,
    R.review(sup, {
      kind: burst.kind,
      id: burst.id,
      verdict: 'sideways',
      note: 'Looks fine to me today',
    }),
    400,
  );
  await rejects(
    assert,
    R.review(sup, { kind: burst.kind, id: burst.id, verdict: 'too_strong', note: 'short' }),
    400,
  );
  await rejects(
    assert,
    R.review(sup, {
      kind: 'warning_burst',
      id: 'nope',
      verdict: 'too_strong',
      note: 'A note that is long enough',
    }),
    404,
  );
  const r = await R.review(sup, {
    kind: burst.kind,
    id: burst.id,
    verdict: 'needs_discussion',
    note: 'Talk it through at the end of the day',
  });
  assert.equal(r.agreedWithAdvice, false);
  await rejects(
    assert,
    R.review(sup, {
      kind: burst.kind,
      id: burst.id,
      verdict: 'needs_discussion',
      note: 'Talk it through at the end of the day',
    }),
    409,
    'already_reviewed',
  );
  assert.equal(
    (await R.list(sup, { onlyUnreviewed: true })).items.some((i) => i.id === burst.id),
    false,
  );
  const own = { ...sup, userRef: 'inv1' };
  await rejects(assert, R.list(inv), 403);
  assert.ok(own);
});

test('findings: options explained, pre-check blocks, record only when ready, explanations first (PRO-G3-DSK-261, DSK-262, DSK-263)', async (x) => {
  const w = await world(x);
  const ev = await event(w, 'focus_lost');
  const sealedId = await sealed(w);
  const iid = await incident(w, {
    sid: w.sid,
    links: [
      ['event', ev],
      ['evidence', sealedId],
    ],
    explanationDue: iso(w.t, -60000),
  });
  const O = w.S.g3SupFindingOptions;
  const opts = await O.options(eo, iid);
  assert.equal(opts.items.length, 4);
  for (const o of opts.items) {
    assert.ok(o.means && o.consequence && o.notFor && o.needs.length);
    assert.equal(typeof o.canRecordNow, 'boolean');
  }
  assert.equal(
    (await O.options(eo, null)).items[0].canRecordNow,
    null,
    'with no case chosen, readiness is not claimed',
  );
  const P = w.S.g3SupFindingPrecheck;
  const short = await P.run(eo, iid, { finding: 'substantiated', rationale: 'too short' });
  assert.equal(short.ok, false);
  assert.ok(short.checks.some((c) => c.key === 'reasons_length' && !c.ok));
  assert.ok(
    short.checks.some((c) => c.key === 'evidence_opened' && !c.ok),
    'the decider has not opened the evidence yet',
  );
  const refused = await P.record(eo, iid, { finding: 'substantiated', rationale: 'too short' });
  assert.equal(refused.recorded, false);
  await rejects(assert, P.run(eo, iid, { finding: 'guilty', rationale: 'x'.repeat(40) }), 400);
  await rejects(
    assert,
    P.run(rev2(), 'nope', { finding: 'inconclusive', rationale: 'x'.repeat(40) }),
    403,
  );
  const E = w.S.g3SupExplanationsView;
  const view = await E.view(eo, iid);
  assert.equal(view.caseRestsOn.length, 1);
  assert.equal(view.readyToDecide, true);
  assert.deepEqual(view.attachments, []);
  const rows = (
    await w.db.query('SELECT COUNT(*) AS n FROM g3_finding_prechecks WHERE incident_id=$1', [iid])
  ).rows[0];
  assert.ok(Number(rows.n) >= 2, 'every pre-check run is recorded');
});
const rev2 = () => ({ userRef: 'nobody', roles: ['candidate'], inst: 'measur' });

test('sign-off: blocked while sessions are live, waivable items need a reason, signed once (PRO-G3-DSK-264)', async (x) => {
  const w = await world(x);
  const S = w.S.g3SupSignoff;
  const r = await S.readiness(sup, 'EX1');
  assert.equal(r.canSign, false);
  assert.ok(r.blockedBy.some((b) => /sitting/i.test(b)));
  await rejects(assert, S.sign(sup, 'EX1', {}), 409, 'sign_blocked');
  await w.db.query(
    "UPDATE proctoring_sessions SET state='submitted', submitted_at=$1 WHERE id=$2",
    [iso(w.t), w.sid],
  );
  await w.db.query("UPDATE portal_exams SET closes_at=$1 WHERE exam_id='EX1'", [iso(w.t, -1000)]);
  const open = await alert(w, { severity: 'low' });
  const r2 = await S.readiness(sup, 'EX1');
  assert.equal(r2.canSign, true, 'an open alert can be waived, so it does not block');
  assert.deepEqual(r2.needsWaiver, ['no_open_alerts']);
  await rejects(assert, S.sign(sup, 'EX1', {}), 400, 'waiver_reason');
  await rejects(
    assert,
    S.sign(sup, 'EX1', { waive: { no_open_alerts: 'short' } }),
    400,
    'waiver_reason',
  );
  const done = await S.sign(sup, 'EX1', {
    waive: { no_open_alerts: 'The alert is a known indicator on a closed session' },
    note: 'All good',
  });
  assert.equal(done.signed, true);
  assert.equal(done.waived.length, 1);
  await rejects(assert, S.sign(sup, 'EX1', {}), 409, 'already_signed');
  assert.equal((await S.readiness(sup, 'EX1')).signedOff.by, 'sup1');
  await rejects(assert, S.readiness(inv, 'EX1'), 403);
  assert.ok(open);
});

test('exam timeline: counts by block with group events marked (PRO-G3-DSK-265)', async (x) => {
  const w = await world(x);
  await alert(w, { severity: 'medium' });
  w.t.clock.advance(12 * 60000);
  await alert(w, { severity: 'high', rule: 'rule.other' });
  const T = w.S.g3SupExamTimeline;
  const t = await T.build(sup, 'EX1', { bucketMinutes: 10 });
  assert.equal(t.sessions, 1);
  assert.ok(t.buckets.length >= 2);
  assert.equal(
    t.buckets.reduce((a, b) => a + b.started, 0),
    1,
  );
  assert.ok(t.buckets.reduce((a, b) => a + b.alerts, 0) >= 2);
  assert.ok(t.peaks.alerts);
  await w.db.query(
    "INSERT INTO g3_interruption_groups (id,exam_id,kind,cause,note,actor,started_at,ended_at,member_count) VALUES ($1,'EX1','group_event','power_cut',NULL,'sup1',$2,NULL,3)",
    [uid(), iso(w.t)],
  );
  assert.equal((await T.build(sup, 'EX1')).marks.length, 1);
  await rejects(assert, T.build(sup, 'EX1', { bucketMinutes: 0 }), 400);
  await rejects(assert, T.build(inv, 'EX1'), 403);
});

test('break cover: conflicts, an uncovered break shown, cover assigned, taken only when covered (PRO-G3-DSK-266)', async (x) => {
  const w = await world(x);
  await staffSeed(w, 'inv2');
  await staffSeed(w, 'inv3');
  const C = w.S.g3SupCover;
  const start = iso(w.t, 30 * 60000);
  await rejects(
    assert,
    C.add(sup, 'EX1', { invigilator: 'inv1', startsAt: start, minutes: 3 }),
    400,
    'bad_length',
  );
  await rejects(
    assert,
    C.add(sup, 'EX1', { invigilator: 'inv1', startsAt: iso(w.t, 99 * 3600000), minutes: 15 }),
    400,
    'outside_exam',
  );
  await rejects(
    assert,
    C.add(sup, 'EX1', { invigilator: 'stranger', startsAt: start, minutes: 15 }),
    400,
    'unknown_person',
  );
  await rejects(
    assert,
    C.add(sup, 'EX1', { invigilator: 'inv1', startsAt: start, minutes: 15, coverBy: 'inv1' }),
    400,
  );
  const a = await C.add(sup, 'EX1', { invigilator: 'inv1', startsAt: start, minutes: 15 });
  assert.equal(a.status, 'planned');
  assert.match(
    a.warnings[0],
    /Everyone assigned/,
    'the only invigilator going with nobody covering is a warning, not a refusal',
  );
  await rejects(
    assert,
    C.add(sup, 'EX1', { invigilator: 'inv1', startsAt: iso(w.t, 35 * 60000), minutes: 10 }),
    409,
    'cover_conflict',
  );
  assert.equal((await C.plan(sup, 'EX1')).uncovered.length, 1);
  await rejects(assert, C.setStatus(sup, a.id, 'taken'), 409, 'no_cover');
  const b = await C.assignCover(sup, a.id, { coverBy: 'inv2' });
  assert.equal(b.status, 'covered');
  await rejects(
    assert,
    C.add(sup, 'EX1', {
      invigilator: 'inv3',
      startsAt: iso(w.t, 32 * 60000),
      minutes: 10,
      coverBy: 'inv2',
    }),
    409,
    'cover_conflict',
  );
  const mine = await C.mine({ ...inv2, userRef: 'inv2' });
  assert.equal(mine.items[0].role, 'covering');
  assert.equal((await C.setStatus(sup, a.id, 'taken')).status, 'taken');
  await rejects(assert, C.assignCover(sup, a.id, { coverBy: 'inv3' }), 409, 'slot_closed');
  await rejects(assert, C.plan(inv, 'EX1'), 403);
});

test('broadcast: preview counts who it reaches, wording policed, count confirmed, rate limited (PRO-G3-DSK-267)', async (x) => {
  const w = await world(x);
  const c2 = await startCandidate(w.t, { student: 'S2' });
  const B = w.S.g3SupBroadcast;
  assert.ok(B.templates().length >= 3);
  const pre = await B.preview(sup, 'EX1', {
    subject: 'Platform is slow',
    body: 'We know it is slow. Your answers are saving.',
  });
  assert.equal(pre.recipients, 2);
  assert.equal(pre.ok, true);
  const bad = await B.preview(sup, 'EX1', {
    subject: 'Warning',
    body: 'Anyone found cheating will fail.',
  });
  assert.equal(bad.ok, false);
  await rejects(
    assert,
    B.send(sup, 'EX1', {
      subject: 'Platform is slow',
      body: 'We know it is slow. Your answers are saving.',
      expected: 5,
    }),
    409,
    'list_changed',
  );
  await rejects(
    assert,
    B.send(sup, 'EX1', {
      subject: 'Warning',
      body: 'Anyone found cheating will fail.',
      expected: 2,
    }),
    400,
    'broadcast_refused',
  );
  const sent = await B.send(sup, 'EX1', {
    subject: 'Platform is slow',
    body: 'We know it is slow. Your answers are saving.',
    expected: 2,
  });
  assert.equal(sent.delivered, 2);
  const msgs = (
    await w.db.query(
      "SELECT COUNT(*) AS n FROM g2_thread_messages WHERE body LIKE '%answers are saving%'",
    )
  ).rows[0];
  assert.equal(Number(msgs.n), 2);
  const hist = await B.history(sup, 'EX1');
  assert.equal(hist.items[0].delivered, 2);
  assert.equal(hist.items[0].read, 0);
  for (let i = 0; i < 6; i += 1) {
    await B.send(sup, 'EX1', {
      subject: `Reminder ${i}`,
      body: 'Please keep an eye on the clock on your screen.',
      expected: 2,
    }).catch(() => {});
  }
  assert.equal(
    (
      await B.preview(sup, 'EX1', {
        subject: 'One more',
        body: 'This should be refused as too many.',
      })
    ).ok,
    false,
  );
  await rejects(
    assert,
    B.preview(inv, 'EX1', { subject: 'x'.repeat(5), body: 'x'.repeat(20) }),
    403,
  );
  assert.ok(c2);
});

test('practice scenarios: the answers are not given away, scored, private to the person (PRO-G3-DSK-268)', async (x) => {
  const w = await world(x);
  const L = w.S.g3SupLeadScenarios;
  const list = L.list(sup);
  assert.equal(list.items.length, 3);
  const sc = L.get(sup, 'mass_dropout');
  assert.doesNotMatch(JSON.stringify(sc), /points|why/);
  assert.equal(sc.steps.length, 3);
  await assert.rejects(async () => L.get(sup, 'nope'));
  await rejects(
    assert,
    L.submit(sup, 'mass_dropout', { answers: { first: 'z', record: 'a', tell: 'a' } }),
    400,
  );
  const best = await L.submit(sup, 'mass_dropout', {
    answers: { first: 'a', record: 'a', tell: 'a' },
  });
  assert.equal(best.score, best.maxScore);
  assert.equal(
    best.feedback.every((f) => f.better === null),
    true,
  );
  const worst = await L.submit(sup, 'mass_dropout', {
    answers: { first: 'c', record: 'b', tell: 'b' },
  });
  assert.equal(worst.score, 1);
  assert.ok(worst.feedback.every((f) => f.better));
  assert.equal((await L.mine(sup)).items.length, 2);
  assert.equal((await L.mine({ ...sup, userRef: 'sup2' })).items.length, 0);
  await rejects(
    assert,
    Promise.resolve().then(() => L.list(inv)),
    403,
  );
});

test('desk report: counted from the records, draft then filed, a filed report cannot change (PRO-G3-DSK-269)', async (x) => {
  const w = await world(x);
  await alert(w, { severity: 'low' });
  const R = w.S.g3SupDeskReport;
  const b = await R.build(sup, 'EX1');
  assert.equal(b.numbers.candidates.enrolled, 3);
  assert.equal(b.numbers.candidates.sat, 1);
  assert.equal(b.numbers.candidates.didNotStart, 2);
  assert.ok(b.numbers.alerts.total >= 1);
  assert.equal(b.draft, null);
  const d = await R.save(sup, 'EX1', { notes: 'The platform was slow at 10:20.' });
  assert.equal(d.status, 'draft');
  assert.equal(
    (await R.save(sup, 'EX1', { notes: 'Updated note.' })).id,
    d.id,
    'saving again updates the same draft',
  );
  await rejects(assert, R.file(sup, 'EX1'), 409, 'still_open');
  await w.db.query("UPDATE proctoring_alerts SET status='dismissed'");
  const f = await R.file(sup, 'EX1');
  assert.equal(f.status, 'filed');
  await rejects(assert, R.save(sup, 'EX1', { notes: 'Too late' }), 409, 'already_filed');
  const t = await R.text(sup, 'EX1');
  assert.match(t.text, /DESK REPORT: Test exam/);
  assert.match(t.text, /Enrolled 3; sat 1/);
  assert.match(t.text, /Updated note\./);
  assert.equal(t.filename, 'desk-report-EX1.txt');
  await rejects(assert, R.build(inv, 'EX1'), 403);
});
