import { CAPS_FOR_QA } from './_caps.js';

/** Creates a throw-away exam and N candidates all the way to an ACTIVE session through the real services (no HTTP). Exam id must start with QA-. */
export async function provision(ctx, { examId, students = 1, profile = 'low_stakes_quiz', durationMinutes = 180 }) {
  if (!String(examId).startsWith('QA-')) throw new Error('QA exams must have ids starting with QA-');
  const inst = ctx.config.institutionId; const svc = { userRef: 'qa', roles: ['service'], inst };
  const now = ctx.clock.now();
  await ctx.svc.examSchedule.upsert(svc, { examId, title: 'QA exam', opensAt: new Date(now - 60e3).toISOString(), closesAt: new Date(now + 86400e3).toISOString(), durationMinutes, profile, questionRefs: ['q1', 'q2'] });
  const refs = Array.from({ length: students }, (_, i) => `${examId}-S${i + 1}`);
  await ctx.svc.studentRegistry.syncRoster(svc, examId, refs.map((studentRef) => ({ studentRef })));
  const out = [];
  for (const ref of refs) {
    const principal = { userRef: ref, roles: ['candidate'], inst, studentRef: ref };
    const e = await ctx.svc.waitingRoom.enter(principal, examId, { ip: '127.0.0.1', userAgent: CAPS_FOR_QA.ua });
    const sid = e.sessionId || e.id;
    let session = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sid])).rows[0];
    const notice = await ctx.svc.consents.notice(session, 'en');
    await ctx.svc.consents.record(session, { noticeHash: notice.hash, acknowledgements: notice.requiredAcknowledgements }, '127.0.0.1');
    session = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sid])).rows[0];
    await ctx.svc.preflight.run(session, { capabilityReport: CAPS_FOR_QA.caps, userAgent: CAPS_FOR_QA.ua });
    await ctx.svc.waitingRoom.tryAdmit(sid);
    const started = await ctx.svc.sessionStart.start(principal, sid, { traits: { screen: '1920x1080' }, label: 'qa' });
    out.push({ sessionId: sid, studentRef: ref, started });
  }
  return out;
}
