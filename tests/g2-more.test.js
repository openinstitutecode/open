import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';
import { uid } from './b8-helpers.js';

const mfa = { amr: ['mfa'] };
const code = (r) => r.body.error?.code ?? r.body.code;

async function world(x, { students = ['S1', 'S2'] } = {}) {
  const t = await boot();
  x.after(t.close);
  await seedExam(t, { students, questions: ['q1', 'q2'] });
  const admin = t.jwt('adm1', 'admin', mfa);
  const J = {
    webcam: 'Presence check during the assessment',
    screen: 'Detect use of other applications',
  };
  const r = await t.api('PUT', '/v1/policies', {
    token: admin,
    body: {
      level: 'exam',
      scopeRef: 'EX1',
      changeNote: 'g2 more tests',
      settings: { privacy: { justifications: J } },
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return {
    t,
    S: t.ctx.svc,
    tok: (ref) => t.jwt(ref, 'candidate', { student_ref: ref }),
    inv: t.jwt('inv1', 'invigilator', mfa),
    admin,
  };
}
const assign = (t, sid, who = 'inv1') =>
  t.db.query(
    'INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)',
    [uid(), 'EX1', sid, who, 'sup1', new Date(t.clock.now()).toISOString()],
  );

test('waiting queue ranks candidates of the same exam in the order they joined (PRO-G2-CAN-122)', async (x) => {
  const { t, tok } = await world(x);
  const ids = [];
  for (const ref of ['S1', 'S2']) {
    const r = await t.api('POST', '/v1/exams/EX1/enter', {
      token: tok(ref),
      headers: { 'user-agent': 'Mozilla/5.0' },
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    ids.push(r.body.sessionId || r.body.id);
    t.clock.advance?.(1000);
  }
  const a = await t.api('GET', `/v1/g2/me/sessions/${ids[0]}/waiting`, { token: tok('S1') });
  const b = await t.api('GET', `/v1/g2/me/sessions/${ids[1]}/waiting`, { token: tok('S2') });
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.queue.position, 1);
  assert.equal(a.body.queue.ahead, 0);
  assert.equal(b.body.queue.position, 2);
  assert.equal(b.body.queue.total, 2);
  assert.ok(a.body.serverNowMs > 0);
  assert.equal(a.body.clockWarning, null, 'no warning when no client time was sent');
  const skew = await t.api(
    'GET',
    `/v1/g2/me/sessions/${ids[0]}/waiting?clientNow=${a.body.serverNowMs - 90000}`,
    { token: tok('S1') },
  );
  assert.match(skew.body.clockWarning, /slow/);
  assert.equal(
    (await t.api('GET', `/v1/g2/me/sessions/${ids[0]}/waiting`, { token: tok('S2') })).status,
    403,
  );
});

test('phone health: a low unplugged battery is called low, stale readings are called stale, none is called unknown (PRO-G2-CAN-120)', async (x) => {
  const { t, S, tok } = await world(x);
  const c = await startCandidate(t);
  const full = await t.ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [c.sid]);
  const session = full.rows[0];
  let r = await t.api('GET', `/v1/g2/me/sessions/${c.sid}/phone-health`, { token: tok('S1') });
  assert.equal(r.body.known, false);
  await S.g2CanPhoneHealth.report(
    session,
    { deviceId: 'phone-1' },
    { level: 0.15, charging: false },
  );
  r = await t.api('GET', `/v1/g2/me/sessions/${c.sid}/phone-health`, { token: tok('S1') });
  assert.equal(r.body.state, 'low');
  assert.equal(r.body.level, 15);
  const ev = await t.db.query(
    "SELECT COUNT(*) AS n FROM proctoring_events WHERE session_id=$1 AND type='secondary_battery_low'",
    [c.sid],
  );
  assert.equal(Number(ev.rows[0].n), 1);
  t.clock.advance?.(1000);
  await S.g2CanPhoneHealth.report(session, 'phone-1', { level: 0.8, charging: true });
  r = await t.api('GET', `/v1/g2/me/sessions/${c.sid}/phone-health`, { token: tok('S1') });
  assert.equal(r.body.state, 'ok');
  t.clock.advance?.(3 * 60000);
  r = await t.api('GET', `/v1/g2/me/sessions/${c.sid}/phone-health`, { token: tok('S1') });
  assert.equal(r.body.state, 'stale');
  await assert.rejects(
    S.g2CanPhoneHealth.report(session, 'p', { level: 3 }),
    (e) => e.status === 400,
  );
});

test('privacy requests: open, list with a due date, no duplicate while one is open, bad kinds refused (PRO-G2-CAN-155)', async (x) => {
  const { t, tok } = await world(x);
  let r = await t.api('POST', '/v1/g2/me/privacy-requests', {
    token: tok('S1'),
    body: { kind: 'access', detail: 'Everything recorded during my exam last week.' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('POST', '/v1/g2/me/privacy-requests', {
    token: tok('S1'),
    body: { kind: 'access', detail: 'The same again, please.' },
  });
  assert.equal(r.status, 409);
  assert.equal(code(r), 'request_open');
  r = await t.api('POST', '/v1/g2/me/privacy-requests', {
    token: tok('S1'),
    body: { kind: 'correction', detail: 'Name is spelled wrongly on my record.' },
  });
  assert.equal(r.status, 200);
  r = await t.api('POST', '/v1/g2/me/privacy-requests', {
    token: tok('S1'),
    body: { kind: 'sell', detail: 'Something not allowed at all.' },
  });
  assert.equal(r.status, 400);
  r = await t.api('POST', '/v1/g2/me/privacy-requests', {
    token: tok('S1'),
    body: { kind: 'erasure', detail: 'short' },
  });
  assert.equal(r.status, 400);
  r = await t.api('GET', '/v1/g2/me/privacy-requests', { token: tok('S1') });
  assert.equal(r.body.items.length, 2);
  assert.ok(r.body.items.every((i) => i.daysLeft > 0));
  assert.equal(
    (await t.api('GET', '/v1/g2/me/privacy-requests', { token: tok('S2') })).body.items.length,
    0,
    "nobody sees another candidate's requests",
  );
});

test('receipt email: refuses before submission, never claims sent without a mail server, limits to three an hour (PRO-G2-CAN-146)', async (x) => {
  const { t, tok } = await world(x);
  const c = await startCandidate(t);
  const b = `/v1/g2/me/sessions/${c.sid}`;
  let r = await t.api('POST', `${b}/receipt-email`, {
    token: tok('S1'),
    body: { to: 'amina@example.com' },
  });
  assert.equal(r.status, 409);
  assert.equal(code(r), 'not_submitted');
  const sub = await c.live('POST', '/v1/live/submit', {});
  assert.equal(sub.status, 200, JSON.stringify(sub.body));
  r = await t.api('POST', `${b}/receipt-email`, {
    token: tok('S1'),
    body: { to: 'not-an-address' },
  });
  assert.equal(r.status, 400);
  r = await t.api('POST', `${b}/receipt-email`, {
    token: tok('S1'),
    body: { to: 'amina@example.com' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.sent, false);
  assert.match(r.body.message, /could not be sent/);
  for (let i = 0; i < 2; i += 1)
    await t.api('POST', `${b}/receipt-email`, {
      token: tok('S1'),
      body: { to: 'amina@example.com' },
    });
  r = await t.api('POST', `${b}/receipt-email`, {
    token: tok('S1'),
    body: { to: 'amina@example.com' },
  });
  assert.equal(r.status, 409);
  assert.equal(code(r), 'rate_limited');
  r = await t.api('GET', `${b}/receipt-email`, { token: tok('S1') });
  assert.equal(r.body.items.length, 3);
  assert.ok(r.body.items.every((i) => i.status === 'failed'));
});

test('identity: staff reason tags become plain advice for the candidate (PRO-G2-CAN-106)', async (x) => {
  const { t, S, tok } = await world(x);
  const c = await startCandidate(t);
  const now = new Date(t.clock.now()).toISOString();
  await t.db.query(
    "INSERT INTO identity_checks (id, session_id, method, status, notes, created_at, updated_at) VALUES ($1,$2,'photo_review','failed',$3,$4,$4)",
    [uid(), c.sid, 'Please retake. reason:glare reason:cropped Hold the card flat.', now],
  );
  const r = await t.api('GET', `/v1/g2/me/sessions/${c.sid}/identity/failure`, {
    token: tok('S1'),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.reasons.map((q) => q.code).sort(), ['cropped', 'glare']);
  assert.equal(r.body.note, 'Please retake. Hold the card flat.');
  assert.ok(r.body.reasons.every((q) => q.title && q.advice));
  void S;
});

test('preparation progress rises as steps are done, and the home page groups attempts (PRO-G2-CAN-162)', async (x) => {
  const { t, tok } = await world(x);
  const c = await startCandidate(t);
  const b = `/v1/g2/me/sessions/${c.sid}`;
  const before = (await t.api('GET', `${b}/prep`, { token: tok('S1') })).body;
  assert.ok(before.steps.length >= 6);
  const first = before.steps.find((s) => s.key === 'instructions');
  assert.equal(first.done, false);
  const keys = (await t.api('GET', `${b}/instructions`, { token: tok('S1') })).body.sections.map(
    (s) => s.key,
  );
  for (const sectionKey of keys)
    await t.api('POST', `${b}/instructions/read`, {
      token: tok('S1'),
      body: { sectionKey, dwellMs: 2000 },
    });
  await t.api('POST', `${b}/instructions/receipt`, { token: tok('S1'), body: {} });
  const after = (await t.api('GET', `${b}/prep`, { token: tok('S1') })).body;
  assert.equal(after.steps.find((s) => s.key === 'instructions').done, true);
  assert.ok(after.percent > before.percent);
  assert.ok(
    after.steps.every((s) => s.path.startsWith(`/candidate/session/${c.sid}/`)),
    'every step has an address on a real page',
  );
  const home = (await t.api('GET', '/v1/g2/me/home', { token: tok('S1') })).body;
  assert.equal(home.items.length, 1);
  assert.equal(home.counts.now, 1);
});

test('staff only see and answer what is in their scope; trusted-person reads need a state and a reason (PRO-G2-CAN-108, 166)', async (x) => {
  const { t, S, tok, inv } = await world(x);
  const c = await startCandidate(t);
  const other = t.jwt('inv2', 'invigilator', mfa);
  await assign(t, c.sid);
  const open = await t.api('POST', `/v1/g2/me/sessions/${c.sid}/threads`, {
    token: tok('S1'),
    body: { kind: 'question', subject: 'About question 1', body: 'Can I use a calculator?' },
  });
  assert.equal(open.status, 200, JSON.stringify(open.body));
  assert.equal(
    (await t.api('GET', '/v1/g2/desk/threads', { token: other })).body.items.length,
    0,
    'an unassigned invigilator sees nothing',
  );
  assert.equal(
    (
      await t.api('POST', `/v1/g2/desk/threads/${open.body.id}/answer`, {
        token: other,
        body: { body: 'Yes.' },
      })
    ).status,
    404,
  );
  assert.equal((await t.api('GET', '/v1/g2/desk/threads', { token: inv })).body.items.length, 1);
  await t.api('PUT', '/v1/g2/me/trusted-person', {
    token: tok('S1'),
    body: { name: 'Wanjiru Kamau', relationship: 'Sister', phone: '+254712345678', consent: true },
  });
  assert.equal(
    (
      await t.api('POST', `/v1/g2/desk/sessions/${c.sid}/trusted-person`, {
        token: other,
        body: { reason: 'Candidate disconnected after an emergency' },
      })
    ).status,
    404,
  );
  await t.db.query("UPDATE proctoring_sessions SET state='submitted' WHERE id=$1", [c.sid]);
  const r = await t.api('POST', `/v1/g2/desk/sessions/${c.sid}/trusted-person`, {
    token: inv,
    body: { reason: 'Candidate disconnected after an emergency' },
  });
  assert.equal(r.status, 409);
  assert.equal(code(r), 'session_state');
  assert.equal(
    (await S.g2CanEmergencyContact.reads({ studentRef: 'S1' })).items.length,
    0,
    'a refused read leaves no record of a read',
  );
});
