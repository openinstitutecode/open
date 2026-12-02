import { UA } from './helpers.js';

/** Enters the exam as a candidate but stops at the waiting room (no consent, no start). Returns { sid, tok }. */
export async function enterOnly(t, student) {
  const tok = t.jwt(student, 'candidate', { student_ref: student });
  const r = await t.api('POST', '/v1/exams/EX1/enter', {
    token: tok,
    headers: { 'user-agent': UA },
  });
  if (r.status !== 200) throw new Error(`enter: ${JSON.stringify(r.body)}`);
  return { sid: r.body.sessionId || r.body.id, tok };
}

import { CAPS } from './helpers.js';

/** Enters, accepts the notice and passes the device check, then stops: the candidate is ready in the waiting room. */
export async function readyWaiting(t, student) {
  const c = await enterOnly(t, student);
  let r = await t.api('GET', `/v1/sessions/${c.sid}/notice`, { token: c.tok });
  const notice = r.body;
  r = await t.api('POST', `/v1/sessions/${c.sid}/consent`, {
    token: c.tok,
    body: { noticeHash: notice.hash, acknowledgements: notice.requiredAcknowledgements },
  });
  if (r.status !== 200) throw new Error(`consent: ${JSON.stringify(r.body)}`);
  r = await t.api('POST', `/v1/sessions/${c.sid}/preflight`, {
    token: c.tok,
    body: { capabilityReport: CAPS },
    headers: { 'user-agent': UA },
  });
  if (r.status !== 200) throw new Error(`preflight: ${JSON.stringify(r.body)}`);
  return c;
}
