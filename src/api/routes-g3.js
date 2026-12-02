import { badRequest } from '../kernel/errors.js';

/** Batch G3 routes: invigilator and supervisor live desk depth. Shape checks only; every rule lives in a feature service. */
export function addG3Routes(add, ctx) {
  const S = ctx.svc;
  const P = '/v1/g3';
  const desk = (method, path, handler, perm = 'live.board.view') =>
    add(method, `${P}/desk${path}`, { auth: 'jwt', perm }, handler);
  const sup = (method, path, handler, perm = 'oversight.view') =>
    add(method, `${P}/sup${path}`, { auth: 'jwt', perm }, handler);
  const body = (x) => {
    if (!x.body || typeof x.body !== 'object') throw badRequest('A JSON body is required');
    return x.body;
  };

  // Board: preferences, filters, saved views, announcements, pop-out
  desk('GET', '/prefs', async (x) => S.g3DskBoardPrefs.get(x.principal));
  desk('PUT', '/prefs', async (x) => S.g3DskBoardPrefs.save(x.principal, body(x)));
  desk('DELETE', '/prefs', async (x) => S.g3DskBoardPrefs.reset(x.principal));
  desk('GET', '/board', async (x) => S.g3DskBoardQuery.query(x.principal, x.query));
  desk('GET', '/views', async (x) => S.g3DskSavedViews.list(x.principal));
  desk('POST', '/views', async (x) => S.g3DskSavedViews.create(x.principal, body(x)));
  desk('PUT', '/views/:id', async (x) =>
    S.g3DskSavedViews.update(x.principal, x.params.id, body(x)),
  );
  desk('POST', '/views/:id/rename', async (x) =>
    S.g3DskSavedViews.rename(x.principal, x.params.id, body(x)),
  );
  desk('POST', '/views/:id/default', async (x) =>
    S.g3DskSavedViews.setDefault(x.principal, x.params.id),
  );
  desk('DELETE', '/views-default', async (x) => S.g3DskSavedViews.clearDefault(x.principal));
  desk('DELETE', '/views/:id', async (x) => S.g3DskSavedViews.remove(x.principal, x.params.id));
  desk('GET', '/attention', async (x) =>
    S.g3DskBoardAttention.poll(x.principal, { markSeen: x.query.peek !== '1' }),
  );
  desk('POST', '/attention/reset', async (x) => S.g3DskBoardAttention.resetSeen(x.principal));

  // Pins, arrangements, bulk seen
  desk('GET', '/pins', async (x) => S.g3DskSessionPins.list(x.principal));
  desk('POST', '/sessions/:sid/pin', async (x) =>
    S.g3DskSessionPins.pin(x.principal, x.params.sid, x.body || {}),
  );
  desk('DELETE', '/sessions/:sid/pin', async (x) =>
    S.g3DskSessionPins.unpin(x.principal, x.params.sid),
  );
  desk('GET', '/sessions/:sid/pin', async (x) =>
    S.g3DskSessionPins.isPinned(x.principal, x.params.sid),
  );
  desk('GET', '/sessions/:sid/arrangements', async (x) =>
    S.g3DskArrangementsGuide.explain(x.principal, x.params.sid),
  );
  desk(
    'POST',
    '/alerts-bulk-seen/preview',
    async (x) => S.g3DskAlertBulkSeen.preview(x.principal, body(x)),
    'alert.review',
  );
  desk(
    'POST',
    '/alerts-bulk-seen',
    async (x) => S.g3DskAlertBulkSeen.markSeen(x.principal, body(x)),
    'alert.review',
  );

  // Roster, late candidates, waiting room
  desk('GET', '/exams', async (x) => S.g3SupHome.exams(x.principal));
  desk('GET', '/exams/:eid/progress', async (x) =>
    S.g3DskRosterProgress.progress(x.principal, x.params.eid),
  );
  desk('GET', '/exams/:eid/late', async (x) =>
    S.g3DskLateCandidates.list(x.principal, x.params.eid, {
      graceMinutes: x.query.grace ?? 10,
      waitMinutes: x.query.wait ?? 15,
    }),
  );
  desk('POST', '/exams/:eid/late/:ref/contact', async (x) =>
    S.g3DskLateCandidates.recordContact(x.principal, x.params.eid, x.params.ref, body(x)),
  );
  desk('GET', '/waiting/bulk-preview', async (x) =>
    S.g3DskBulkAdmit.preview(x.principal, {
      examId: x.query.examId || null,
      sessionIds: x.query.ids ? String(x.query.ids).split(',') : null,
    }),
  );
  desk(
    'POST',
    '/waiting/bulk-admit',
    async (x) => S.g3DskBulkAdmit.admit(x.principal, body(x)),
    'live.board.view',
  );
  desk('GET', '/waiting/bulk-history', async (x) => S.g3DskBulkAdmit.history(x.principal, x.query));
  desk('GET', '/sessions/:sid/readiness', async (x) =>
    S.g3DskReadiness.details(x.principal, x.params.sid),
  );

  // One session
  desk('GET', '/sessions/:sid/cards', async (x) =>
    S.g3DskSessionOverview.cards(x.principal, x.params.sid),
  );
  desk('GET', '/sessions/:sid/timeline', async (x) =>
    S.g3DskTimelineQuery.query(x.principal, x.params.sid, x.query),
  );
  desk('GET', '/sessions/:sid/risk-words', async (x) =>
    S.g3DskRiskWords.explain(x.principal, x.params.sid),
  );
  desk('GET', '/sessions/:sid/integrity-panel', async (x) =>
    S.g3DskIntegrityPanel.panel(x.principal, x.params.sid),
  );
  desk('GET', '/evidence-reasons', async () => ({ items: S.g3DskEvidenceGate.reasons() }));
  desk('POST', '/sessions/:sid/evidence/:eid/open', async (x) =>
    S.g3DskEvidenceGate.open(x.principal, x.params.sid, x.params.eid, { ...body(x), ip: x.ip }),
  );
  desk('GET', '/sessions/:sid/evidence-trail', async (x) =>
    S.g3DskEvidenceGate.trail(x.principal, x.params.sid),
  );
  desk('GET', '/sessions/:sid/live/:kind', async (x) =>
    S.g3DskLiveViews.status(x.principal, x.params.sid, x.params.kind),
  );
  desk('POST', '/sessions/:sid/live', async (x) =>
    S.g3DskLiveViews.request(x.principal, x.params.sid, body(x)),
  );
  desk('POST', '/live/:vid/end', async (x) => S.g3DskLiveViews.end(x.principal, x.params.vid));
  desk('GET', '/sessions/:sid/live-history', async (x) =>
    S.g3DskLiveViews.history(x.principal, x.params.sid),
  );

  // Messages
  desk('GET', '/message-templates', async (x) => S.g3DskMessagePreview.templates(x.principal));
  desk('POST', '/sessions/:sid/message-preview', async (x) =>
    S.g3DskMessagePreview.preview(x.principal, x.params.sid, body(x)),
  );
  desk('POST', '/sessions/:sid/message-send', async (x) =>
    S.g3DskMessagePreview.send(x.principal, x.params.sid, body(x)),
  );
  desk('GET', '/sessions/:sid/message-history', async (x) =>
    S.g3DskMessageReceipts.history(x.principal, x.params.sid),
  );

  // Moments, notes, checklist
  desk('GET', '/moment-tags', async () => ({ items: S.g3DskMoments.tags() }));
  desk('GET', '/sessions/:sid/moments', async (x) =>
    S.g3DskMoments.list(x.principal, x.params.sid),
  );
  desk('POST', '/sessions/:sid/moments', async (x) =>
    S.g3DskMoments.add(x.principal, x.params.sid, body(x)),
  );
  desk('PUT', '/moments/:bid', async (x) =>
    S.g3DskMoments.update(x.principal, x.params.bid, body(x)),
  );
  desk('DELETE', '/moments/:bid', async (x) => S.g3DskMoments.remove(x.principal, x.params.bid));
  desk('GET', '/bookmarks', async (x) => S.g3DskMyBookmarks.list(x.principal, x.query));
  desk('GET', '/note-templates', async () => ({ items: S.g3DskSessionNotes.templates() }));
  desk('POST', '/sessions/:sid/notes', async (x) =>
    S.g3DskSessionNotes.add(x.principal, x.params.sid, body(x)),
  );
  desk('GET', '/mentions', async (x) =>
    S.g3DskSessionNotes.mentions(x.principal, { unreadOnly: x.query.unread === '1' }),
  );
  desk('POST', '/mentions/:id/read', async (x) =>
    S.g3DskSessionNotes.markRead(x.principal, x.params.id),
  );
  desk('POST', '/sessions/:sid/checklist/:item/tick', async (x) =>
    S.g3DskChecklistReasons.tick(x.principal, x.params.sid, x.params.item, x.body || {}),
  );
  desk('POST', '/sessions/:sid/checklist/:item/untick', async (x) =>
    S.g3DskChecklistReasons.untick(x.principal, x.params.sid, x.params.item, body(x)),
  );
  desk('GET', '/sessions/:sid/checklist-history', async (x) =>
    S.g3DskChecklistReasons.history(x.principal, x.params.sid),
  );

  // Pause, resume, escalate, incident
  desk('GET', '/pause-requests/:rid/guide', async (x) =>
    S.g3DskPauseDecision.guide(x.principal, x.params.rid),
  );
  desk('POST', '/pause-requests/:rid/decide', async (x) =>
    S.g3DskPauseDecision.decide(x.principal, x.params.rid, body(x)),
  );
  sup('GET', '/pause-decisions', async (x) => S.g3DskPauseDecision.recent(x.principal));
  desk('GET', '/sessions/:sid/resume-preview', async (x) =>
    S.g3DskResumePreview.preview(x.principal, x.params.sid),
  );
  desk('POST', '/sessions/:sid/resume-now', async (x) =>
    S.g3DskResumePreview.resume(x.principal, x.params.sid, body(x)),
  );
  desk('GET', '/escalation-categories', async () => ({
    items: S.g3DskEscalationCategories.categories(),
  }));
  desk('GET', '/escalation-category-of', async (x) => ({
    map: await S.g3DskEscalationCategories.categoryOf(
      x.principal,
      String(x.query.ids || '')
        .split(',')
        .filter(Boolean),
    ),
  }));
  desk('POST', '/sessions/:sid/escalate', async (x) =>
    S.g3DskEscalationCategories.raise(x.principal, x.params.sid, body(x)),
  );
  desk('POST', '/sessions/:sid/incident-draft', async (x) =>
    S.g3DskIncidentFromMoment.draft(x.principal, x.params.sid, body(x)),
  );
  desk('POST', '/sessions/:sid/incident-from-moment', async (x) =>
    S.g3DskIncidentFromMoment.create(x.principal, x.params.sid, body(x)),
  );
  desk('GET', '/incidents/:iid/triage-route', async (x) =>
    S.g3DskTriageRoute.view(x.principal, x.params.iid),
  );

  // Alerts
  desk('GET', '/alerts/:aid/detail', async (x) =>
    S.g3DskAlertDetail.detail(x.principal, x.params.aid),
  );
  desk('POST', '/alerts/:aid/act', async (x) =>
    S.g3DskAlertDetail.act(x.principal, x.params.aid, body(x)),
  );
  desk('GET', '/alert-groups', async (x) =>
    S.g3DskAlertGroups.groups(x.principal, {
      by: x.query.by || 'candidate',
      includeSnoozed: x.query.snoozed === '1',
      severity: x.query.severity || null,
    }),
  );
  desk('GET', '/snooze-limits', async () => ({ limits: S.g3DskAlertSnooze.maxMinutes() }));
  desk('POST', '/alerts/:aid/snooze', async (x) =>
    S.g3DskAlertSnooze.snooze(x.principal, x.params.aid, body(x)),
  );
  desk('DELETE', '/alerts/:aid/snooze', async (x) =>
    S.g3DskAlertSnooze.unsnooze(x.principal, x.params.aid),
  );
  desk('GET', '/snoozed', async (x) => S.g3DskAlertSnooze.mine(x.principal));
  desk('GET', '/alert-reference', async (x) => S.g3DskAlertReference.cards(x.principal));

  // Interruptions, connection, questions, handover, wall
  desk('GET', '/interruption-causes', async () => ({ items: S.g3DskGroupInterruption.causes() }));
  desk('POST', '/exams/:eid/group-interruptions', async (x) =>
    S.g3DskGroupInterruption.open(x.principal, x.params.eid, body(x)),
  );
  desk('POST', '/group-interruptions/:gid/close', async (x) =>
    S.g3DskGroupInterruption.close(x.principal, x.params.gid, x.body || {}),
  );
  desk('GET', '/group-interruptions', async (x) =>
    S.g3DskGroupInterruption.list(x.principal, x.query.examId || null),
  );
  desk('GET', '/exams/:eid/drop-strip', async (x) =>
    S.g3DskDropHeat.strip(x.principal, x.params.eid, { bucketMinutes: x.query.bucket ?? 5 }),
  );
  desk('GET', '/answer-templates', async (x) =>
    S.g3DskAnswerTemplates.list(x.principal, {
      lang: x.query.lang || 'en',
      topic: x.query.topic || null,
    }),
  );
  desk('GET', '/threads/:tid/answer-suggestions', async (x) =>
    S.g3DskAnswerTemplates.suggest(x.principal, x.params.tid),
  );
  desk('POST', '/threads/:tid/answer-template', async (x) =>
    S.g3DskAnswerTemplates.answer(x.principal, x.params.tid, body(x)),
  );
  sup('GET', '/answer-usage', async (x) => S.g3DskAnswerTemplates.usage(x.principal));
  desk('POST', '/handovers', async (x) => S.g3DskHandoverAccept.compose(x.principal, body(x)));
  desk('GET', '/handovers', async (x) => S.g3DskHandoverAccept.inbox(x.principal));
  desk('GET', '/handovers/:id', async (x) => S.g3DskHandoverAccept.open(x.principal, x.params.id));
  desk('POST', '/handovers/:id/accept', async (x) =>
    S.g3DskHandoverAccept.accept(x.principal, x.params.id, x.body || {}),
  );
  desk('GET', '/wall-plan', async (x) =>
    S.g3DskWallQuality.plan(x.principal, {
      examId: x.query.examId || null,
      downlinkKbps: x.query.downlinkKbps ?? 4000,
      maxTiles: x.query.maxTiles ?? 16,
    }),
  );
  desk('GET', '/wall-tiers', async () => ({ items: S.g3DskWallQuality.tiers() }));
  desk('PUT', '/wall-tiles/:sid', async (x) =>
    S.g3DskWallQuality.setTile(x.principal, x.params.sid, body(x).quality ?? null),
  );
  desk('DELETE', '/wall-tiles', async (x) => S.g3DskWallQuality.clearAll(x.principal));
  desk('GET', '/cover/mine', async (x) => S.g3SupCover.mine(x.principal));
  desk('POST', '/cover/:slot/status', async (x) =>
    S.g3SupCover.setStatus(x.principal, x.params.slot, body(x).status),
  );

  // Supervisor
  sup('GET', '/home', async (x) => S.g3SupHome.summary(x.principal));
  sup('GET', '/escalation-outcomes', async () => ({ items: S.g3SupEscalationOutcomes.outcomes() }), 'live.board.view');
  sup('POST', '/escalations/:id/resolve', async (x) =>
    S.g3SupEscalationOutcomes.resolve(x.principal, x.params.id, body(x)), 'live.board.view');
  sup('GET', '/escalation-summary', async (x) => S.g3SupEscalationOutcomes.summary(x.principal), 'live.board.view');
  sup('GET', '/escalation-ageing', async (x) => S.g3SupEscalationAgeing.chart(x.principal), 'live.board.view');
  sup(
    'GET',
    '/reassign/holdings',
    async (x) => S.g3SupReassign.holdings(x.principal, x.query.user || null),
    'assignment.manage',
  );
  sup(
    'POST',
    '/reassign/preview',
    async (x) => S.g3SupReassign.preview(x.principal, body(x)),
    'assignment.manage',
  );
  sup(
    'POST',
    '/reassign',
    async (x) => S.g3SupReassign.apply(x.principal, body(x)),
    'assignment.manage',
  );
  sup(
    'GET',
    '/reassign/history',
    async (x) => S.g3SupReassign.history(x.principal),
    'assignment.manage',
  );
  sup('GET', '/interventions-review', async (x) =>
    S.g3SupInterventionReview.list(x.principal, {
      examId: x.query.examId || null,
      onlyUnreviewed: x.query.unreviewed === '1',
    }),
  );
  sup('POST', '/interventions-review', async (x) =>
    S.g3SupInterventionReview.review(x.principal, body(x)),
  );
  sup(
    'GET',
    '/finding-options',
    async (x) => S.g3SupFindingOptions.options(x.principal, x.query.incidentId || null),
    'finding.record',
  );
  sup(
    'POST',
    '/incidents/:iid/finding-precheck',
    async (x) => S.g3SupFindingPrecheck.run(x.principal, x.params.iid, body(x)),
    'finding.record',
  );
  sup(
    'POST',
    '/incidents/:iid/finding-record',
    async (x) => S.g3SupFindingPrecheck.record(x.principal, x.params.iid, body(x)),
    'finding.record',
  );
  sup(
    'GET',
    '/incidents/:iid/explanations',
    async (x) => S.g3SupExplanationsView.view(x.principal, x.params.iid),
    'finding.record',
  );
  sup('GET', '/exams/:eid/signoff', async (x) =>
    S.g3SupSignoff.readiness(x.principal, x.params.eid),
  );
  sup('POST', '/exams/:eid/signoff', async (x) =>
    S.g3SupSignoff.sign(x.principal, x.params.eid, x.body || {}),
  );
  sup('GET', '/exams/:eid/timeline', async (x) =>
    S.g3SupExamTimeline.build(x.principal, x.params.eid, { bucketMinutes: x.query.bucket ?? 10 }),
  );
  sup('GET', '/exams/:eid/cover', async (x) => S.g3SupCover.plan(x.principal, x.params.eid));
  sup('POST', '/exams/:eid/cover', async (x) =>
    S.g3SupCover.add(x.principal, x.params.eid, body(x)),
  );
  sup('POST', '/cover/:slot/assign', async (x) =>
    S.g3SupCover.assignCover(x.principal, x.params.slot, body(x)),
  );
  sup('GET', '/broadcast-templates', async () => ({ items: S.g3SupBroadcast.templates() }));
  sup('POST', '/exams/:eid/broadcast-preview', async (x) =>
    S.g3SupBroadcast.preview(x.principal, x.params.eid, body(x)),
  );
  sup('POST', '/exams/:eid/broadcast', async (x) =>
    S.g3SupBroadcast.send(x.principal, x.params.eid, body(x)),
  );
  sup('GET', '/exams/:eid/broadcasts', async (x) =>
    S.g3SupBroadcast.history(x.principal, x.params.eid),
  );
  sup('GET', '/scenarios', async (x) => S.g3SupLeadScenarios.list(x.principal));
  sup('GET', '/scenarios/mine', async (x) => S.g3SupLeadScenarios.mine(x.principal));
  sup('GET', '/scenarios/:key', async (x) => S.g3SupLeadScenarios.get(x.principal, x.params.key));
  sup('POST', '/scenarios/:key', async (x) =>
    S.g3SupLeadScenarios.submit(x.principal, x.params.key, body(x)),
  );
  sup('GET', '/exams/:eid/report', async (x) => S.g3SupDeskReport.build(x.principal, x.params.eid));
  sup('PUT', '/exams/:eid/report', async (x) =>
    S.g3SupDeskReport.save(x.principal, x.params.eid, x.body || {}),
  );
  sup('POST', '/exams/:eid/report/file', async (x) =>
    S.g3SupDeskReport.file(x.principal, x.params.eid),
  );
  sup('GET', '/exams/:eid/report/text', async (x) => {
    const r = await S.g3SupDeskReport.text(x.principal, x.params.eid);
    return {
      raw: Buffer.from(r.text, 'utf8'),
      contentType: 'text/plain; charset=utf-8',
      headers: { 'content-disposition': `attachment; filename="${r.filename}"` },
    };
  });
}
