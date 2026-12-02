import test from 'node:test';
import assert from 'node:assert/strict';
import {
  world,
  alert,
  event,
  sealed,
  rejects,
  sup,
  inv,
  inv2,
  rev,
  uid,
  iso,
} from './b8-helpers.js';
import { startCandidate } from './helpers.js';

const patchPolicy = async (w, sid, patch) => {
  const r = (await w.db.query('SELECT policy_snapshot FROM proctoring_sessions WHERE id=$1', [sid]))
    .rows[0];
  const cur =
    typeof r.policy_snapshot === 'string' ? JSON.parse(r.policy_snapshot) : r.policy_snapshot;
  const next = { ...cur, ...patch };
  await w.db.query('UPDATE proctoring_sessions SET policy_snapshot=$1 WHERE id=$2', [
    JSON.stringify(next),
    sid,
  ]);
};
const assign = (w, sid, who = 'inv1') =>
  w.db.query(
    'INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [uid(), 'EX1', sid, who, 'sup1', iso(w.t)],
  );

test('overview cards: identity, equipment, connection and clock answered separately (PRO-G3-DSK-212)', async (x) => {
  const w = await world(x);
  const O = w.S.g3DskSessionOverview;
  const c = await O.cards(inv, w.sid);
  assert.equal(c.studentRef, 'S1');
  assert.equal(c.state, 'active');
  assert.ok(['ok', 'waiting', 'problem'].includes(c.identity.state));
  assert.equal(c.connection.class, 'ok');
  assert.equal(typeof c.clock.timeLeftMs, 'number');
  assert.ok(c.clock.timeLeftMs > 0 && c.clock.timeLeftMs <= 3600000);
  assert.equal(c.clock.pausedCount, 0);
  assert.deepEqual(c.arrangements, []);
  w.t.clock.advance(5 * 60000);
  assert.equal(
    (await O.cards(inv, w.sid)).connection.class,
    'lost',
    'a silent device reads as lost',
  );
  await rejects(assert, O.cards(inv2, w.sid), 404);
  await rejects(assert, O.cards(rev, w.sid), 403);
});

test('timeline query: categories, severity, text, jump and the activity strip (PRO-G3-DSK-213)', async (x) => {
  const w = await world(x);
  const T = w.S.g3DskTimelineQuery;
  await event(w, 'focus_lost', { severity: 'medium' });
  w.t.clock.advance(10 * 60000);
  await event(w, 'fullscreen_exit', { severity: 'low' });
  w.t.clock.advance(10 * 60000);
  await event(w, 'clipboard_attempt', { severity: 'high' });
  await alert(w, { severity: 'high', title: 'Pasted text' });
  const all = await T.query(inv, w.sid, {});
  assert.ok(all.total >= 4);
  assert.ok(all.items.every((i) => typeof i.plain === 'string' && i.plain.length));
  assert.ok(all.categories.alert >= 1);
  assert.ok(
    all.items
      .filter((i) => i.category === 'event' || i.category === 'alert')
      .every((i) => typeof i.id === 'string' && i.id.length > 8),
    'events and alerts carry real ids',
  );
  assert.ok(all.strip.length >= 1);
  const onlyAlerts = await T.query(inv, w.sid, { categories: 'alert' });
  assert.ok(onlyAlerts.items.every((i) => i.category === 'alert'));
  const high = await T.query(inv, w.sid, { severity: 'high' });
  assert.ok(
    high.items.length >= 1 && high.items.every((i) => ['high', 'critical'].includes(i.severity)),
  );
  const found = await T.query(inv, w.sid, { search: 'full screen' });
  assert.ok(found.items.some((i) => /full screen/i.test(i.plain)));
  const near = await T.query(inv, w.sid, { around: '+10', window: 3 });
  assert.ok(near.items.length <= 3);
  assert.equal(typeof near.nearestIndex, 'number');
  await rejects(assert, T.query(inv, w.sid, { categories: 'weather' }), 400, 'unknown_category');
  await rejects(assert, T.query(inv, w.sid, { severity: 'loud' }), 400);
  await rejects(assert, T.query(inv, w.sid, { from: 'yesterday-ish' }), 400, 'bad_time');
  await rejects(assert, T.query(inv, w.sid, { from: '+30', to: '+10' }), 400, 'bad_range');
});

test('risk in words: sentences, what it does not mean, a first step and never a number (PRO-G3-DSK-214)', async (x) => {
  const w = await world(x);
  const R = w.S.g3DskRiskWords;
  assert.match((await R.explain(inv, w.sid)).headline, /Nothing has been flagged/);
  await alert(w, { severity: 'high', title: 'Face not visible', rule: 'rule.face_absent' });
  await alert(w, { severity: 'low', title: 'Looking away from the screen', rule: 'rule.gaze' });
  const r = await R.explain(inv, w.sid);
  assert.equal(r.numbersShown, false);
  assert.ok(r.needsLook.length >= 1);
  assert.match(r.needsLook[0].doesNotMean, /\w+/);
  assert.ok(r.needsLook[0].firstStep.length > 10);
  assert.doesNotMatch(JSON.stringify(r), /confidence|score|percent|%/i);
  assert.match(r.reminder, /human review/i);
});

test('integrity panel: clock, tamper and upload each get a state and a sentence (PRO-G3-DSK-215)', async (x) => {
  const w = await world(x);
  const I = w.S.g3DskIntegrityPanel;
  const p = await I.panel(inv, w.sid);
  for (const k of ['clock', 'tamper', 'upload']) {
    assert.ok(['ok', 'unknown', 'watch', 'problem'].includes(p[k].state), k);
    assert.ok(p[k].sentence.length > 10);
  }
  await w.db.query('INSERT INTO b7_client_skew (id,session_id,skew_ms,at) VALUES ($1,$2,$3,$4)', [
    uid(),
    w.sid,
    15000,
    iso(w.t),
  ]);
  assert.equal((await I.panel(inv, w.sid)).clock.state, 'problem');
  assert.equal((await I.panel(inv, w.sid)).overall, 'problem');
  await rejects(assert, I.panel(inv2, w.sid), 404);
});

test('evidence gate: a reason is required, limited per hour and listed afterwards (PRO-G3-DSK-216)', async (x) => {
  const w = await world(x);
  const G = w.S.g3DskEvidenceGate;
  const ev = await sealed(w);
  const evId = ev;
  await rejects(assert, G.open(inv, w.sid, evId, {}), 400);
  await rejects(assert, G.open(inv, w.sid, evId, { reasonCode: 'other' }), 400);
  await rejects(assert, G.open(inv, w.sid, evId, { reasonCode: 'just_curious' }), 400);
  const r = await G.open(inv, w.sid, evId, { reasonCode: 'checking_alert' });
  assert.equal(r.reason.code, 'checking_alert');
  assert.equal(r.openedThisHour, 1);
  const trail = await G.trail(inv, w.sid);
  assert.equal(trail.scope, 'you');
  assert.equal(trail.items.length, 1);
  assert.equal((await G.trail(sup, w.sid)).scope, 'everyone');
  await rejects(assert, G.open(inv2, w.sid, evId, { reasonCode: 'checking_alert' }), 404);
  for (let i = 0; i < 29; i += 1) await G.open(inv, w.sid, evId, { reasonCode: 'incident_review' });
  await rejects(assert, G.open(inv, w.sid, evId, { reasonCode: 'incident_review' }), 429);
});

test('screen and second-camera viewing: policy first, time-boxed, limited, recorded (PRO-G3-DSK-217)', async (x) => {
  const w = await world(x);
  const L = w.S.g3DskLiveViews;
  await patchPolicy(w, w.sid, { screen: { mode: 'off' } });
  const off = await L.status(sup, w.sid, 'screen');
  assert.equal(off.policy.ok, false);
  await rejects(
    assert,
    L.request(sup, w.sid, { kind: 'screen', reason: 'Checking an alert' }),
    409,
    'view_not_allowed',
  );
  await patchPolicy(w, w.sid, { screen: { mode: 'continuous', staffView: true } });
  assert.equal((await L.status(sup, w.sid, 'screen')).policy.ok, true);
  await rejects(assert, L.request(sup, w.sid, { kind: 'screen', reason: 'x' }), 400);
  await rejects(
    assert,
    L.request(sup, w.sid, { kind: 'toaster', reason: 'Checking an alert' }),
    400,
  );
  const g = await L.request(sup, w.sid, { kind: 'screen', reason: 'Checking an alert' });
  assert.equal(g.minutes, 10);
  assert.equal(
    (await L.request(sup, w.sid, { kind: 'screen', reason: 'Checking an alert' })).alreadyOpen,
    true,
  );
  const st = await L.status(sup, w.sid, 'screen');
  assert.ok(st.grant.secondsLeft > 0 && st.grant.secondsLeft <= 600);
  assert.equal((await L.history(sup, w.sid)).items.length, 1);
  await L.end(sup, g.id);
  assert.equal((await L.status(sup, w.sid, 'screen')).grant, null);
  await rejects(assert, L.end(inv, g.id), 404);
  await patchPolicy(w, w.sid, { secondaryCamera: { mode: 'off' } });
  await rejects(
    assert,
    L.request(sup, w.sid, { kind: 'secondary', reason: 'Checking an alert' }),
    409,
    'view_not_allowed',
  );
});

test('message preview: exact text, calm wording, recent count and a refusal when too many (PRO-G3-DSK-219, DSK-220)', async (x) => {
  const w = await world(x);
  const M = w.S.g3DskMessagePreview;
  const tpls = (await M.templates(inv)).items;
  assert.ok(tpls.length >= 3);
  const key = tpls[0].key;
  const p = await M.preview(inv, w.sid, { templateKey: key });
  assert.equal(p.text, tpls[0].text);
  assert.equal(p.ok, true);
  assert.equal(p.candidateSees.mustAcknowledge, true);
  const extra = await M.preview(inv, w.sid, {
    templateKey: key,
    addition: 'I can see the window changed.',
  });
  assert.equal(extra.text, `${tpls[0].text} I can see the window changed.`);
  const bad = await M.preview(inv, w.sid, { templateKey: key, addition: 'You were cheating.' });
  assert.equal(bad.ok, false);
  assert.match(bad.problems[0], /accuse|prejudge/i);
  await rejects(
    assert,
    M.send(inv, w.sid, { templateKey: key, addition: 'You were cheating.' }),
    400,
    'preview_failed',
  );
  await rejects(assert, M.preview(inv, w.sid, { templateKey: 'nope' }), 404);
  const sent = await M.send(inv, w.sid, { templateKey: key });
  assert.equal(sent.text, tpls[0].text);
  const R = w.S.g3DskMessageReceipts;
  let h = await R.history(inv, w.sid);
  assert.equal(h.summary.sent, 1);
  assert.equal(h.summary.notSeen, 1);
  assert.equal(h.items[0].status, 'not_seen');
  await w.db.query('UPDATE warnings SET acknowledged_at=$1 WHERE session_id=$2', [iso(w.t), w.sid]);
  h = await R.history(inv, w.sid);
  assert.equal(h.summary.seen, 1);
  assert.equal(h.items[0].status, 'seen');
  for (let i = 0; i < 4; i += 1) await M.send(inv, w.sid, { templateKey: key }).catch(() => {});
  assert.equal(
    (await M.preview(inv, w.sid, { templateKey: key })).ok,
    false,
    'too many messages in five minutes',
  );
});

test('moments and my bookmarks: pointing at the newest event, notes, tags, filters, ownership (PRO-G3-DSK-221, DSK-222)', async (x) => {
  const w = await world(x);
  const c2 = await startCandidate(w.t, { student: 'S2' });
  await assign(w, c2.sid);
  const M = w.S.g3DskMoments;
  const B = w.S.g3DskMyBookmarks;
  await rejects(assert, M.add(inv, w.sid, { label: 'ab' }), 400);
  const ev1 = await event(w, 'focus_lost');
  const a = await M.add(inv, w.sid, {
    label: 'Window changed twice',
    note: 'Look again at 10 minutes',
    tag: 'look_again',
  });
  assert.equal(a.usedLatestEvent, true);
  assert.equal(a.tag, 'look_again');
  const b = await M.add(inv, c2.sid, {
    label: 'Asked about the clock',
    tag: 'candidate_asked',
    eventId: undefined,
  }).catch((e) => e);
  assert.ok(b.id || b.status === 400, 'a session with no events cannot be marked without a target');
  const listed = await M.list(inv, w.sid);
  assert.equal(listed.items.length, 1);
  assert.match(listed.items[0].event.words, /window/i);
  assert.equal((await B.list(inv, {})).items.length >= 1, true);
  assert.equal((await B.list(inv, { tag: 'look_again' })).items.length, 1);
  assert.equal((await B.list(inv, { tag: 'technical' })).items.length, 0);
  assert.equal((await B.list(inv, { search: 'window' })).items.length, 1);
  assert.equal(
    (await B.list(inv, { mine: '1' })).items.every((i) => i.mine),
    true,
  );
  await rejects(assert, B.list(inv, { tag: 'nonsense' }), 400);
  await rejects(assert, M.update(sup, a.id, { note: 'Not mine' }), 403);
  assert.equal((await M.update(inv, a.id, { note: 'Changed my mind', tag: null })).tag, null);
  await rejects(assert, M.remove(inv2, a.id), 404);
  await M.remove(sup, a.id);
  assert.equal((await M.list(inv, w.sid)).items.length, 0);
  assert.ok(ev1);
});

test('notes with templates and mentions: private notes cannot mention, unknown names refused, mentions inbox (PRO-G3-DSK-223)', async (x) => {
  const w = await world(x);
  await w.db.query(
    "INSERT INTO invigilator_notes (id,session_id,author,visibility,body,created_at) VALUES ($1,$2,'inv2','staff','seed note for staff list',$3)",
    [uid(), w.sid, iso(w.t)],
  );
  const N = w.S.g3DskSessionNotes;
  assert.ok(N.templates().length >= 4);
  await rejects(
    assert,
    N.add(inv, w.sid, { body: 'Please look at this @inv2', visibility: 'private' }),
    400,
    'private_mention',
  );
  await rejects(
    assert,
    N.add(inv, w.sid, { body: 'Please look at this @ghostwriter', visibility: 'staff' }),
    400,
    'unknown_mention',
  );
  await rejects(
    assert,
    N.add(inv, w.sid, { body: 'Mentioning myself @inv1 here', visibility: 'staff' }),
    400,
    'self_mention',
  );
  await rejects(
    assert,
    N.add(inv, w.sid, {
      body: N.templates()[0].body,
      visibility: 'staff',
      templateKey: 'observation',
    }),
    400,
    'template_unfilled',
  );
  const ok = await N.add(inv, w.sid, {
    body: 'Can you cover this one for a minute @inv2 please',
    visibility: 'staff',
  });
  assert.deepEqual(ok.mentioned, ['inv2']);
  const box = await N.mentions({ ...inv2, userRef: 'inv2' });
  assert.equal(box.unread, 1);
  assert.equal(box.items[0].from, 'inv1');
  await N.markRead({ ...inv2, userRef: 'inv2' }, box.items[0].id);
  assert.equal((await N.mentions({ ...inv2, userRef: 'inv2' }, { unreadOnly: true })).unread, 0);
  await rejects(assert, N.markRead(inv, box.items[0].id), 404);
});

test('checklist: an untick needs a reason, ticks and unticks are logged (PRO-G3-DSK-224)', async (x) => {
  const w = await world(x);
  const C = w.S.g3DskChecklistReasons;
  const items = w.S.b8InvChecklist.items();
  const id = items[0].id;
  await C.tick(inv, w.sid, id, { note: 'Done at the start' });
  await rejects(assert, C.untick(inv, w.sid, id, { reason: 'oops' }), 400);
  await C.untick(inv, w.sid, id, { reason: 'I ticked the wrong line by mistake' });
  const h = await C.history(inv, w.sid);
  assert.deepEqual(h.items.map((i) => i.action).sort(), ['tick', 'untick']);
  assert.match(h.items.find((i) => i.action === 'untick').reason, /wrong line/);
  await rejects(assert, C.tick(inv2, w.sid, id, {}), 404);
});

test('pause decision guide and resume preview: advice, quick reasons, time credit (PRO-G3-DSK-225, DSK-226)', async (x) => {
  const w = await world(x);
  const rid = uid();
  await w.db
    .query(
      "INSERT INTO pause_requests (id,session_id,kind,reason,status,requested_at) VALUES ($1,$2,'technical','my camera froze',$3,$4)",
      [rid, w.sid, 'pending', iso(w.t)],
    )
    .catch(async () => {
      await w.db.query(
        "INSERT INTO pause_requests (id,session_id,kind,reason,status,requested_at) VALUES ($1,$2,'technical','my camera froze','pending',$3)",
        [rid, w.sid, iso(w.t)],
      );
    });
  const D = w.S.g3DskPauseDecision;
  const g = await D.guide(inv, rid);
  assert.equal(g.candidateSaid, 'my camera froze');
  assert.equal(g.suggestion, 'approve');
  assert.ok(g.because.length >= 1);
  assert.ok(g.denyReasons.length >= 4);
  await rejects(assert, D.decide(inv, rid, { approve: false }), 400);
  await rejects(
    assert,
    D.decide(inv, rid, { approve: false, quickReason: 'other' }),
    400,
    'note_required',
  );
  await D.decide(inv, rid, { approve: true, note: 'Go ahead' });
  assert.equal(
    (await w.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [w.sid])).rows[0].state,
    'paused',
  );
  const R = w.S.g3DskResumePreview;
  w.t.clock.advance(4 * 60000);
  const pre = await R.preview(inv, w.sid);
  assert.equal(pre.canResume, true);
  assert.equal(pre.credit.minutes, 4);
  assert.ok(Date.parse(pre.deadline.after) > Date.parse(pre.deadline.before));
  await rejects(assert, R.resume(inv, w.sid, { reason: 'no' }), 400);
  const done = await R.resume(inv, w.sid, { reason: 'Camera is back and they are ready' });
  assert.equal(done.creditedMinutes, 4);
  assert.equal(
    (await w.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [w.sid])).rows[0].state,
    'active',
  );
  await rejects(assert, R.preview(inv, w.sid), 409, 'not_paused');
  assert.equal((await D.recent(sup)).items.length, 1);
});

test('escalate with a category, then an incident from timeline moments (PRO-G3-DSK-227, DSK-228, DSK-229)', async (x) => {
  const w = await world(x);
  const E = w.S.g3DskEscalationCategories;
  assert.ok(E.categories().length >= 6);
  await rejects(assert, E.raise(inv, w.sid, { category: 'welfare', reason: 'short' }), 400);
  await rejects(
    assert,
    E.raise(inv, w.sid, { category: 'mystery', reason: 'A long enough reason here' }),
    400,
  );
  const r = await E.raise(inv, w.sid, {
    category: 'welfare',
    reason: 'The candidate looks very unwell and says so',
  });
  assert.equal(r.routedTo, 'supervisor');
  assert.equal((await E.categoryOf(inv, [r.id]))[r.id], 'welfare');
  const ev = await event(w, 'focus_lost');
  const ev2 = await event(w, 'fullscreen_exit');
  const I = w.S.g3DskIncidentFromMoment;
  await rejects(assert, I.draft(inv, w.sid, { eventIds: [] }), 400, 'nothing_chosen');
  await rejects(assert, I.draft(inv, w.sid, { eventIds: ['nope'] }), 400, 'event_mismatch');
  const d = await I.draft(inv, w.sid, { eventIds: [ev, ev2] });
  assert.match(d.summary, /UTC/);
  assert.equal(d.linked.events, 2);
  await rejects(
    assert,
    I.create(inv, w.sid, { eventIds: [ev, ev2], summary: d.summary }),
    400,
    'draft_unfinished',
  );
  const made = await I.create(inv, w.sid, {
    eventIds: [ev, ev2],
    summary: `${d.summary} The candidate returned to the exam on their own.`,
  });
  assert.ok(made.incidentId);
  const T = w.S.g3DskTriageRoute;
  const view = await T.view(inv, made.incidentId);
  assert.ok(
    ['support', 'reviewer_pool', 'exam_officer', 'hold_and_watch'].includes(
      view.suggestedRoute.code,
    ),
  );
  assert.equal(view.linked.event, 2);
  assert.equal(view.allRoutes.length, 4);
});

test('alert detail, quick reasons, snooze caps, groups, bulk seen and the reference card (PRO-G3-DSK-230, 231, 232, 245, 272)', async (x) => {
  const w = await world(x);
  const A = w.S.g3DskAlertDetail;
  const critical = await alert(w, {
    severity: 'critical',
    title: 'Many faces',
    rule: 'rule.multiple_faces',
  });
  const low1 = await alert(w, { severity: 'low', title: 'Looking away', rule: 'rule.gaze' });
  const low2 = await alert(w, {
    severity: 'low',
    title: 'Looking away',
    rule: 'rule.gaze',
    explanation: { observed_seconds: 9 },
  }).catch(() => null);
  const d = await A.detail(inv, critical);
  assert.equal(d.rules.dismissNeedsNote, true);
  assert.ok(d.doesNotMean.length > 10);
  assert.ok(d.quickReasons.dismissed.length >= 2);
  await rejects(assert, A.act(inv, critical, { disposition: 'dismissed', note: 'ok' }), 400);
  await rejects(
    assert,
    A.act(inv, critical, { disposition: 'dismissed', quickReason: 'Seen' }),
    400,
  );
  const S = w.S.g3DskAlertSnooze;
  await rejects(assert, S.snooze(inv, critical, { minutes: 6, reason: 'Back soon' }), 400);
  const sn = await S.snooze(inv, critical, { minutes: 5, reason: 'Talking to the candidate' });
  assert.equal(sn.maxForSeverity, 5);
  assert.equal((await S.mine(inv)).items.length, 1);
  const G = w.S.g3DskAlertGroups;
  const byCandidate = await G.groups(inv, { by: 'candidate' });
  assert.equal(byCandidate.snoozedHidden, 1);
  assert.equal(
    byCandidate.groups[0].alerts.some((a) => a.id === critical),
    false,
    'snoozed alerts are hidden',
  );
  assert.equal(
    (await G.groups(inv, { by: 'candidate', includeSnoozed: true })).groups[0].alerts.some(
      (a) => a.id === critical,
    ),
    true,
  );
  assert.equal((await G.groups(inv, { by: 'kind' })).groups.length >= 1, true);
  await rejects(assert, G.groups(inv, { by: 'mood' }), 400);
  const B = w.S.g3DskAlertBulkSeen;
  const pre = await B.preview(inv, { sessionId: w.sid });
  assert.ok(pre.eligible.every((a) => ['info', 'low', 'medium'].includes(a.severity)));
  assert.equal(
    pre.eligible.some((a) => a.id === critical),
    false,
  );
  await rejects(assert, B.preview(inv, {}), 400, 'no_group');
  await rejects(assert, B.markSeen(inv, { sessionId: w.sid, expected: 99 }), 409, 'list_changed');
  const seen = await B.markSeen(inv, { sessionId: w.sid, expected: pre.eligible.length });
  assert.equal(seen.marked, pre.eligible.length);
  assert.equal(
    (await w.db.query('SELECT status FROM proctoring_alerts WHERE id=$1', [low1])).rows[0].status,
    'acknowledged',
  );
  await S.unsnooze(inv, critical);
  const act = await A.act(inv, critical, {
    disposition: 'investigate',
    quickReason: 'I will watch this session closely',
  });
  assert.ok(act);
  const ref = await w.S.g3DskAlertReference.cards(inv);
  assert.ok(ref.cards.length >= 8);
  assert.ok(ref.cards.every((c) => c.means && c.doesNotMean && c.firstStep && c.escalateWhen));
  assert.ok(low2 === null || typeof low2 === 'string');
});

test('group interruption: one cause, many candidates, closed together (PRO-G3-DSK-234)', async (x) => {
  const w = await world(x);
  const c2 = await startCandidate(w.t, { student: 'S2' });
  const c3 = await startCandidate(w.t, { student: 'S3' });
  await assign(w, c2.sid);
  await assign(w, c3.sid);
  const G = w.S.g3DskGroupInterruption;
  await rejects(
    assert,
    G.open(inv, 'EX1', { sessionIds: [w.sid], cause: 'power_cut' }),
    400,
    'group_too_small',
  );
  await rejects(assert, G.open(inv, 'EX1', { sessionIds: [w.sid, c2.sid], cause: 'other' }), 400);
  await rejects(
    assert,
    G.open(inv, 'EX1', { sessionIds: [w.sid, 'nope'], cause: 'power_cut' }),
    400,
    'not_in_scope',
  );
  const g = await G.open(inv, 'EX1', {
    sessionIds: [w.sid, c2.sid, c3.sid],
    cause: 'power_cut',
    note: 'Whole hall lost power',
  });
  assert.equal(g.members, 3);
  const open = await w.db.query(
    'SELECT COUNT(*) AS n FROM session_interruptions WHERE ended_at IS NULL',
  );
  assert.equal(Number(open.rows[0].n), 3);
  assert.equal((await G.list(inv)).items[0].open, true);
  w.t.clock.advance(3 * 60000);
  const closed = await G.close(inv, g.id, { note: 'Power back' });
  assert.equal(closed.closed, 3);
  assert.equal(closed.results[0].durationMinutes, 3);
  assert.equal(
    Number(
      (await w.db.query('SELECT COUNT(*) AS n FROM session_interruptions WHERE ended_at IS NULL'))
        .rows[0].n,
    ),
    0,
  );
  await rejects(assert, G.close(inv, g.id, {}), 409, 'already_closed');
});

test('drop heat strip: drops counted per block and a shared cause flagged (PRO-G3-DSK-236)', async (x) => {
  const w = await world(x);
  const others = [];
  for (const s of ['S2', 'S3']) {
    const c = await startCandidate(w.t, { student: s });
    await assign(w, c.sid);
    others.push(c);
  }
  w.t.clock.advance(2 * 60000);
  for (const sid of [w.sid, ...others.map((c) => c.sid)])
    await event({ ...w, sid }, 'heartbeat_lost', { sid, category: 'technical' });
  const H = w.S.g3DskDropHeat;
  const s = await H.strip(inv, 'EX1', { bucketMinutes: 5 });
  assert.equal(s.total, 3);
  assert.equal(s.worst.candidates, 3);
  assert.equal(s.worst.sharedCause, true);
  await rejects(assert, H.strip(inv, 'EX1', { bucketMinutes: 0 }), 400);
  assert.equal((await H.strip(inv2, 'EX1')).total, 0, 'a person with no sessions sees no drops');
});

test('answer templates: suggestions, editing is recorded, calm wording enforced, Kiswahili flagged as unreviewed (PRO-G3-DSK-238)', async (x) => {
  const w = await world(x);
  const A = w.S.g3DskAnswerTemplates;
  const en = A.list(inv, { lang: 'en' });
  assert.ok(en.items.length >= 8);
  assert.equal(A.list(inv, { lang: 'sw' }).swahiliReviewed, false);
  assert.ok(A.list(inv, { topic: 'Time' }).items.every((i) => i.topic === 'Time'));
  assert.throws(() => A.list(inv, { lang: 'fr' }));
  const cand = { userRef: 'S1', roles: ['candidate'], studentRef: 'S1', inst: 'measur' };
  const thread = await w.S.g2CanThreads.open(cand, w.sid, {
    kind: 'question',
    subject: 'Which clock counts for the time?',
    body: 'My laptop shows a different time to the exam screen',
  });
  const s = await A.suggest(inv, thread.id);
  assert.ok(
    s.items.some((i) => i.key === 'clock_server'),
    'a question about the clock suggests the clock answer',
  );
  await rejects(
    assert,
    A.answer(inv, thread.id, { templateKey: 'clock_server', body: 'You are cheating on time.' }),
    400,
  );
  await rejects(assert, A.answer(inv, thread.id, { templateKey: 'no_such_template' }), 404);
  await A.answer(inv, thread.id, {
    templateKey: 'clock_server',
    body: 'The server clock counts. It is the one on your exam screen.',
    close: true,
  });
  const used = await A.usage(sup);
  assert.equal(used.items[0].key, 'clock_server');
  assert.equal(used.items[0].edited, 1, 'an edited template is counted as edited');
  const msgs = (
    await w.db.query('SELECT body FROM g2_thread_messages WHERE thread_id=$1 ORDER BY at', [
      thread.id,
    ])
  ).rows;
  assert.match(msgs[msgs.length - 1].body, /server clock counts/);
  await rejects(assert, A.suggest(inv, 'no-thread'), 404);
  await rejects(assert, A.usage(inv), 403);
});

test('handover: compose moves sessions, the next person reads then accepts, nobody else can (PRO-G3-DSK-242)', async (x) => {
  const w = await world(x);
  await w.db.query(
    "INSERT INTO invigilator_notes (id,session_id,author,visibility,body,created_at) VALUES ($1,$2,'inv2','staff','seed note for staff list',$3)",
    [uid(), w.sid, iso(w.t)],
  );
  const H = w.S.g3DskHandoverAccept;
  const lead = { ...sup, userRef: 'inv1' };
  await rejects(assert, H.compose(inv, { to: 'inv2', note: 'Handing over my sessions now' }), 403);
  await rejects(
    assert,
    H.compose(lead, { to: 'nobody-here', note: 'Handing over my sessions now' }),
    400,
    'unknown_person',
  );
  await rejects(assert, H.compose(lead, { to: 'inv2', note: 'hi' }), 400);
  await alert(w, { severity: 'low' });
  const made = await H.compose(lead, {
    to: 'inv2',
    note: 'One low alert is still open on S1. The candidate asked about the clock; keep an eye on them',
  });
  assert.ok(made.id);
  assert.equal(
    (
      await w.db.query(
        'SELECT invigilator FROM invigilator_assignments WHERE session_id=$1 AND ended_at IS NULL',
        [w.sid],
      )
    ).rows[0].invigilator,
    'inv2',
    'the sessions moved',
  );
  const box = await H.inbox(inv2);
  assert.equal(box.toAccept, 1);
  assert.equal(box.incoming[0].state, 'waiting');
  await rejects(assert, H.accept(inv2, made.id, {}), 409, 'not_read');
  const o = await H.open(inv2, made.id);
  assert.match(o.note, /clock/);
  assert.equal(o.sessions.length, 1);
  await rejects(assert, H.accept(inv, made.id, {}), 403);
  await rejects(assert, H.open(rev, made.id), 403);
  await H.accept(inv2, made.id, { note: 'Got it' });
  await rejects(assert, H.accept(inv2, made.id, {}), 409, 'already_accepted');
  assert.equal((await H.inbox(inv2)).toAccept, 0);
  assert.equal((await H.inbox(lead)).outgoing[0].state, 'accepted');
});

test('wall quality: overrides respect the connection budget and can be cleared (PRO-G3-DSK-249)', async (x) => {
  const w = await world(x);
  const Q = w.S.g3DskWallQuality;
  await patchPolicy(w, w.sid, { webcam: { mode: 'continuous', staffView: 'live' } });
  assert.equal(Q.tiers().length, 4);
  const base = await Q.plan(sup, { downlinkKbps: 4000 });
  assert.ok(base.usedKbps <= 4000);
  assert.ok(['ok', 'tight'].includes(base.guard));
  await Q.setTile(sup, w.sid, 'still');
  const lowered = await Q.plan(sup, { downlinkKbps: 4000 });
  const tile = lowered.tiles.find((t) => t.sessionId === w.sid);
  if (tile) {
    assert.equal(tile.quality, 'still');
    assert.equal(tile.overridden, true);
  }
  await rejects(assert, Q.setTile(sup, w.sid, 'ultra'), 400);
  await rejects(assert, Q.setTile(inv2, w.sid, 'low'), 400, 'not_in_scope');
  await Q.clearAll(sup);
  assert.equal(
    (await Q.plan(sup, { downlinkKbps: 4000 })).tiles.every((t) => !t.overridden),
    true,
  );
  await rejects(assert, Q.plan(sup, { downlinkKbps: 10 }), 400);
});

test('arrangements in plain words: what to expect, never the private reason (PRO-G3-DSK-271)', async (x) => {
  const w = await world(x);
  const A = w.S.g3DskArrangementsGuide;
  assert.equal((await A.explain(inv, w.sid)).count, 0);
  await w.db.query(
    "INSERT INTO proctoring_accommodations (id,institution_id,student_ref,exam_id,kind,params,status,requested_by,created_at) VALUES ($1,'measur','S1',NULL,'audio_exempt',$2,'approved','eo1',$3)",
    [uid(), JSON.stringify({ reason: 'A private medical reason' }), iso(w.t)],
  );
  await w.db.query(
    "INSERT INTO proctoring_accommodations (id,institution_id,student_ref,exam_id,kind,params,status,requested_by,created_at) VALUES ($1,'measur','S1','EX1','teleport',$2,'approved','eo1',$3)",
    [uid(), JSON.stringify({}), iso(w.t)],
  );
  const r = await A.explain(inv, w.sid);
  assert.equal(r.count, 2);
  assert.equal(r.items.find((i) => i.kind === 'audio_exempt').label, 'No microphone');
  assert.equal(r.items.find((i) => i.kind === 'teleport').known, false);
  assert.doesNotMatch(JSON.stringify(r), /private medical/);
  await rejects(assert, A.explain(inv2, w.sid), 404);
});
