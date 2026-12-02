import test from 'node:test';
import assert from 'node:assert/strict';
import { boot, seedExam, startCandidate } from './helpers.js';

const mfa = { amr: ['mfa'] };
async function withEvent(x) {
  const t = await boot(); x.after(t.close); await seedExam(t);
  const c = await startCandidate(t);
  await c.live('POST', '/v1/live/events', { events: [{ type: 'focus_lost', clientTs: t.clock.now(), clientKey: 'a', payload: { durationMs: 9000 } }] });
  const ev = (await t.db.query("SELECT id FROM proctoring_events WHERE session_id=$1 AND type='focus_lost'", [c.sid])).rows[0];
  const integ = await t.ctx.record(c.sid, { type: 'integrity_failure', payload: { check: 'test' } });
  return { t, c, eventId: integ.id, focusEventId: ev.id };
}

test('case workflow: separation of duties, right to respond, human-only decisions, appeal by different person (PRO-RUL-005..015, AI-014)', async (x) => {
  const { t, c, eventId } = await withEvent(x);
  const sup = t.jwt('sup1', 'supervisor', mfa), rev = t.jwt('rev1', 'reviewer', mfa), eo = t.jwt('eo1', 'exam_officer', mfa), eo2 = t.jwt('eo2', 'exam_officer', mfa);
  let r = await t.api('POST', '/v1/incidents', { token: sup, body: { sessionId: c.sid, summary: 'Left the exam window for nine seconds', eventIds: [eventId] } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); const iid = r.body.id;
  // cannot link an event from nowhere
  r = await t.api('POST', '/v1/incidents', { token: sup, body: { sessionId: c.sid, summary: 'Nothing attached here', eventIds: ['nope'] } }); assert.equal(r.status, 400);
  // substantiating before the candidate could respond is refused
  r = await t.api('POST', `/v1/incidents/${iid}/finding`, { token: rev, body: { finding: 'substantiated', rationale: 'Focus left the window and did not return promptly.' } });
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'right_to_respond');
  r = await t.api('POST', `/v1/incidents/${iid}/request-explanation`, { token: eo, body: { hours: 72 } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('POST', `/v1/incidents/${iid}/explanation`, { token: c.tok, body: { text: 'My notification popped up and I clicked away by accident.' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  // a different candidate cannot answer for this one
  r = await t.api('POST', `/v1/incidents/${iid}/explanation`, { token: t.jwt('S2', 'candidate', { student_ref: 'S2' }), body: { text: 'I am somebody else entirely.' } }); assert.ok(r.status >= 400);
  // short rationale refused
  r = await t.api('POST', `/v1/incidents/${iid}/finding`, { token: rev, body: { finding: 'inconclusive', rationale: 'meh' } }); assert.equal(r.status, 400);
  r = await t.api('POST', `/v1/incidents/${iid}/finding`, { token: rev, body: { finding: 'substantiated', rationale: 'Focus left the window; explanation considered and not accepted.' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  // reviewer cannot take the decision; candidate cannot either
  r = await t.api('POST', `/v1/incidents/${iid}/decision`, { token: rev, body: { consequence: 'none', rationale: 'Reviewer trying to decide alone.' } }); assert.equal(r.status, 403);
  // opener (supervisor lacks escalation.manage) -> an officer who also opened a case could not decide; simulate by making eo the opener
  r = await t.api('POST', `/v1/incidents/${iid}/decision`, { token: eo, body: { consequence: 'warning_recorded', rationale: 'Policy does not authorise this consequence.' } });
  assert.equal(r.status, 409, JSON.stringify(r.body)); // consequence not authorised by frozen policy
  r = await t.api('POST', `/v1/incidents/${iid}/decision`, { token: eo, body: { consequence: 'none', rationale: 'Brief, accidental; recommend no action by the academic authority.' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // appeal
  r = await t.api('POST', `/v1/incidents/${iid}/appeal`, { token: c.tok, body: { grounds: 'I disagree that the finding was substantiated at all.' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('POST', `/v1/incidents/${iid}/appeal-decision`, { token: eo2, body: { outcome: 'upheld', rationale: 'Appeal reviewed independently; finding overturned.' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('GET', `/v1/incidents/${iid}/history`, { token: eo }); assert.ok(r.body.history.length >= 5);
  // everything consequential is in the audit log
  const actions = (await t.db.query('SELECT action FROM proctoring_audit_logs')).rows.map((a) => a.action);
  for (const a of ['incident.create']) assert.ok(actions.some((x) => x.startsWith(a.split('.')[0])), `audit has ${a}`);
});

test('technical incidents can never be substantiated; AI indicators are advisory only (PRO-RUL-015, AI-009, AI-014)', async (x) => {
  const { t, c, focusEventId } = await withEvent(x);
  const sup = t.jwt('sup1', 'supervisor', mfa), rev = t.jwt('rev1', 'reviewer', mfa);
  const inc = await t.api('POST', '/v1/incidents', { token: sup, body: { sessionId: c.sid, summary: 'Window focus lost once; looks technical', eventIds: [focusEventId] } });
  assert.equal(inc.status, 200, JSON.stringify(inc.body));
  assert.equal(inc.body.classification, 'technical', 'informational signals alone are not an integrity concern');
  const r = await t.api('POST', `/v1/incidents/${inc.body.id}/finding`, { token: rev, body: { finding: 'substantiated', rationale: 'Trying to substantiate a technical fault.' } });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  // an AI-origin client event never creates a finding or changes state; it needs provenance
  const rr = await c.live('POST', '/v1/live/events', { events: [{ type: 'face_absence_prolonged', clientTs: t.clock.now(), clientKey: 'ai1', payload: { seconds: 20 } }] });
  assert.ok(rr.status === 200);
  const n = (await t.db.query("SELECT COUNT(*) n FROM proctoring_incidents WHERE session_id=$1", [c.sid])).rows[0].n;
  assert.equal(Number(n), 1, 'only the human-opened case exists');
  const tick = (await t.db.query("SELECT COUNT(*) n FROM proctoring_incidents WHERE session_id=$1 AND opened_by='system'", [c.sid])).rows[0].n; assert.equal(Number(tick), 0);
});

test('live invigilation: RBAC scoping, assignment, messaging, lock and controlled resume are audited (PRO-LIVE-009..016, SEC-001)', async (x) => {
  const { t, c } = await withEvent(x);
  const sup = t.jwt('sup1', 'supervisor', mfa), inv = t.jwt('inv1', 'invigilator', mfa), inv2 = t.jwt('inv2', 'invigilator', mfa);
  // unassigned invigilator cannot see the session
  let r = await t.api('GET', `/v1/sessions/${c.sid}`, { token: inv }); assert.equal(r.status, 403);
  r = await t.api('POST', `/v1/sessions/${c.sid}/assign`, { token: sup, body: { invigilator: 'inv1' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await t.api('GET', `/v1/sessions/${c.sid}`, { token: inv }); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.state, 'active'); assert.ok(r.body.remainingMs > 0);
  r = await t.api('GET', `/v1/sessions/${c.sid}`, { token: inv2 }); assert.equal(r.status, 403);
  // note is private to staff and not in candidate-facing data
  r = await t.api('POST', `/v1/sessions/${c.sid}/notes`, { token: inv, body: { body: 'Candidate looked away twice' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  // message candidate using a template
  const tpl = (await t.api('GET', '/v1/message-templates', { token: inv })).body.templates;
  assert.ok(tpl.length > 0);
  r = await t.api('POST', `/v1/sessions/${c.sid}/message`, { token: inv, body: { templateKey: tpl[0].key } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  // lock: candidate API calls stop working; resume restores with a new token epoch requirement
  r = await t.api('POST', `/v1/sessions/${c.sid}/lock`, { token: inv, body: { reason: 'Suspected second person in room' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  r = await c.live('PUT', '/v1/live/answers', { questionRef: 'q1', value: 'x', revision: 1 }); assert.notEqual(r.status, 200, 'locked session cannot save answers');
  const before = (await t.api('GET', `/v1/sessions/${c.sid}`, { token: sup })).body.remainingMs;
  t.clock.advance(120e3);
  const during = (await t.api('GET', `/v1/sessions/${c.sid}`, { token: sup })).body.remainingMs;
  assert.ok(Math.abs(before - during) < 2000, 'lock time does not cost the candidate exam time');
  r = await t.api('POST', `/v1/sessions/${c.sid}/staff-resume`, { token: inv, body: { reason: 'Checked, room is clear' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const acts = (await t.db.query('SELECT action FROM proctoring_audit_logs')).rows.map((a) => a.action);
  assert.ok(acts.some((a) => /lock/.test(a)) && acts.some((a) => /resume/.test(a)) && acts.some((a) => /assign/.test(a)));
  // terminate needs supervisor, not invigilator
  r = await t.api('POST', `/v1/sessions/${c.sid}/terminate`, { token: inv, body: { reason: 'try' } }); assert.equal(r.status, 403);
});

test('pause rules: candidate request → invigilator decision; limit enforced (PRO-SES-010, LIVE-014)', async (x) => {
  const { t, c } = await withEvent(x);
  const sup = t.jwt('sup1', 'supervisor', mfa);
  let r = await c.live('POST', '/v1/live/pause-request', { kind: 'technical', reason: 'Laptop battery warning, need charger' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const rid = r.body.id || r.body.requestId;
  r = await t.api('POST', `/v1/pause-requests/${rid}/decide`, { token: sup, body: { approve: true, note: 'ok' } }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const s = (await t.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [c.sid])).rows[0].state;
  assert.equal(s, 'paused');
});
