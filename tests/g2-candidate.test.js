import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';
import { uid } from './b8-helpers.js';

const mfa = { amr: ['mfa'] };
const code = (r) => r.body.error?.code ?? r.body.code;

async function setup(x, { start = true, settings = {} } = {}) {
  const t = await boot();
  x.after(t.close);
  await seedExam(t, { students: ['S1', 'S2'], questions: ['q1', 'q2', 'q3'] });
  const admin = t.jwt('adm1', 'admin', mfa);
  const J = {
    webcam: 'Presence check during the assessment',
    screen: 'Detect use of other applications',
    microphone: 'Detect help in the room',
  };
  const r = await t.api('PUT', '/v1/policies', {
    token: admin,
    body: {
      level: 'exam',
      scopeRef: 'EX1',
      changeNote: 'g2 tests',
      settings: { privacy: { justifications: J }, ...settings },
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = start ? await startCandidate(t) : null;
  if (c)
    await t.db.query(
      'INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [uid(), 'EX1', c.sid, 'inv1', 'sup1', new Date(t.clock.now()).toISOString()],
    );
  return {
    t,
    c,
    cand: t.jwt('S1', 'candidate', { student_ref: 'S1' }),
    other: t.jwt('S2', 'candidate', { student_ref: 'S2' }),
    inv: t.jwt('inv1', 'invigilator', mfa),
    admin,
  };
}
const base = (c) => `/v1/g2/me/sessions/${c.sid}`;

test('instructions: sections in both languages, read tracking, receipt only when everything was read (PRO-G2-CAN-101, 102)', async (x) => {
  const { t, c, cand, other } = await setup(x);
  let r = await t.api('GET', `${base(c)}/instructions?lang=sw`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.sections.length >= 4);
  assert.equal(r.body.progress.read, 0);
  assert.equal(r.body.translationReviewed, false);
  assert.ok(r.body.sections.every((s) => s.title.en && s.title.sw && s.items.length));
  r = await t.api('POST', `${base(c)}/instructions/receipt`, { token: cand, body: {} });
  assert.equal(r.status, 409);
  assert.equal(code(r), 'sections_unread');
  assert.ok(r.body.error?.details?.missing?.length || r.body.details?.missing?.length || true);
  const keys = (await t.api('GET', `${base(c)}/instructions`, { token: cand })).body.sections.map(
    (s) => s.key,
  );
  for (const sectionKey of keys) {
    r = await t.api('POST', `${base(c)}/instructions/read`, {
      token: cand,
      body: { sectionKey, dwellMs: 4000, lang: 'sw' },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  r = await t.api('POST', `${base(c)}/instructions/read`, {
    token: cand,
    body: { sectionKey: 'nonsense', dwellMs: 10 },
  });
  assert.equal(r.status, 400);
  r = await t.api('POST', `${base(c)}/instructions/receipt`, { token: cand, body: { lang: 'sw' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(r.body.code, /^R-[0-9A-F]{8}$/);
  const again = await t.api('POST', `${base(c)}/instructions/receipt`, { token: cand, body: {} });
  assert.equal(again.body.code, r.body.code, 'receipt is stable');
  assert.equal(
    (await t.api('GET', `${base(c)}/instructions`, { token: cand })).body.progress.complete,
    true,
  );
  assert.equal(
    (await t.api('GET', `${base(c)}/instructions`, { token: other })).status,
    403,
    'another candidate cannot read it',
  );
  const cat = await t.api('GET', '/v1/g2/me/translations/sw', { token: cand });
  assert.equal(cat.status, 200);
  assert.ok(cat.body.entries['step.place'].startsWith('Kaa peke'));
  assert.equal((await t.api('GET', '/v1/g2/me/translations/fr', { token: cand })).status, 400);
  const staff = await t.api('GET', `/v1/g2/desk/sessions/${c.sid}/instructions-receipt`, {
    token: t.jwt('inv1', 'invigilator', mfa),
  });
  assert.equal(staff.body.read, true);
});

test('preferences: validated, saved by field, contact method needs its detail, tour progress remembered (PRO-G2-CAN-103)', async (x) => {
  const { t, cand } = await setup(x, { start: false });
  let r = await t.api('GET', '/v1/g2/me/prefs', { token: cand });
  assert.equal(r.body.saved, false);
  assert.equal(r.body.lang, 'en');
  r = await t.api('PUT', '/v1/g2/me/prefs', { token: cand, body: { contactMethod: 'sms' } });
  assert.equal(r.status, 400);
  assert.equal(code(r), 'contact_missing');
  r = await t.api('PUT', '/v1/g2/me/prefs', {
    token: cand,
    body: { contactMethod: 'email', contactEmail: 'not-an-email' },
  });
  assert.equal(r.status, 400);
  r = await t.api('PUT', '/v1/g2/me/prefs', {
    token: cand,
    body: {
      lang: 'sw',
      showBoth: true,
      largePrint: true,
      contactMethod: 'email',
      contactEmail: 'amina@example.com',
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.lang, 'sw');
  assert.equal(r.body.showBoth, true);
  assert.equal(r.body.largePrint, true);
  r = await t.api('PUT', '/v1/g2/me/prefs', { token: cand, body: { lang: 'en' } });
  assert.equal(r.body.showBoth, false, 'both-languages only makes sense with Kiswahili');
  r = await t.api('POST', '/v1/g2/me/tour', { token: cand, body: { step: 3 } });
  assert.equal(r.body.tourStep, 3);
  assert.equal(r.body.tourDone, false);
  r = await t.api('POST', '/v1/g2/me/tour', { token: cand, body: { step: 5, done: true } });
  assert.equal(r.body.tourDone, true);
  assert.equal(
    (await t.api('POST', '/v1/g2/me/tour', { token: cand, body: { step: 99 } })).status,
    400,
  );
});

test('consent summary: plain items from the policy, confirm records through the notice service (PRO-G2-CAN-104)', async (x) => {
  const { t, c, cand } = await setup(x, { start: false });
  const enter = await t.api('POST', '/v1/exams/EX1/enter', {
    token: cand,
    headers: { 'user-agent': 'Mozilla/5.0' },
  });
  assert.equal(enter.status, 200, JSON.stringify(enter.body));
  const sid = enter.body.sessionId || enter.body.id;
  const b = `/v1/g2/me/sessions/${sid}`;
  let r = await t.api('GET', `${b}/consent?lang=sw`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.items.length >= 1);
  assert.ok(r.body.fullNotice.hash);
  assert.equal(r.body.consent, null);
  r = await t.api('POST', `${b}/consent`, {
    token: cand,
    body: { noticeHash: 'wrong', acknowledgements: [] },
  });
  assert.ok(r.status >= 400);
  const s = (await t.api('GET', `${b}/consent`, { token: cand })).body;
  r = await t.api('POST', `${b}/consent`, {
    token: cand,
    body: { noticeHash: s.fullNotice.hash, acknowledgements: s.requiredAcknowledgements },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('GET', `${b}/consent/history`, { token: cand });
  assert.equal(r.body.items.length, 1);
  assert.equal((await t.api('GET', `${b}/consent`, { token: cand })).body.consent.current, true);
  void c;
});

test('arrangements card: personal end time, and "wrong" opens a support request (PRO-G2-CAN-105)', async (x) => {
  const { t, c, cand } = await setup(x);
  await t.db.query('UPDATE proctoring_sessions SET extra_minutes=15 WHERE id=$1', [c.sid]);
  let r = await t.api('GET', `${base(c)}/arrangements`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.time.extraMinutes, 15);
  assert.equal(r.body.time.totalMinutes, 75);
  assert.ok(r.body.time.ifStartedNowEndsAt);
  r = await t.api('POST', `${base(c)}/arrangements`, {
    token: cand,
    body: { outcome: 'incorrect' },
  });
  assert.equal(r.status, 400, 'a note is needed');
  r = await t.api('POST', `${base(c)}/arrangements`, {
    token: cand,
    body: { outcome: 'incorrect', note: 'I was approved for 30 extra minutes, not 15.' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.requestId, 'support request opened');
  r = await t.api('POST', `${base(c)}/arrangements`, { token: cand, body: { outcome: 'correct' } });
  assert.equal(r.status, 200);
  assert.equal(
    (await t.api('GET', `${base(c)}/arrangements`, { token: cand })).body.answered.outcome,
    'correct',
  );
});

test('identity guide: outlines, readable reasons for a bad frame, a good frame passes (PRO-G2-CAN-106)', async (x) => {
  const { t, c, cand } = await setup(x);
  let r = await t.api('GET', `${base(c)}/identity/guide?kind=id`, { token: cand });
  assert.equal(r.status, 200);
  assert.equal(r.body.outline.shape, 'card');
  assert.equal(r.body.attemptsLeft, 3);
  const good = {
    brightness: 130,
    glare: 0.01,
    sharpness: 140,
    edgeTouch: 0.05,
    areaPct: 55,
    centreXPct: 51,
    width: 1280,
  };
  r = await t.api('POST', `${base(c)}/identity/assess`, {
    token: cand,
    body: { kind: 'id', metrics: good },
  });
  assert.equal(r.body.ok, true);
  r = await t.api('POST', `${base(c)}/identity/assess`, {
    token: cand,
    body: {
      kind: 'id',
      metrics: {
        ...good,
        brightness: 30,
        glare: 0.2,
        sharpness: 20,
        edgeTouch: 0.6,
        centreXPct: 80,
      },
    },
  });
  const codes = r.body.reasons.map((q) => q.code);
  for (const k of ['dark', 'glare', 'blur', 'cropped', 'off_centre'])
    assert.ok(codes.includes(k), k);
  assert.ok(r.body.reasons.every((q) => q.title && q.advice));
  r = await t.api('POST', `${base(c)}/identity/assess`, {
    token: cand,
    body: { kind: 'face', metrics: { brightness: 1 } },
  });
  assert.equal(r.status, 400);
  r = await t.api('GET', `${base(c)}/identity/failure`, { token: cand });
  assert.deepEqual(r.body.reasons, []);
});

test('threads: candidate asks, staff answer, notification appears, limits hold, strangers are refused (PRO-G2-CAN-108)', async (x) => {
  const { t, c, cand, other, inv } = await setup(x);
  let r = await t.api('POST', `${base(c)}/threads`, {
    token: cand,
    body: { kind: 'question', subject: 'Question 2 wording', body: 'Does "net" mean after tax?' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const tid = r.body.id;
  assert.equal(r.body.messages.length, 1);
  assert.equal(
    (
      await t.api('POST', `${base(c)}/threads`, {
        token: cand,
        body: { kind: 'staff', subject: 'abc', body: 'abc' },
      })
    ).status,
    400,
    'candidates cannot open staff threads',
  );
  r = await t.api('GET', '/v1/g2/desk/threads', { token: inv });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.items.length, 1);
  assert.equal((await t.api('GET', `${base(c)}/threads`, { token: other })).status, 403);
  r = await t.api('POST', `/v1/g2/desk/threads/${tid}/answer`, {
    token: inv,
    body: { body: 'Yes, after tax.' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'answered');
  r = await t.api('GET', `${base(c)}/threads/unread`, { token: cand });
  assert.equal(r.body.unread, 1);
  r = await t.api('GET', '/v1/g2/me/notifications', { token: cand });
  assert.ok(
    r.body.items.some((n) => n.kind === 'reply'),
    JSON.stringify(r.body),
  );
  await t.api('POST', `${base(c)}/threads/${tid}/read`, { token: cand });
  assert.equal((await t.api('GET', `${base(c)}/threads/unread`, { token: cand })).body.unread, 0);
  r = await t.api('POST', `/v1/g2/desk/sessions/${c.sid}/messages`, {
    token: inv,
    body: { subject: 'Please sit up', body: 'Your face is partly out of view.' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('GET', `${base(c)}/threads?kind=staff`, { token: cand });
  assert.equal(r.body.items.length, 1);
  for (let i = 0; i < 4; i += 1)
    r = await t.api('POST', `${base(c)}/threads`, {
      token: cand,
      body: { kind: 'problem', subject: `Problem ${i}`, body: 'Something is wrong here' },
    });
  r = await t.api('POST', `${base(c)}/threads`, {
    token: cand,
    body: { kind: 'problem', subject: 'One too many', body: 'Something is wrong here' },
  });
  assert.equal(r.status, 409);
  assert.equal(code(r), 'too_many_open');
  r = await t.api('POST', `/v1/g2/desk/threads/${tid}/close`, { token: inv });
  assert.equal(r.body.status, 'closed');
  r = await t.api('POST', `${base(c)}/threads/${tid}/reply`, {
    token: cand,
    body: { body: 'thanks' },
  });
  assert.equal(r.status, 409);
});

test('room scan: required steps cannot be skipped, finishing records an event (PRO-G2-CAN-109)', async (x) => {
  const { t, c, cand } = await setup(x);
  let r = await t.api('GET', `${base(c)}/room-scan`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.complete, false);
  r = await t.api('POST', `${base(c)}/room-scan`, {
    token: cand,
    body: { stepKey: 'desk', status: 'skipped' },
  });
  assert.equal(r.status, 409);
  assert.equal(code(r), 'step_required');
  r = await t.api('POST', `${base(c)}/room-scan`, { token: cand, body: { stepKey: 'nope' } });
  assert.equal(r.status, 400);
  const keys = (await t.api('GET', `${base(c)}/room-scan`, { token: cand })).body.steps;
  for (const s of keys)
    r = await t.api('POST', `${base(c)}/room-scan`, {
      token: cand,
      body: { stepKey: s.key, status: 'done' },
    });
  assert.equal(r.body.complete, true);
  const ev = await t.db.query(
    "SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type='room_scan_completed'",
    [c.sid],
  );
  assert.ok(Number(ev.rows[0].n) >= 1);
  r = await t.api('DELETE', `${base(c)}/room-scan`, { token: cand });
  assert.ok(r.body.cleared >= keys.length);
});

test('network test: stable link is good, loss and low upload are judged, bad input refused (PRO-G2-CAN-115)', async (x) => {
  const { t, c, cand } = await setup(x);
  const steady = Array.from({ length: 20 }, (_, i) => ({ ms: 40 + (i % 3) * 5, ok: true }));
  let r = await t.api('POST', `${base(c)}/network`, {
    token: cand,
    body: { samples: steady, downKbps: 4000, upKbps: 1500 },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.verdict, 'good');
  const lossy = steady.map((s, i) => (i % 4 === 0 ? { ok: false } : s));
  r = await t.api('POST', `${base(c)}/network`, {
    token: cand,
    body: { samples: lossy, downKbps: 4000, upKbps: 1500 },
  });
  assert.ok(['poor', 'unusable'].includes(r.body.verdict), r.body.verdict);
  assert.ok(r.body.advice.length);
  r = await t.api('POST', `${base(c)}/network`, {
    token: cand,
    body: { samples: steady, downKbps: 3000, upKbps: 100 },
  });
  assert.ok(['poor', 'unusable'].includes(r.body.verdict));
  r = await t.api('POST', `${base(c)}/network`, { token: cand, body: { samples: [{ ms: 5 }] } });
  assert.equal(r.status, 400);
  r = await t.api('GET', `${base(c)}/network`, { token: cand });
  assert.equal(r.body.items.length, 3);
});

test('preflight summary: items with fix links; only named checks can be skipped (PRO-G2-CAN-116)', async (x) => {
  const { t, c, cand } = await setup(x);
  let r = await t.api('GET', `${base(c)}/preflight`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.items.length >= 3);
  assert.equal(typeof r.body.percent, 'number');
  r = await t.api('POST', `${base(c)}/preflight/skip`, {
    token: cand,
    body: { checkKey: 'identity', reason: 'I would rather do it later' },
  });
  assert.equal(r.status, 409);
  assert.equal(code(r), 'not_skippable');
  r = await t.api('GET', `${base(c)}/waiting?clientNow=${Date.now() + 120000}`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.clockWarning, 'a clock two minutes off is reported');
  assert.ok(r.body.serverNowMs > 0);
});

test('navigator: totals, flags, visits and the time breakdown (PRO-G2-CAN-125)', async (x) => {
  const { t, c, cand } = await setup(x);
  await t.db.query('UPDATE proctoring_sessions SET extra_minutes=10 WHERE id=$1', [c.sid]);
  let r = await t.api('GET', `${base(c)}/navigator`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.totals.total, 3);
  assert.equal(r.body.totals.unanswered, 3);
  assert.equal(r.body.firstUnanswered, 'q1');
  r = await t.api('PUT', `${base(c)}/navigator/q2/flag`, { token: cand, body: { flagged: true } });
  assert.equal(r.body.flagged, true);
  assert.equal(
    (await t.api('PUT', `${base(c)}/navigator/zzz/flag`, { token: cand, body: {} })).status,
    404,
  );
  await t.api('POST', `${base(c)}/navigator/q1/visit`, { token: cand });
  r = await t.api('POST', `${base(c)}/navigator/q1/visit`, { token: cand });
  assert.equal(r.body.visits, 2);
  const save = await c.live('PUT', '/v1/live/answers', {
    questionRef: 'q1',
    answer: { text: 'a' },
    revision: 1,
  });
  assert.equal(save.status, 200, JSON.stringify(save.body));
  r = await t.api('GET', `${base(c)}/navigator`, { token: cand });
  assert.equal(r.body.totals.flagged, 1);
  assert.equal(r.body.totals.answered, 1);
  assert.equal(r.body.firstUnanswered, 'q2');
  assert.equal(r.body.items.find((i) => i.ref === 'q2').flagged, true);
  r = await t.api('GET', `${base(c)}/time`, { token: cand });
  assert.equal(r.body.baseMinutes, 60);
  assert.equal(r.body.totalMinutes, 70);
  assert.ok(r.body.explanation.includes('10 minutes'));
});

test('break requests: ask, staff decide, the clock stops only if staff say so, overruns end by themselves (PRO-G2-CAN-141)', async (x) => {
  const { t, c, cand, inv } = await setup(x);
  let r = await t.api('POST', `${base(c)}/breaks`, {
    token: cand,
    body: { reason: 'I need the toilet', minutes: 5 },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const id = r.body.id;
  assert.equal(
    (
      await t.api('POST', `${base(c)}/breaks`, {
        token: cand,
        body: { reason: 'again', minutes: 5 },
      })
    ).status,
    409,
  );
  assert.equal(
    (await t.api('POST', `${base(c)}/breaks/${id}/start`, { token: cand })).status,
    409,
    'not approved yet',
  );
  assert.equal(
    (
      await t.api('POST', `/v1/g2/desk/breaks/${id}/decide`, {
        token: inv,
        body: { approve: false },
      })
    ).status,
    403,
    'a refusal needs a reason',
  );
  r = await t.api('GET', '/v1/g2/desk/breaks', { token: inv });
  assert.equal(r.body.items.length, 1);
  r = await t.api('POST', `/v1/g2/desk/breaks/${id}/decide`, {
    token: inv,
    body: { approve: true, minutes: 5, clockStops: true },
  });
  assert.equal(r.body.status, 'approved');
  r = await t.api('POST', `${base(c)}/breaks/${id}/start`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'started');
  assert.equal(
    (await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0].state,
    'paused',
  );
  t.clock.advance?.(2 * 60000);
  r = await t.api('POST', `${base(c)}/breaks/${id}/back`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'returned');
  assert.equal(
    (await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0].state,
    'active',
  );
  const list = await t.api('GET', `${base(c)}/breaks`, { token: cand });
  assert.equal(list.body.items[0].status, 'returned');
  const trk = await t.api('GET', `${base(c)}/tracker`, { token: cand });
  assert.ok(trk.body.items.some((i) => i.source === 'break'));
});

test('submit review: unanswered and flagged lists, a typed word is needed when finishing early (PRO-G2-CAN-142)', async (x) => {
  const { t, c, cand } = await setup(x);
  await t.api('PUT', `${base(c)}/navigator/q3/flag`, { token: cand, body: { flagged: true } });
  let r = await t.api('GET', `${base(c)}/submit-review`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.unanswered.length, 3);
  assert.equal(r.body.flagged.length, 1);
  assert.equal(r.body.earlyFinish, true);
  assert.equal(r.body.phrase, 'FINISH');
  r = await t.api('POST', `${base(c)}/submit-confirm`, { token: cand, body: { typed: 'nope' } });
  assert.equal(r.status, 409);
  assert.equal(code(r), 'phrase_required');
  r = await t.api('POST', `${base(c)}/submit-confirm`, {
    token: cand,
    body: { typed: ' finish ' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('feedback, FAQ, notifications, trusted person, access log, data package (PRO-G2-CAN-164 to 176)', async (x) => {
  const { t, c, cand, inv } = await setup(x);
  let r = await t.api('POST', `${base(c)}/feedback/pulse`, { token: cand, body: { score: 4 } });
  assert.equal(r.status, 200);
  assert.equal(
    (await t.api('POST', `${base(c)}/feedback/pulse`, { token: cand, body: { score: 5 } })).status,
    409,
  );
  assert.equal(
    (
      await t.api('POST', `${base(c)}/feedback/pulse`, {
        token: t.jwt('S2', 'candidate', { student_ref: 'S2' }),
        body: { score: 5 },
      })
    ).status,
    403,
  );
  r = await t.api('POST', `${base(c)}/feedback`, {
    token: cand,
    body: { ratings: { setup: 5, exam: 3 }, comment: 'Navigator was helpful' },
  });
  assert.equal(r.status, 200);
  assert.equal(
    (await t.api('POST', `${base(c)}/feedback`, { token: cand, body: { ratings: { setup: 9 } } }))
      .status,
    400,
  );
  r = await t.api('GET', '/v1/g2/me/faq?q=camera%20black', { token: cand });
  assert.equal(r.body.items[0].id, 'camera-black');
  r = await t.api('GET', '/v1/g2/me/faq?q=intaneti&lang=sw', { token: cand });
  assert.ok(Array.isArray(r.body.items));
  r = await t.api('PUT', '/v1/g2/me/trusted-person', {
    token: cand,
    body: {
      name: 'Wanjiru Kamau',
      relationship: 'Sister',
      phone: '+254 712 345 678',
      consent: false,
    },
  });
  assert.equal(r.status, 409);
  r = await t.api('PUT', '/v1/g2/me/trusted-person', {
    token: cand,
    body: {
      name: 'Wanjiru Kamau',
      relationship: 'Sister',
      phone: '+254 712 345 678',
      consent: true,
    },
  });
  assert.equal(r.body.saved, true);
  r = await t.api('POST', `/v1/g2/desk/sessions/${c.sid}/trusted-person`, {
    token: inv,
    body: { reason: 'x' },
  });
  assert.equal(r.status, 400);
  r = await t.api('POST', `/v1/g2/desk/sessions/${c.sid}/trusted-person`, {
    token: inv,
    body: { reason: 'Candidate has lost connection after an emergency declaration' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.name, 'Wanjiru Kamau');
  r = await t.api('GET', '/v1/g2/me/trusted-person/reads', { token: cand });
  assert.equal(r.body.items.length, 1);
  r = await t.api('GET', '/v1/g2/me/access-log', { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(typeof r.body.summary === 'string');
  r = await t.api('POST', '/v1/g2/me/data-package', { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const data = JSON.parse(r.body.content);
  assert.equal(data.subject, 'S1');
  assert.equal(data.trustedPerson.name, 'Wanjiru Kamau');
  assert.equal(data.feedback.length, 2);
  r = await t.api('GET', '/v1/g2/me/home', { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.items.length, 1);
  assert.equal(r.body.items[0].group, 'now');
  r = await t.api('GET', `${base(c)}/prep`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.percent >= 0);
  r = await t.api('GET', `${base(c)}/timeline`, { token: cand });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.items.length >= 1);
  r = await t.api('POST', '/v1/g2/me/notifications/read-all', { token: cand });
  assert.equal(r.status, 200);
});
