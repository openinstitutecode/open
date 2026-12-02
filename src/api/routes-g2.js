import { badRequest } from '../kernel/errors.js';

/** Batch G2 routes: candidate exam-time depth and self-service. Shape checks only; every rule lives in a feature service. */
export function addG2Routes(add, ctx) {
  const S = ctx.svc;
  const P = '/v1/g2';
  const me = (method, path, handler) =>
    add(method, `${P}/me${path}`, { auth: 'jwt', self: true, candidateOnly: true }, handler);
  const adm = (method, path, perm, handler) =>
    add(method, `${P}${path}`, { auth: 'jwt', perm }, handler);
  const lang = (x) => (x.query.lang === 'sw' ? 'sw' : 'en');
  const body = (x) => {
    if (!x.body || typeof x.body !== 'object') throw badRequest('A JSON body is required');
    return x.body;
  };

  // Home, progress, preferences, notifications, trusted person, help
  me('GET', '/home', async (x) => S.g2CanPrep.home(x.principal));
  me('GET', '/sessions/:sid/prep', async (x) => S.g2CanPrep.progress(x.principal, x.params.sid));
  me('GET', '/prefs', async (x) => S.g2CanPrefs.get(x.principal));
  me('PUT', '/prefs', async (x) => S.g2CanPrefs.save(x.principal, body(x)));
  me('POST', '/tour', async (x) => S.g2CanPrefs.tour(x.principal, body(x)));
  me('GET', '/translations/:lang', async (x) => S.g2CanTranslations.catalogue(x.params.lang));
  me('GET', '/notifications', async (x) =>
    S.g2CanNotifications.list(x.principal, {
      unreadOnly: x.query.unread === '1',
      limit: x.query.limit,
    }),
  );
  me('POST', '/notifications/read-all', async (x) => S.g2CanNotifications.markAll(x.principal));
  me('POST', '/notifications/:id/read', async (x) =>
    S.g2CanNotifications.markRead(x.principal, x.params.id),
  );
  me('GET', '/trusted-person', async (x) => S.g2CanEmergencyContact.get(x.principal));
  me('PUT', '/trusted-person', async (x) => S.g2CanEmergencyContact.save(x.principal, body(x)));
  me('DELETE', '/trusted-person', async (x) => S.g2CanEmergencyContact.remove(x.principal));
  me('GET', '/trusted-person/reads', async (x) => S.g2CanEmergencyContact.reads(x.principal));
  me('GET', '/faq', async (x) =>
    S.g2CanFaq.search(x.query.q || '', { lang: lang(x), category: x.query.category || null }),
  );
  me('GET', '/faq/categories', async () => ({ items: S.g2CanFaq.categories() }));

  // Before the exam
  me('GET', '/sessions/:sid/instructions', async (x) =>
    S.g2CanInstructions.sections(x.principal, x.params.sid, { lang: lang(x) }),
  );
  me('POST', '/sessions/:sid/instructions/read', async (x) =>
    S.g2CanInstructions.markRead(x.principal, x.params.sid, body(x)),
  );
  me('POST', '/sessions/:sid/instructions/receipt', async (x) =>
    S.g2CanInstructions.receipt(x.principal, x.params.sid, x.body || {}),
  );
  me('GET', '/sessions/:sid/consent', async (x) =>
    S.g2CanConsent.summary(x.principal, x.params.sid, { lang: lang(x) }),
  );
  me('POST', '/sessions/:sid/consent', async (x) =>
    S.g2CanConsent.confirm(x.principal, x.params.sid, body(x), x.ip),
  );
  me('GET', '/sessions/:sid/consent/history', async (x) =>
    S.g2CanConsent.history(x.principal, x.params.sid),
  );
  me('GET', '/sessions/:sid/arrangements', async (x) =>
    S.g2CanArrangements.card(x.principal, x.params.sid),
  );
  me('POST', '/sessions/:sid/arrangements', async (x) =>
    S.g2CanArrangements.answer(x.principal, x.params.sid, body(x)),
  );
  me('GET', '/identity/reasons', async () => ({ reasons: S.g2CanIdentityGuide.reasons() }));
  me('GET', '/sessions/:sid/identity/guide', async (x) =>
    S.g2CanIdentityGuide.guide(x.principal, x.params.sid, { kind: x.query.kind || 'face' }),
  );
  me('POST', '/sessions/:sid/identity/assess', async (x) =>
    S.g2CanIdentityGuide.assess(x.principal, x.params.sid, body(x)),
  );
  me('GET', '/sessions/:sid/identity/failure', async (x) =>
    S.g2CanIdentityGuide.lastFailureReasons(x.principal, x.params.sid),
  );
  me('GET', '/sessions/:sid/room-scan', async (x) =>
    S.g2CanRoomScan.steps(x.principal, x.params.sid),
  );
  me('POST', '/sessions/:sid/room-scan', async (x) =>
    S.g2CanRoomScan.mark(x.principal, x.params.sid, body(x)),
  );
  me('DELETE', '/sessions/:sid/room-scan', async (x) =>
    S.g2CanRoomScan.reset(x.principal, x.params.sid),
  );
  me('POST', '/sessions/:sid/network', async (x) =>
    S.g2CanNetwork.record(x.principal, x.params.sid, body(x)),
  );
  me('GET', '/sessions/:sid/network', async (x) =>
    S.g2CanNetwork.history(x.principal, x.params.sid),
  );
  me('GET', '/sessions/:sid/preflight', async (x) =>
    S.g2CanPreflight.summary(x.principal, x.params.sid),
  );
  me('POST', '/sessions/:sid/preflight/skip', async (x) =>
    S.g2CanPreflight.skip(x.principal, x.params.sid, body(x)),
  );
  me('GET', '/sessions/:sid/phone-health', async (x) =>
    S.g2CanPhoneHealth.status(x.principal, x.params.sid),
  );
  me('GET', '/sessions/:sid/waiting', async (x) =>
    S.g2CanWaiting.status(x.principal, x.params.sid, { clientNowMs: x.query.clientNow ?? null }),
  );

  // Messages with staff
  me('GET', '/sessions/:sid/threads', async (x) =>
    S.g2CanThreads.list(x.principal, x.params.sid, { kind: x.query.kind || null }),
  );
  me('GET', '/sessions/:sid/threads/unread', async (x) =>
    S.g2CanThreads.unread(x.principal, x.params.sid),
  );
  me('POST', '/sessions/:sid/threads', async (x) =>
    S.g2CanThreads.open(x.principal, x.params.sid, body(x)),
  );
  me('POST', '/sessions/:sid/threads/:tid/reply', async (x) =>
    S.g2CanThreads.reply(x.principal, x.params.sid, x.params.tid, body(x)),
  );
  me('POST', '/sessions/:sid/threads/:tid/read', async (x) =>
    S.g2CanThreads.markRead(x.principal, x.params.sid, x.params.tid),
  );

  // During the exam
  me('GET', '/sessions/:sid/navigator', async (x) =>
    S.g2CanNavigator.navigator(x.principal, x.params.sid),
  );
  me('PUT', '/sessions/:sid/navigator/:ref/flag', async (x) =>
    S.g2CanNavigator.setFlag(x.principal, x.params.sid, x.params.ref, x.body || {}),
  );
  me('POST', '/sessions/:sid/navigator/:ref/visit', async (x) =>
    S.g2CanNavigator.visit(x.principal, x.params.sid, x.params.ref),
  );
  me('GET', '/sessions/:sid/time', async (x) => S.g2CanNavigator.time(x.principal, x.params.sid));
  me('GET', '/problem-catalogue', async () => ({ items: S.g2CanProblemSheet.catalogue() }));
  me('POST', '/sessions/:sid/problem', async (x) =>
    S.g2CanProblemSheet.report(x.principal, x.params.sid, body(x)),
  );
  me('GET', '/sessions/:sid/breaks', async (x) => S.g2CanBreaks.list(x.principal, x.params.sid));
  me('POST', '/sessions/:sid/breaks', async (x) =>
    S.g2CanBreaks.request(x.principal, x.params.sid, body(x)),
  );
  me('POST', '/sessions/:sid/breaks/:id/cancel', async (x) =>
    S.g2CanBreaks.cancel(x.principal, x.params.sid, x.params.id),
  );
  me('POST', '/sessions/:sid/breaks/:id/start', async (x) =>
    S.g2CanBreaks.start(x.principal, x.params.sid, x.params.id),
  );
  me('POST', '/sessions/:sid/breaks/:id/back', async (x) =>
    S.g2CanBreaks.back(x.principal, x.params.sid, x.params.id),
  );
  me('GET', '/sessions/:sid/tracker', async (x) => S.g2CanTracker.list(x.principal, x.params.sid));

  // Finishing
  me('GET', '/sessions/:sid/submit-review', async (x) =>
    S.g2CanSubmitReview.review(x.principal, x.params.sid),
  );
  me('POST', '/sessions/:sid/submit-confirm', async (x) =>
    S.g2CanSubmitReview.confirm(x.principal, x.params.sid, x.body || {}),
  );
  me('POST', '/sessions/:sid/receipt-email', async (x) =>
    S.g2CanReceiptEmail.send(x.principal, x.params.sid, x.body || {}),
  );
  me('GET', '/sessions/:sid/receipt-email', async (x) =>
    S.g2CanReceiptEmail.history(x.principal, x.params.sid),
  );
  me('GET', '/feedback/questions', async () => ({ items: S.g2CanFeedback.questions() }));
  me('GET', '/sessions/:sid/feedback', async (x) =>
    S.g2CanFeedback.mine(x.principal, x.params.sid),
  );
  me('POST', '/sessions/:sid/feedback/pulse', async (x) =>
    S.g2CanFeedback.pulse(x.principal, x.params.sid, body(x)),
  );
  me('POST', '/sessions/:sid/feedback', async (x) =>
    S.g2CanFeedback.form(x.principal, x.params.sid, body(x)),
  );
  me('GET', '/sessions/:sid/timeline', async (x) =>
    S.g2CanTimeline.timeline(x.principal, x.params.sid),
  );

  // Concerns, files, extensions, privacy
  me('GET', '/incidents/:iid/concern', async (x) =>
    S.g2CanConcernView.view(x.principal, x.params.iid),
  );
  me('GET', '/incidents/:iid/evidence/:eid', async (x) => {
    const r = await S.g2CanConcernView.readReleased(x.principal, x.params.iid, x.params.eid, x.ip);
    return {
      raw: r.bytes,
      contentType: r.mime,
      headers: { 'x-content-sha256': r.sha256, 'content-disposition': 'inline' },
    };
  });
  me('GET', '/incidents/:iid/files', async (x) =>
    S.g2CanIncidentExtras.files(x.principal, x.params.iid),
  );
  me('POST', '/incidents/:iid/files', async (x) =>
    S.g2CanIncidentExtras.attach(x.principal, x.params.iid, body(x)),
  );
  me('GET', '/incidents/:iid/files/:fid', async (x) =>
    S.g2CanIncidentExtras.read(x.principal, x.params.iid, x.params.fid),
  );
  me('DELETE', '/incidents/:iid/files/:fid', async (x) =>
    S.g2CanIncidentExtras.remove(x.principal, x.params.iid, x.params.fid),
  );
  me('GET', '/incidents/:iid/deadline', async (x) =>
    S.g2CanIncidentExtras.deadline(x.principal, x.params.iid),
  );
  me('POST', '/incidents/:iid/extension', async (x) =>
    S.g2CanIncidentExtras.requestExtension(x.principal, x.params.iid, body(x)),
  );
  me('GET', '/access-log', async (x) => S.g2CanAccessLog.forCandidate(x.principal));
  me('POST', '/data-package', async (x) => S.g2CanDataPackage.build(x.principal));
  me('GET', '/privacy-requests', async (x) => S.g2CanPrivacy.list(x.principal));
  me('POST', '/privacy-requests', async (x) => S.g2CanPrivacy.open(x.principal, body(x)));
  me('GET', '/data-package/history', async (x) => S.g2CanDataPackage.history(x.principal));

  // Phone battery, sent by the paired second camera
  add(
    'POST',
    '/v1/live/companion/battery',
    { auth: 'session', action: 'send_events', allowCompanion: true, rate: 'session' },
    async (x) => S.g2CanPhoneHealth.report(x.session, x.device, body(x)),
  );

  // Staff desk and officer
  adm('GET', '/desk/threads', 'live.board.view', async (x) =>
    S.g2CanThreads.queue(x.principal, { kind: x.query.kind || null }),
  );
  adm('GET', '/desk/sessions/:sid/threads', 'live.board.view', async (x) =>
    S.g2CanThreads.forSession(x.principal, x.params.sid),
  );
  adm('POST', '/desk/sessions/:sid/messages', 'live.board.view', async (x) =>
    S.g2CanThreads.message(x.principal, x.params.sid, body(x)),
  );
  adm('POST', '/desk/threads/:tid/answer', 'live.board.view', async (x) =>
    S.g2CanThreads.answer(x.principal, x.params.tid, body(x)),
  );
  adm('POST', '/desk/threads/:tid/close', 'live.board.view', async (x) =>
    S.g2CanThreads.close(x.principal, x.params.tid),
  );
  adm('GET', '/desk/breaks', 'live.board.view', async (x) => S.g2CanBreaks.queue(x.principal));
  adm('POST', '/desk/breaks/:id/decide', 'live.board.view', async (x) =>
    S.g2CanBreaks.decide(x.principal, x.params.id, body(x)),
  );
  adm('POST', '/desk/sessions/:sid/trusted-person', 'live.board.view', async (x) =>
    S.g2CanEmergencyContact.forStaff(x.principal, x.params.sid, body(x)),
  );
  adm('GET', '/desk/sessions/:sid/instructions-receipt', 'live.board.view', async (x) =>
    S.g2CanInstructions.forStaff(x.principal, x.params.sid),
  );
  adm('POST', '/officer/extensions/:id/decide', 'incident.review', async (x) =>
    S.g2CanIncidentExtras.decideExtension(x.principal, x.params.id, body(x)),
  );
  adm('POST', '/officer/incidents/:iid/evidence/:eid/release', 'incident.review', async (x) =>
    S.g2CanIncidentExtras.release(x.principal, x.params.iid, x.params.eid, x.body || {}),
  );
  adm('GET', '/officer/incidents/:iid/files/:fid', 'incident.review', async (x) =>
    S.g2CanIncidentExtras.read(x.principal, x.params.iid, x.params.fid, { staff: true }),
  );
}
