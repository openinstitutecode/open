import { pj } from '../kernel/util.js';
import { badRequest, conflict, forbidden, notFound } from '../kernel/errors.js';
import { loadSession } from '../kernel/loaders.js';
import { mediaFor } from '../services/live/_media.js';
import { addB5Routes } from './routes-b5.js';
import { addB6Routes } from './routes-b6.js';
import { addB7Routes } from './routes-b7.js';
import { addB8Routes } from './routes-b8.js';
import { addB9Routes } from './routes-b9.js';
import { addG2Routes } from './routes-g2.js';
import { addG3Routes } from './routes-g3.js';
import { addG6Routes } from './routes-g6.js';
import { addKioskRoutes } from './routes-kiosk.js';

/**
 * Route table. Each route declares its authentication mode (SEC-006). Handlers contain no business logic: they validate
 * input shape and call exactly one service method, so every rule lives in (and is tested through) a feature service.
 */
export function buildRoutes(ctx) {
  const S = ctx.svc;
  const R = [];
  const add = (method, path, opts, handler) => R.push({ method, path, ...opts, handler });
  const cand = (x, id) => S.rbac.authorizeCandidate(x.principal, id);
  const sess = (x) => loadSession(ctx, x.claims.sid);
  const sess2 = async (x) => loadSession(ctx, x.params.id);

  // ───────────── health / public ─────────────
  add('GET', '/healthz', { auth: 'public' }, async () => ({ ok: true }));
  add('GET', '/v1/exams/:examId/seb-instructions', { auth: 'public' }, async ({ params }) => ({
    examId: params.examId,
    steps: ['Install the Safe Exam Browser version named by your examination office (Windows or macOS).', 'Use the personal launch link from the exam page; do not open the exam in a normal browser.', 'Close other applications before launching. Contact support if the launch fails.'],
  }));

  // ───────────── portal integration ─────────────
  add('POST', '/v1/sync/exams', { auth: 'jwt', perm: 'portal.sync' }, async (x) => S.examSchedule.upsert(x.principal, x.body));
  add('POST', '/v1/sync/exams/:examId/roster', { auth: 'jwt', perm: 'portal.sync' }, async (x) => S.studentRegistry.syncRoster(x.principal, x.params.examId, x.body.entries));
  add('POST', '/v1/webhooks/portal', { auth: 'signed_webhook' }, async (x) => {
    if (x.webhookDuplicate) return { ok: true, duplicate: true };
    const ev = x.body;
    if (ev.type === 'exam.cancelled' && ev.examId) {
      await ctx.db.query("UPDATE portal_exams SET status='cancelled', synced_at=$1 WHERE exam_id=$2", [ctx.nowIso(), ev.examId]);
      return S.attemptReconciliation.run();
    }
    if (ev.type === 'session.extension') return S.extension.apply({ userRef: 'portal', roles: ['service'], inst: ctx.config.institutionId }, ev.sessionId, { minutes: ev.minutes, reason: ev.reason, authorityRef: ev.authorityRef });
    throw badRequest(`Unsupported webhook type "${ev.type}"`);
  });

  // ───────────── candidate: before the exam ─────────────
  add('POST', '/v1/exams/:examId/enter', { idempotent: true, auth: 'jwt', self: true, candidateOnly: true }, async (x) => S.waitingRoom.enter(x.principal, x.params.examId, { ip: x.ip, userAgent: x.headers['user-agent'] }));
  add('GET', '/v1/sessions/:id/requirements', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => { const s = await cand(x, x.params.id); return S.waitingRoom.requirements(await loadSession(ctx, s.id)); });
  add('GET', '/v1/sessions/:id/notice', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => { const s = await cand(x, x.params.id); return S.consents.notice(await loadSession(ctx, s.id), x.query.locale); });
  add('POST', '/v1/sessions/:id/consent', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => { const s = await cand(x, x.params.id); const r = await S.consents.record(await loadSession(ctx, s.id), x.body, x.ip); await S.waitingRoom.tryAdmit(s.id); return r; });
  add('POST', '/v1/sessions/:id/preflight', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => { const s = await cand(x, x.params.id); return S.preflight.run(await loadSession(ctx, s.id), { capabilityReport: x.body.capabilityReport, userAgent: x.headers['user-agent'] || '' }); });
  add('POST', '/v1/sessions/:id/seb-check', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => {
    const s = await cand(x, x.params.id);
    const session = await loadSession(ctx, s.id);
    const r = await S.sebVerification.verify({ session, headers: x.headers, absoluteUrl: new URL(ctx.config.publicBaseUrl).origin + x.req.url });
    if (r.ok) await S.waitingRoom.tryAdmit(s.id);
    return r.ok ? { ok: true, required: r.required } : { httpStatus: 403, body: { ok: false, reason: r.reason, guidance: S.sebFailure.guidance(r.reason) } };
  });
  add('GET', '/v1/exams/:examId/seb-launch', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => S.sebLaunch.buildLink(x.params.examId, x.principal.studentRef));
  add('GET', '/v1/exams/:examId/seb-config', { auth: 'launch_token', rate: 'auth' }, async (x) => {
    const t = S.sebLaunch.verifyLaunchToken(x.query.lt);
    if (t.examId !== x.params.examId) throw forbidden('Launch token is for another exam');
    const session = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE exam_id=$1 AND student_ref=$2 ORDER BY attempt_no DESC LIMIT 1', [t.examId, t.studentRef])).rows[0];
    if (!session) throw conflict('Enter the examination before downloading its configuration', 'no_session');
    const startUrl = `${ctx.config.publicBaseUrl}/v1/sessions/${session.id}/seb-check`;
    return { raw: Buffer.from(S.sebConfigGenerator.generate({ examId: t.examId, settings: session.policy_snapshot, startUrl })), contentType: 'application/xml', headers: { 'content-disposition': `attachment; filename="exam-${t.examId}.seb.plist"` } };
  });
  add('POST', '/v1/sessions/:id/identity/photo', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => { const s = await cand(x, x.params.id); return S.photoReview.submit(await loadSession(ctx, s.id), x.body.evidenceId, { docHash: x.body.docHash }); });
  add('POST', '/v1/sessions/:id/identity/manual', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => S.manualFallback.request(x.principal, x.params.id, x.body));
  add('POST', '/v1/sessions/:id/identity/:checkId/appeal', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => S.identityAppeal.submit(x.principal, x.params.id, x.params.checkId, x.body.grounds));
  add('POST', '/v1/sessions/:id/stepup/verify', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => { const s = await cand(x, x.params.id); return S.stepUp.verify(s.id, x.body.challengeId, x.body.code); });
  add('POST', '/v1/sessions/:id/pairing', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => { const s = await cand(x, x.params.id); return S.pairing.create(await loadSession(ctx, s.id), x.body.role); });
  add('POST', '/v1/pair/redeem', { auth: 'pairing_token', rate: 'signalling' }, async (x) => S.b7PairingSecurity.guard(x.ip, () => S.pairing.redeem(x.body.token, { label: x.body.label, traits: x.body.traits || {} })));
  add('POST', '/v1/sessions/:id/start', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => S.sessionStart.start(x.principal, x.params.id, { traits: x.body.traits || {}, label: x.body.label }));
  add('POST', '/v1/sessions/:id/resume', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => S.recovery.resume(x.principal, x.params.id, { traits: x.body.traits || {} }));
  // pre-start evidence (identity image) authenticates with the candidate's portal token; in-exam evidence uses the session token (below)
  add('POST', '/v1/sessions/:id/evidence', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => { const s = await cand(x, x.params.id); const session = await loadSession(ctx, s.id); if (!['waiting', 'admitted'].includes(session.state) || x.body.kind !== 'identity_image') throw conflict('Pre-start uploads are limited to identity images', 'bad_state'); return S.evidenceRegistry.begin(session, x.body); });
  add('PUT', '/v1/sessions/:id/evidence/:eid', { auth: 'jwt', self: true, candidateOnly: true, binary: true, bodyLimit: 9 * 1024 * 1024, rate: 'evidence' }, async (x) => { const s = await cand(x, x.params.id); await S.b5UploadLimits.check({ evidenceId: x.params.eid, bytes: x.raw.length, contentType: x.headers['content-type'] }); const rel = S.b5ResourceLimits.acquire('evidence-upload'); try { return await S.uploads.appendChunk(await loadSession(ctx, s.id), x.params.eid, Number(x.query.offset), x.raw); } finally { rel(); } });
  add('POST', '/v1/sessions/:id/evidence/:eid/seal', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => { const s = await cand(x, x.params.id); return S.uploads.seal(await loadSession(ctx, s.id), x.params.eid); });

  // ───────────── candidate: during the exam (session token + signed requests) ─────────────
  add('POST', '/v1/live/heartbeat', { auth: 'session', action: 'heartbeat' }, async (x) => {
    const r = await S.heartbeat.beat(x.session, x.body);
    if (x.body && x.body.kiosk) r.kiosk = await S.kioskHeartbeat.observe(x.session, x.body.kiosk);
    await S.duplicateSessions.check(x.session, { deviceId: x.claims.did, ip: x.ip });
    await S.riskChecks.run(x.session, { traits: x.body.traits, clientTime: x.body.clientTime });
    const expired = await S.timer.expireIfDue(x.session.id);
    const fresh = await loadSession(ctx, x.session.id);
    return { ...r, state: fresh.state, expired, newWarnings: (await S.warnings.pending(x.session.id)).length, sampling: S.sampling.plan(fresh, { uplinkKbps: x.body.uplinkKbps }) };
  });
  add('POST', '/v1/live/events', { auth: 'session', action: 'send_events', allowCompanion: true, rate: 'session' }, async (x) => S.eventIngest.ingest(x.session, x.body.events));
  add('POST', '/v1/live/streams/:kind', { auth: 'session', action: 'send_events', allowCompanion: true }, async (x) => {
    if (x.device.role !== 'primary' && !(x.device.role === 'secondary_camera' && x.params.kind === 'secondary_cam')) throw forbidden('A companion device may only report the secondary camera stream', 'device_role');
    return S.streams.report(x.session, x.params.kind, x.body);
  });
  add('GET', '/v1/live/timer', { auth: 'session', action: 'heartbeat' }, async (x) => S.timer.status(x.session.id));
  add('GET', '/v1/live/questions', { auth: 'session', action: 'read_questions' }, async (x) => ({ questions: (await ctx.db.query('SELECT question_ref, position FROM portal_exam_questions WHERE exam_id=$1 ORDER BY position', [x.session.exam_id])).rows }));
  add('PUT', '/v1/live/answers', { auth: 'session', action: 'save_answer' }, async (x) => S.autosave.save(x.session, x.body));
  add('POST', '/v1/live/answers/reconcile', { auth: 'session', action: 'send_events' }, async (x) => S.reconciliation.diff(x.session, x.body.revisions));
  add('POST', '/v1/live/submit', { idempotent: true, auth: 'session', action: 'submit' }, async (x) => S.submission.finalize(x.session.id, 'candidate'));
  add('POST', '/v1/live/camera-restore', { auth: 'session', action: 'send_events' }, async (x) => S.cameraRecovery.restore(x.session, x.body));
  add('POST', '/v1/live/pause-request', { auth: 'session', action: 'send_events' }, async (x) => {
    const s = x.session; const rule = S.pauseRules.evaluate(s, x.body.kind || 'technical');
    if (!rule.allowed) throw conflict(`A pause is not available: ${rule.reason}`, rule.reason);
    return S.pauseRequests.request({ roles: ['candidate'], studentRef: s.student_ref, inst: s.institution_id, userRef: s.student_ref }, s.id, x.body);
  });
  add('GET', '/v1/live/warnings', { auth: 'session', action: 'heartbeat' }, async (x) => ({ warnings: (await S.warnings.pending(x.session.id)).map((w) => S.accessibleAlerts.format(w)) }));
  add('POST', '/v1/live/warnings/:wid/ack', { auth: 'session', action: 'heartbeat' }, async (x) => S.warnings.acknowledge(x.session.id, x.params.wid));
  add('POST', '/v1/live/evidence', { auth: 'session', action: 'upload_evidence', allowCompanion: true }, async (x) => S.evidenceRegistry.begin(x.session, x.body));
  add('GET', '/v1/live/evidence/:eid/status', { auth: 'session', action: 'upload_evidence', allowCompanion: true }, async (x) => S.uploads.status(x.params.eid));
  add('PUT', '/v1/live/evidence/:eid', { auth: 'session', action: 'upload_evidence', allowCompanion: true, binary: true, bodyLimit: 9 * 1024 * 1024, rate: 'evidence' }, async (x) => { await S.b5UploadLimits.check({ evidenceId: x.params.eid, bytes: x.raw.length, contentType: x.headers['content-type'] }); const rel = S.b5ResourceLimits.acquire('evidence-upload'); try { return await S.uploads.appendChunk(x.session, x.params.eid, Number(x.query.offset), x.raw); } finally { rel(); } });
  add('POST', '/v1/live/evidence/:eid/seal', { auth: 'session', action: 'upload_evidence', allowCompanion: true }, async (x) => S.uploads.seal(x.session, x.params.eid));
  add('GET', '/v1/live/pairing/qr', { auth: 'session', action: 'upload_evidence' }, async (x) => S.pairing.create(x.session, 'secondary_camera'));

  // ───────────── staff: live invigilation ─────────────
  add('GET', '/v1/exams/:examId/board', { auth: 'jwt', perm: 'live.board.view' }, async (x) => S.statusBoard.forExam(x.principal, x.params.examId));
  add('GET', '/v1/exams/:examId/dashboard', { auth: 'jwt', perm: 'live.board.view' }, async (x) => S.dashboard.summary(x.principal, x.params.examId));
  add('GET', '/v1/exams/:examId/queue', { auth: 'jwt', perm: 'queue.view' }, async (x) => S.riskQueue.forExam(x.principal, x.params.examId));
  add('GET', '/v1/sessions/:id', { auth: 'jwt', perm: 'session.view' }, async (x) => S.candidateView.view(x.principal, x.params.id));
  add('GET', '/v1/sessions/:id/timeline', { auth: 'jwt', perm: 'session.view' }, async (x) => S.timeline.build(x.principal, x.params.id));
  add('POST', '/v1/sessions/:id/assign', { auth: 'jwt', perm: 'assignment.manage' }, async (x) => S.assignment.assign(x.principal, x.params.id, x.body.invigilator, x.body));
  add('POST', '/v1/exams/:examId/auto-assign', { auth: 'jwt', perm: 'assignment.manage' }, async (x) => S.workload.autoAssign(x.principal, x.params.examId, x.body.invigilators));
  add('POST', '/v1/handover', { auth: 'jwt', perm: 'handover.manage' }, async (x) => S.handover.transfer(x.principal, x.body));
  add('GET', '/v1/message-templates', { auth: 'jwt', anyRole: true }, async () => ({ templates: S.messaging.templates() }));
  add('POST', '/v1/sessions/:id/message', { auth: 'jwt', perm: 'session.message' }, async (x) => S.messaging.send(x.principal, x.params.id, x.body));
  add('POST', '/v1/sessions/:id/lock', { auth: 'jwt', perm: 'session.lock' }, async (x) => S.sessionLock.lock(x.principal, x.params.id, x.body.reason));
  add('POST', '/v1/sessions/:id/staff-resume', { auth: 'jwt', perm: 'session.resume' }, async (x) => S.controlledResume.resume(x.principal, x.params.id, x.body.reason));
  add('POST', '/v1/sessions/:id/terminate', { auth: 'jwt', perm: 'session.terminate' }, async (x) => S.sessionLock.terminate(x.principal, x.params.id, x.body.reason));
  add('POST', '/v1/sessions/:id/exit-permit', { auth: 'jwt', perm: 'session.lock' }, async (x) => S.secureExit.issuePermit(x.principal, x.params.id, x.body.reason));
  add('POST', '/v1/sessions/:id/device-replace', { auth: 'jwt', perm: 'session.resume' }, async (x) => S.deviceBinding.replace(x.principal, x.params.id, x.body.traits || {}, x.body.reason));
  add('POST', '/v1/sessions/:id/notes', { auth: 'jwt', perm: 'note.write' }, async (x) => S.notes.add(x.principal, x.params.id, x.body));
  add('GET', '/v1/sessions/:id/notes', { auth: 'jwt', perm: 'session.view' }, async (x) => ({ notes: await S.notes.list(x.principal, x.params.id) }));
  add('POST', '/v1/sessions/:id/bookmarks', { auth: 'jwt', perm: 'bookmark.write' }, async (x) => S.bookmarks.add(x.principal, x.params.id, x.body));
  add('POST', '/v1/sessions/:id/stepup/issue', { auth: 'jwt', perm: 'identity.review' }, async (x) => S.stepUp.issue(x.principal, x.params.id));
  add('POST', '/v1/sessions/:id/identity/:checkId/decide', { auth: 'jwt', perm: 'identity.review' }, async (x) => S.identityStatus.decide(x.principal, x.params.id, x.params.checkId, x.body));
  add('POST', '/v1/sessions/:id/identity/:checkId/manual-complete', { auth: 'jwt', perm: 'identity.override' }, async (x) => S.manualFallback.complete(x.principal, x.params.id, x.params.checkId, x.body));
  add('POST', '/v1/sessions/:id/identity/:checkId/appeal-decision', { auth: 'jwt', perm: 'identity.review' }, async (x) => S.identityAppeal.decide(x.principal, x.params.id, x.params.checkId, x.body));
  add('GET', '/v1/exams/:examId/identity-queue', { auth: 'jwt', perm: 'identity.review' }, async (x) => ({ items: await S.photoReview.queue(x.principal, x.params.examId) }));
  add('POST', '/v1/pause-requests/:rid/decide', { auth: 'jwt', perm: 'pause.decide' }, async (x) => S.pauseRequests.decide(x.principal, x.params.rid, x.body));
  add('POST', '/v1/alerts/:aid/dispose', { auth: 'jwt', perm: 'alert.review' }, async (x) => S.alertReview.dispose(x.principal, x.params.aid, x.body));
  add('GET', '/v1/alerts/:aid/explain', { auth: 'jwt', perm: 'alert.review' }, async (x) => S.explain.forAlert(x.params.aid));
  add('POST', '/v1/sessions/:id/escalate', { auth: 'jwt', perm: 'incident.open' }, async (x) => S.escalationRouting.escalate(x.principal, x.params.id, x.body));
  add('GET', '/v1/sessions/:id/oversight/:user', { auth: 'jwt', perm: 'oversight.view' }, async (x) => S.oversight.actionsBy(x.principal, x.params.user, { sinceMs: Number(x.query.since || 0) }));

  // ───────────── evidence ─────────────
  add('POST', '/v1/evidence/:eid/credential', { auth: 'jwt', perm: 'evidence.view' }, async (x) => {
    const ev = await S.evidenceRegistry.get(x.params.eid);
    await S.rbac.authorize(x.principal, ev.kind === 'identity_image' ? 'identity.review' : 'evidence.view', { sessionId: ev.session_id });
    return S.mediaCredentials.issue(x.principal, { resource: `evidence:${ev.id}`, action: 'view', ttlSec: 60 });
  });
  add('GET', '/v1/evidence/:eid', { auth: 'jwt', perm: 'evidence.view' }, async (x) => {
    S.mediaCredentials.verify(x.query.cred, { resource: `evidence:${x.params.eid}`, action: 'view', userRef: x.principal.userRef });
    const r = await S.evidenceAccess.read(x.principal, x.params.eid, { purpose: x.query.purpose, action: 'view', ip: x.ip });
    return { raw: r.bytes, contentType: r.mime, headers: { 'x-content-sha256': r.sha256, 'content-disposition': 'inline' } };
  });
  add('POST', '/v1/sessions/:id/evidence-export', { auth: 'jwt', perm: 'evidence.export' }, async (x) => S.evidenceExport.manifest(x.principal, x.params.id, x.body));
  add('GET', '/v1/evidence/:eid/access-log', { auth: 'jwt', perm: 'audit.view' }, async (x) => ({ log: await S.evidenceAudit.forEvidence(x.params.eid) }));
  add('POST', '/v1/legal-holds', { auth: 'jwt', perm: 'legalhold.manage' }, async (x) => S.legalHold.place(x.principal, x.body));
  add('POST', '/v1/legal-holds/:hid/release', { auth: 'jwt', perm: 'legalhold.manage' }, async (x) => S.legalHold.release(x.principal, x.params.hid, x.body.reason));

  // ───────────── incidents ─────────────
  add('POST', '/v1/incidents', { auth: 'jwt', perm: 'incident.open' }, async (x) => S.caseCreation.create(x.principal, x.body));
  add('POST', '/v1/incidents/:iid/assign', { auth: 'jwt', perm: 'incident.manage' }, async (x) => S.caseAssignment.assign(x.principal, x.params.iid, x.body.assignee));
  add('POST', '/v1/incidents/:iid/link', { auth: 'jwt', perm: 'incident.open' }, async (x) => S.caseLinkage.link(x.principal, x.params.iid, x.body));
  add('POST', '/v1/incidents/:iid/request-explanation', { auth: 'jwt', perm: 'incident.manage' }, async (x) => S.candidateExplanation.request(x.principal, x.params.iid, x.body));
  add('POST', '/v1/incidents/:iid/explanation', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => S.candidateExplanation.submit(x.principal, x.params.iid, x.body));
  add('POST', '/v1/incidents/:iid/finding', { auth: 'jwt', perm: 'incident.review' }, async (x) => S.findings.record(x.principal, x.params.iid, x.body));
  add('POST', '/v1/incidents/:iid/escalate', { auth: 'jwt', perm: 'escalation.manage' }, async (x) => S.escalation.escalate(x.principal, x.params.iid, x.body));
  add('POST', '/v1/incidents/:iid/decision', { auth: 'jwt', perm: 'escalation.manage' }, async (x) => S.decisions.record(x.principal, x.params.iid, x.body));
  add('POST', '/v1/incidents/:iid/appeal', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => S.appeals.submit(x.principal, x.params.iid, x.body.grounds));
  add('POST', '/v1/incidents/:iid/appeal-decision', { auth: 'jwt', perm: 'appeal.manage' }, async (x) => S.appeals.decide(x.principal, x.params.iid, x.body));
  add('GET', '/v1/incidents/:iid/history', { auth: 'jwt', perm: 'incident.manage' }, async (x) => ({ history: await S.caseAudit.history(x.params.iid) }));

  // ───────────── administration ─────────────
  add('PUT', '/v1/policies', { auth: 'jwt', perm: 'policy.edit' }, async (x) => S.configManagement.upsert(x.principal, x.body));
  add('GET', '/v1/policies/:pid/history', { auth: 'jwt', perm: 'policy.view' }, async (x) => ({ versions: await S.configManagement.history(x.params.pid) }));
  add('POST', '/v1/seb-keys', { auth: 'jwt', perm: 'seb.manage' }, async (x) => S.configIntegrity.register(x.principal, x.body));
  add('POST', '/v1/accommodations', { auth: 'jwt', perm: 'accommodation.manage' }, async (x) => S.accommodations.request(x.principal, x.body));
  add('POST', '/v1/accommodations/:aid/approve', { auth: 'jwt', perm: 'accommodation.approve' }, async (x) => S.accommodations.approve(x.principal, x.params.aid));
  add('POST', '/v1/exams/:examId/emergency', { auth: 'jwt', perm: 'emergency.manage' }, async (x) => S.emergency.declare(x.principal, x.params.examId, x.body.reason));
  add('POST', '/v1/exams/:examId/emergency/resolve', { auth: 'jwt', perm: 'emergency.manage' }, async (x) => S.emergency.resolve(x.principal, x.params.examId, x.body.note));
  add('POST', '/v1/sessions/:id/extension', { auth: 'jwt', perm: 'extension.manage' }, async (x) => S.extension.apply(x.principal, x.params.id, x.body));
  add('GET', '/v1/health', { auth: 'jwt', perm: 'health.view' }, async () => ({ services: await S.health.snapshot(), ops: await S.opsAlerts.open() }));
  add('POST', '/v1/admin/selfcheck', { auth: 'jwt', perm: 'ops.manage' }, async () => S.health.selfCheck());
  add('GET', '/v1/audit/verify', { auth: 'jwt', perm: 'audit.view' }, async () => S.auditLog.verify());
  add('GET', '/v1/audit', { auth: 'jwt', perm: 'audit.view' }, async (x) => ({ entries: await S.auditLog.query({ targetType: x.query.type, targetId: x.query.id }) }));
  add('POST', '/v1/privacy-requests', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => S.privacyRequests.open(x.principal, x.body));
  add('POST', '/v1/privacy-requests/:rid/handle', { auth: 'jwt', perm: 'privacy.manage' }, async (x) => S.privacyRequests.handle(x.principal, x.params.rid, x.body));

  // ───────────── lockdown policy reports (PRO-SEB-007..014, 018)
  const LOCKDOWN = { url: 'urlAllowlist', navigation: 'navigationRestrictions', clipboard: 'clipboardPolicy', print: 'printingRestrictions', transfer: 'transferPolicy', apps: 'prohibitedApps', capture: 'screenCaptureControls', vm: 'vmPolicy' };
  add('POST', '/v1/live/lockdown/:kind', { auth: 'session', action: 'send_events', rate: 'session' }, async (x) => {
    const key = LOCKDOWN[x.params.kind];
    if (!key) throw badRequest(`kind must be one of ${Object.keys(LOCKDOWN).join(', ')}`);
    if (x.device.role !== 'primary') throw forbidden('Only the primary device reports lockdown activity', 'device_role');
    return S[key].evaluate(x.session, x.body || {});
  });
  add('GET', '/v1/live/lockdown/instructions', { auth: 'session', action: 'read_questions' }, async (x) => S.deviceInstructions.forPolicy(pj(x.session.policy_snapshot), x.query.os || 'windows'));

  // ───────────── device, audio, screen and companion reports (batch 2)
  const primaryOnly = (x) => { if (x.device.role !== 'primary') throw forbidden('Only the primary device may send this report', 'device_role'); };
  add('POST', '/v1/live/camera-check', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.webcamPreflight.check(x.session, x.body); });
  add('POST', '/v1/live/camera-select', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.cameraSelection.select(x.session, x.body); });
  add('POST', '/v1/live/mic-check', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.micPreflight.check(x.session, x.body); });
  add('POST', '/v1/live/audio/speech', { auth: 'session', action: 'send_events', rate: 'session' }, async (x) => { primaryOnly(x); return S.speechActivity.report(x.session, x.body); });
  add('POST', '/v1/live/audio/speakers', { auth: 'session', action: 'send_events', rate: 'session' }, async (x) => { primaryOnly(x); return S.multipleSpeakers.report(x.session, x.body); });
  add('POST', '/v1/live/screen/consent', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.screenConsent.grant(x.session, x.body); });
  add('POST', '/v1/live/screen/displays', { auth: 'session', action: 'send_events', rate: 'session' }, async (x) => { primaryOnly(x); return { awareness: await S.multiDisplay.report(x.session, x.body), changes: await S.displayChanges.report(x.session, x.body) }; });
  add('POST', '/v1/live/screen/surface', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.approvedSurfaces.report(x.session, x.body); });
  add('POST', '/v1/live/assistive/declare', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.assistiveTech.declare(x.session, x.body); });
  add('POST', '/v1/live/companion/capability', { auth: 'session', action: 'send_events', allowCompanion: true }, async (x) => S.companionCapability.check(x.session, x.device.id, x.body));
  add('POST', '/v1/live/companion/confirm', { auth: 'session', action: 'send_events', allowCompanion: true }, async (x) => { primaryOnly(x); return S.deviceOwnership.confirm(x.session, x.body.deviceId, x.body); });
  add('POST', '/v1/live/companion/reconnect', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.cameraReconnection.begin(x.session); });
  add('POST', '/v1/sessions/:id/device-countersign', { auth: 'jwt', perm: 'session.view' }, async (x) => S.deviceOwnership.countersign(x.principal, x.params.id, x.body.deviceId));
  add('GET', '/v1/exams/:examId/camera-dashboard', { auth: 'jwt', perm: 'live.board.view' }, async (x) => S.multiCameraDashboard.forExam(x.principal, x.params.examId));
  add('POST', '/v1/sessions/:id/identity/id-card', { auth: 'jwt', perm: 'identity.review' }, async (x) => S.studentIdVerification.verify(x.principal, x.params.id, x.body.checkId, x.body));
  add('POST', '/v1/sessions/:id/identity/live-request', { auth: 'jwt', perm: 'identity.review' }, async (x) => S.liveIdentityCheck.request(x.principal, x.params.id));
  add('GET', '/v1/exams/:examId/identity/live-pending', { auth: 'jwt', perm: 'identity.review' }, async (x) => ({ pending: await S.liveIdentityCheck.pending(x.principal, x.params.examId) }));
  add('POST', '/v1/sessions/:id/identity/alternative', { auth: 'jwt', perm: 'identity.review' }, async (x) => S.alternativeIdentity.open(x.principal, x.params.id));
  add('POST', '/v1/sessions/:id/identity/alternative/complete', { auth: 'jwt', perm: 'identity.review' }, async (x) => S.alternativeIdentity.complete(x.principal, x.params.id, x.body));
  add('POST', '/v1/sessions/:id/attendance', { auth: 'jwt', perm: 'identity.review' }, async (x) => S.alternativeRoute.confirmAttendance(x.principal, x.params.id, x.body));
  add('GET', '/v1/sessions/:id/audio-exemption', { auth: 'jwt', perm: 'session.view' }, async (x) => { await S.rbac.authorize(x.principal, 'session.view', { sessionId: x.params.id }); return S.audioExceptions.status(x.params.id); });

  // ───────────── administration, alignment and integration (batch 2)
  add('POST', '/v1/policies/preview', { auth: 'jwt', perm: 'policy.edit' }, async (x) => S.policyEditor.preview(x.principal, x.body));
  add('GET', '/v1/policy-templates', { auth: 'jwt', perm: 'policy.view' }, async (x) => ({ templates: await S.examTemplates.list(x.principal) }));
  add('POST', '/v1/policy-templates', { auth: 'jwt', perm: 'policy.edit' }, async (x) => S.examTemplates.save(x.principal, x.body));
  add('POST', '/v1/policy-templates/:tid/apply', { auth: 'jwt', perm: 'policy.edit' }, async (x) => S.examTemplates.apply(x.principal, x.params.tid, x.body));
  add('DELETE', '/v1/policy-templates/:tid', { auth: 'jwt', perm: 'policy.edit' }, async (x) => S.examTemplates.retire(x.principal, x.params.tid));
  add('GET', '/v1/reports/device-compatibility', { auth: 'jwt', perm: 'report.view' }, async (x) => S.deviceCompatibility.report(x.principal, { examId: x.query.examId || null, sinceMs: Number(x.query.since || 0) }));
  add('GET', '/v1/privacy/kenya-dpa', { auth: 'jwt', perm: 'privacy.manage' }, async (x) => S.kenyaDpa.assess(x.principal));
  add('GET', '/v1/admin/postgres', { auth: 'jwt', perm: 'ops.manage' }, async () => S.postgresStatus.status());
  add('GET', '/v1/admin/production-readiness', { auth: 'jwt', perm: 'ops.manage' }, async () => S.readinessGate.evaluate());
  add('GET', '/v1/integration/contract', { auth: 'jwt', perm: 'portal.sync' }, async () => S.lmsContract.openapi(R, { baseUrl: ctx.config.publicBaseUrl }));

  // ───────────── reports, privacy governance, operations (batch additions) ─────────────
  add('GET', '/v1/reports/:name', { auth: 'jwt', perm: 'report.view' }, async (x) => {
    const m = { sessions: 'sessionAnalytics', alerts: 'alertAnalytics', workload: 'workloadReports', storage: 'storageAnalytics', connectivity: 'connectivityAnalytics', sla: 'slaMonitoring', cost: 'costMonitoring', ai: 'modelEvaluation' }[x.params.name];
    if (!m) throw badRequest('unknown report');
    return S[m].report(x.principal, { examId: x.query.examId || null, sinceMs: Number(x.query.since || 0), pricePerGbMonth: Number(x.query.pricePerGbMonth || 0), pricePerGbIngress: Number(x.query.pricePerGbIngress || 0), pricePerThousandInferences: Number(x.query.pricePerThousandInferences || 0), pricePerGbExternalMedia: Number(x.query.pricePerGbExternalMedia || 0), externalMediaGbByExam: (() => { try { return JSON.parse(x.query.externalMediaGbByExam || '{}'); } catch { return {}; } })() });
  });
  add('GET', '/v1/reports/:name/export.csv', { auth: 'jwt', perm: 'report.view' }, async (x) => {
    const r = await S.reportExport.csv(x.principal, x.params.name, { examId: x.query.examId || null }, { identified: x.query.identified === '1' });
    return { raw: Buffer.from(r.csv), contentType: 'text/csv; charset=utf-8', headers: { 'content-disposition': `attachment; filename="${r.filename}"` } };
  });
  add('POST', '/v1/audit/report', { auth: 'jwt', perm: 'audit.view' }, async (x) => S.auditReports.generate(x.principal, x.body));
  add('GET', '/v1/audit/changes', { auth: 'jwt', perm: 'audit.view' }, async (x) => ({ changes: await S.changeHistory.list(x.principal, { sinceMs: Number(x.query.since || 0), actor: x.query.actor || null }) }));
  add('GET', '/v1/admin/architecture', { auth: 'jwt', perm: 'config.manage' }, async () => S.architecture.describe());
  add('GET', '/v1/admin/integration-health', { auth: 'jwt', perm: 'health.view' }, async () => S.integrationHealth.snapshot());
  add('GET', '/v1/admin/outbox/report', { auth: 'jwt', perm: 'ops.manage' }, async () => S.eventReconciliation.report());
  add('POST', '/v1/admin/outbox/requeue-dead', { auth: 'jwt', perm: 'ops.manage' }, async (x) => S.eventReconciliation.requeueDead(x.principal));
  add('GET', '/v1/admin/storage/check', { auth: 'jwt', perm: 'ops.manage' }, async () => S.storageReconciliation.check());
  add('POST', '/v1/admin/compare-exams', { auth: 'jwt', perm: 'policy.view' }, async (x) => ({ differences: await S.configComparison.compareExams(x.principal.inst, x.body.examA, x.body.examB) }));
  add('GET', '/v1/admin/rollout', { auth: 'jwt', perm: 'rollout.manage' }, async (x) => ({ flags: await S.rollout.list(x.principal.inst) }));
  add('PUT', '/v1/admin/rollout/:feature', { auth: 'jwt', perm: 'rollout.manage' }, async (x) => S.rollout.set(x.principal, x.params.feature, x.body));
  add('POST', '/v1/privacy/pia', { auth: 'jwt', perm: 'privacy.manage' }, async (x) => S.pia.prepare(x.principal, x.body));
  add('POST', '/v1/privacy/pia/:id/approve', { auth: 'jwt', perm: 'privacy.manage' }, async (x) => S.pia.approve(x.principal, x.params.id));
  add('POST', '/v1/security/incidents', { auth: 'jwt', perm: 'ops.manage' }, async (x) => S.breachResponse.report(x.principal, x.body));
  add('GET', '/v1/security/incidents', { auth: 'jwt', perm: 'ops.manage' }, async (x) => ({ incidents: await S.breachResponse.open(x.principal) }));
  add('POST', '/v1/security/incidents/:id/advance', { auth: 'jwt', perm: 'ops.manage' }, async (x) => S.breachResponse.advance(x.principal, x.params.id, x.body.status, x.body.note));
  add('POST', '/v1/security/incidents/:id/contain', { auth: 'jwt', perm: 'ops.manage' }, async (x) => S.breachResponse.contain(x.principal, x.params.id, x.body));
  add('GET', '/v1/sessions/:id/support-view', { auth: 'jwt', perm: 'session.view.limited' }, async (x) => S.technicalAssistance.view(x.principal, x.params.id));
  add('POST', '/v1/sessions/:id/support-ticket', { auth: 'jwt', perm: 'ticket.create' }, async (x) => S.technicalAssistance.openTicket(x.principal, x.params.id, x.body.summary));
  add('GET', '/v1/sessions/:id/alert-timeline', { auth: 'jwt', perm: 'session.view' }, async (x) => ({ items: await S.alertTimeline.build(x.principal, x.params.id) }));
  add('GET', '/v1/sessions/:id/camera-health', { auth: 'jwt', perm: 'session.view' }, async (x) => S.cameraHealthTimeline.build(x.principal, x.params.id));
  add('GET', '/v1/sessions/:id/devices', { auth: 'jwt', perm: 'session.view' }, async (x) => S.deviceAudit.forSession(x.principal, x.params.id));
  add('GET', '/v1/sessions/:id/ai-audit', { auth: 'jwt', perm: 'session.view' }, async (x) => S.aiAudit.forSession(x.principal, x.params.id));
  add('GET', '/v1/sessions/:id/fairness', { auth: 'jwt', perm: 'alert.review' }, async (x) => ({ context: await S.fairnessReview.context(x.params.id), reviews: await S.fairnessReview.forSession(x.params.id) }));
  add('POST', '/v1/sessions/:id/fairness', { auth: 'jwt', perm: 'alert.review' }, async (x) => S.fairnessReview.record(x.principal, { ...x.body, sessionId: x.params.id }));
  add('GET', '/v1/sessions/:id/data-usage', { auth: 'jwt', anyRole: true }, async (x) => S.dataUsage.forSession(x.principal, x.params.id));
  add('GET', '/v1/exams/:examId/live-health', { auth: 'jwt', perm: 'live.board.view' }, async (x) => S.liveHealth.forExam(x.principal, x.params.examId));
  add('GET', '/v1/instructions', { auth: 'public' }, async (x) => S.languageSupport.instructions(x.query.locale || 'en'));

  // ───────────── batch 3: live media signalling, detectors, second-camera workflows, recording ─────────────
  const PUBLISHER = { primary_cam: 'liveWebcam', screen: 'liveScreen', mic: 'liveAudio', secondary_cam: 'secondaryCamera' };
  const publisher = (x) => { const k = PUBLISHER[x.params.kind]; if (!k) throw badRequest(`kind must be one of ${Object.keys(PUBLISHER).join(', ')}`); return S[k]; };
  add('POST', '/v1/live/media/:kind/open', { auth: 'session', action: 'send_events', allowCompanion: true, rate: 'session' }, async (x) => { await S.b6MediaCapacity.admitRoom(x.session.id, x.params.kind); await S.b6ReconnectBackoff.admitReconnect(x.session.id, x.params.kind); return publisher(x).open(x.session, x.device); });
  add('GET', '/v1/live/media/:kind/signals', { auth: 'session', action: 'send_events', allowCompanion: true }, async (x) => publisher(x).poll(x.session, x.device));
  add('POST', '/v1/live/media/:kind/signals', { auth: 'session', action: 'send_events', allowCompanion: true, rate: 'session' }, async (x) => publisher(x).answer(x.session, x.device, x.body));
  add('GET', '/v1/live/clock', { auth: 'session', action: 'heartbeat', allowCompanion: true }, async () => ({ serverTime: ctx.clock.now() }));
  add('POST', '/v1/live/clock-sync', { auth: 'session', action: 'send_events', allowCompanion: true }, async (x) => S.streamSync.recordOffset(x.session, x.device.id, x.body.samples));
  add('POST', '/v1/live/ai/capabilities', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.onDevice.negotiate(x.session, x.body); });
  add('POST', '/v1/live/ai/face', { auth: 'session', action: 'send_events', rate: 'session' }, async (x) => {
    primaryOnly(x); const out = {};
    if (x.body.present !== undefined) out.presence = await S.facePresenceModel.report(x.session, x.body);
    if (x.body.faces !== undefined) out.count = await S.multipleFaceIndicator.report(x.session, x.body);
    if (!Object.keys(out).length) throw badRequest('send present and/or faces');
    return out;
  });
  add('POST', '/v1/live/ai/head-pose', { auth: 'session', action: 'send_events', rate: 'session' }, async (x) => { primaryOnly(x); return S.headPose.report(x.session, x.body); });
  add('POST', '/v1/live/ai/obstruction', { auth: 'session', action: 'send_events', rate: 'session' }, async (x) => { primaryOnly(x); return S.obstructionModel.observe(x.session, x.body); });
  add('POST', '/v1/live/ai/audio-frames', { auth: 'session', action: 'send_events', rate: 'session' }, async (x) => { primaryOnly(x); return S.audioActivityModel.observe(x.session, x.body); });
  add('POST', '/v1/live/ai/jobs', { auth: 'session', action: 'send_events', rate: 'session' }, async (x) => { primaryOnly(x); return S.aiIsolation.enqueue(x.session, x.body.detector, x.body.payload); });
  add('POST', '/v1/live/camera-preview', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.candidatePreview.confirm(x.session, x.body); });
  add('POST', '/v1/live/camera-recover', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.previewRecovery.recover(x.session, x.body); });
  add('POST', '/v1/live/usb-camera', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.usbCamera.register(x.session, x.body); });
  add('POST', '/v1/live/companion/phone-check', { auth: 'session', action: 'send_events', allowCompanion: true }, async (x) => S.smartphoneCamera.prepare(x.session, x.device.id, { ...x.body, userAgent: x.headers['user-agent'] || '' }));
  add('POST', '/v1/live/companion/status', { auth: 'session', action: 'send_events', allowCompanion: true, rate: 'session' }, async (x) => S.smartphoneCamera.telemetry(x.session, x.device.id, x.body));
  add('POST', '/v1/live/companion/placement', { auth: 'session', action: 'send_events' }, async (x) => { primaryOnly(x); return S.placementPreview.candidateConfirm(x.session, x.body); });
  add('GET', '/v1/live/secondary-camera', { auth: 'session', action: 'send_events', allowCompanion: true }, async (x) => S.secondaryCamera.status(x.session));
  add('GET', '/v1/live/audio/disclosure', { auth: 'session', action: 'read_questions' }, async (x) => ({ disclosure: S.audioMonitoring.disclosure(x.session) }));
  add('POST', '/v1/live/screen/segments', { auth: 'session', action: 'upload_evidence' }, async (x) => { primaryOnly(x); return S.screenRecording.registerSegment(x.session, x.body); });

  const JOIN = { primary_cam: (p, s, u) => S.liveWebcam.join(p, s, u), secondary_cam: (p, s, u) => S.secondaryView.open(p, s, u), screen: (p, s, u) => S.liveScreen.join(p, s, u), mic: (p, s, u) => S.liveAudio.join(p, s, u) };
  add('POST', '/v1/sessions/:id/media/:kind/join', { auth: 'jwt', perm: 'live.media.view' }, async (x) => { const j = JOIN[x.params.kind]; if (!j) throw badRequest('unknown feed kind'); return j(x.principal, await sess2(x), x.body.purpose); });
  add('POST', '/v1/sessions/:id/media-bundle', { auth: 'jwt', perm: 'live.media.view' }, async (x) => S.screenView.open(x.principal, await sess2(x), x.body.purpose));
  add('GET', '/v1/media/rooms/:rid/signals', { auth: 'jwt', perm: 'live.media.view' }, async (x) => mediaFor(ctx).viewerPoll(x.principal, x.params.rid, x.query.viewerId, x.query.cred));
  add('POST', '/v1/media/rooms/:rid/signals', { auth: 'jwt', perm: 'live.media.view', rate: 'signalling' }, async (x) => mediaFor(ctx).viewerSend(x.principal, x.params.rid, x.body.viewerId, x.body.credential, x.body));
  add('POST', '/v1/media/rooms/:rid/refresh', { auth: 'jwt', perm: 'live.media.view' }, async (x) => mediaFor(ctx).refresh(x.principal, x.params.rid, x.body.viewerId));
  add('POST', '/v1/media/rooms/:rid/leave', { auth: 'jwt', perm: 'live.media.view' }, async (x) => mediaFor(ctx).viewerLeave(x.principal, x.params.rid, x.body.viewerId));
  add('GET', '/v1/exams/:examId/camera-wall', { auth: 'jwt', perm: 'live.media.view' }, async (x) => S.cameraWall.forExam(x.principal, x.params.examId, { columns: x.query.columns, maxTiles: x.query.maxTiles }));
  add('GET', '/v1/sessions/:id/secondary-camera', { auth: 'jwt', perm: 'session.view' }, async (x) => { await S.rbac.authorize(x.principal, 'session.view', { sessionId: x.params.id }); return S.secondaryCamera.status(await loadSession(ctx, x.params.id)); });
  add('POST', '/v1/sessions/:id/placement-confirm', { auth: 'jwt', perm: 'camera.confirm' }, async (x) => S.placementPreview.invigilatorConfirm(x.principal, x.params.id, x.body));
  add('GET', '/v1/sessions/:id/face-presence', { auth: 'jwt', perm: 'session.view' }, async (x) => { await S.rbac.authorize(x.principal, 'session.view', { sessionId: x.params.id }); return S.facePresence.summary(x.params.id); });
  add('GET', '/v1/sessions/:id/screen-recording', { auth: 'jwt', perm: 'evidence.view' }, async (x) => S.screenRecording.manifest(x.principal, x.params.id));
  add('GET', '/v1/sessions/:id/audio-retention', { auth: 'jwt', perm: 'evidence.view' }, async (x) => { await S.rbac.authorize(x.principal, 'evidence.view', { sessionId: x.params.id }); return { items: await S.audioRetention.schedule(x.params.id) }; });
  add('GET', '/v1/sessions/:id/clock-offsets', { auth: 'jwt', perm: 'session.view' }, async (x) => { await S.rbac.authorize(x.principal, 'session.view', { sessionId: x.params.id }); return { offsets: await S.streamSync.offsets(x.params.id) }; });
  add('POST', '/v1/sessions/:id/redactions', { auth: 'jwt', perm: 'redaction.manage' }, async (x) => S.redaction.run(x.principal, x.params.id, x.body));
  add('GET', '/v1/redactions/:rid', { auth: 'jwt', perm: 'redaction.manage' }, async (x) => S.redaction.get(x.principal, x.params.rid));

  add('POST', '/v1/practical', { auth: 'jwt', perm: 'practical.assess' }, async (x) => S.practicalAssessment.create(x.principal, x.body));
  add('GET', '/v1/practical/:pid', { auth: 'jwt', perm: 'practical.assess' }, async (x) => S.practicalAssessment.view(x.principal, x.params.pid));
  add('POST', '/v1/practical/:pid/observe', { auth: 'jwt', perm: 'practical.assess' }, async (x) => S.practicalAssessment.observe(x.principal, x.params.pid, x.body));
  add('POST', '/v1/practical/:pid/complete', { auth: 'jwt', perm: 'practical.assess' }, async (x) => S.practicalAssessment.complete(x.principal, x.params.pid));
  add('POST', '/v1/practical/:pid/sign-off', { auth: 'jwt', perm: 'practical.assess' }, async (x) => S.practicalAssessment.signOff(x.principal, x.params.pid, x.body));

  add('POST', '/v1/vendors', { auth: 'jwt', perm: 'vendor.manage' }, async (x) => S.vendorGovernance.register(x.principal, x.body));
  add('GET', '/v1/vendors/report', { auth: 'jwt', perm: 'vendor.manage' }, async (x) => S.vendorGovernance.report(x.principal));
  add('GET', '/v1/vendors/coverage', { auth: 'jwt', perm: 'vendor.manage' }, async (x) => S.vendorGovernance.coverageCheck(x.principal));
  add('POST', '/v1/vendors/:vid/review', { auth: 'jwt', perm: 'vendor.manage' }, async (x) => S.vendorGovernance.review(x.principal, x.params.vid, x.body));

  add('POST', '/v1/admin/pentest', { auth: 'jwt', perm: 'pentest.run' }, async (x) => S.pentest.run(x.principal, { routes: R.map(({ method, path, auth, perm, self, anyRole, candidateOnly, binary }) => ({ method, path, auth, perm, self, anyRole, candidateOnly, binary })), baseUrl: x.body.probe === true ? ctx.config.publicBaseUrl : undefined }));
  add('GET', '/v1/admin/pentest/findings', { auth: 'jwt', perm: 'pentest.run' }, async (x) => ({ findings: await S.pentest.findings(x.principal, { status: x.query.status || null }) }));
  add('POST', '/v1/admin/pentest/findings/:fid/resolve', { auth: 'jwt', perm: 'pentest.run' }, async (x) => S.pentest.resolve(x.principal, x.params.fid, x.body));
  add('POST', '/v1/webhooks/video', { auth: 'public', rate: 'signalling' }, async (x) => { S.externalVideo.verifyWebhook(x.headers['x-video-signature'], x.raw.toString('utf8')); return S.externalVideo.handleEvent(x.body); });
  add('GET', '/v1/admin/video/health', { auth: 'jwt', perm: 'video.manage' }, async () => S.externalVideo.health());
  add('GET', '/v1/reports/:name/export.pdf', { auth: 'jwt', perm: 'report.view' }, async (x) => {
    const r = await S.reportExport.pdf(x.principal, x.params.name, { examId: x.query.examId || null }, { identified: x.query.identified === '1' });
    return { raw: r.pdf, contentType: 'application/pdf', headers: { 'content-disposition': `attachment; filename="${r.filename}"` } };
  });

  add('POST', '/v1/qa/seb-integration', { auth: 'jwt', perm: 'qa.run' }, async (x) => S.sebIntegrationTesting.record(x.principal, x.body));
  add('POST', '/v1/qa/seb-integration/matrix', { auth: 'jwt', perm: 'qa.view' }, async (x) => S.sebIntegrationTesting.matrix(x.principal, x.body));
  add('POST', '/v1/qa/seb-known-answer/run', { auth: 'jwt', perm: 'qa.run' }, async (x) => S.sebCompatTests.runAndRecord(x.principal));
  add('POST', '/v1/qa/camera-compat', { auth: 'jwt', perm: 'qa.run' }, async (x) => S.cameraCompatTests.record(x.principal, x.body));
  add('POST', '/v1/qa/camera-compat/matrix', { auth: 'jwt', perm: 'qa.view' }, async (x) => S.cameraCompatTests.matrix(x.principal, x.body));
  add('GET', '/v1/qa/camera-compat/field', { auth: 'jwt', perm: 'qa.view' }, async (x) => ({ browsers: await S.cameraCompatTests.fieldReport(x.principal, { minSamples: Number(x.query.minSamples || 5) }) }));
  add('POST', '/v1/qa/permission-tests/:sid/run', { auth: 'jwt', perm: 'qa.run' }, async (x) => S.permissionTests.run(x.principal, x.params.sid));
  add('POST', '/v1/qa/load', { auth: 'jwt', perm: 'qa.run' }, async (x) => S.loadTests.run(x.principal, x.body));
  add('POST', '/v1/qa/soak', { auth: 'jwt', perm: 'qa.run' }, async (x) => S.soakTests.run(x.principal, x.body));
  add('POST', '/v1/qa/a11y/lint', { auth: 'jwt', perm: 'qa.run' }, async (x) => S.a11yTests.runLint(x.principal));
  add('POST', '/v1/qa/a11y/manual', { auth: 'jwt', perm: 'qa.run' }, async (x) => S.a11yTests.record(x.principal, x.body));
  add('POST', '/v1/qa/a11y/matrix', { auth: 'jwt', perm: 'qa.view' }, async (x) => S.a11yTests.matrix(x.principal, x.body));
  add('POST', '/v1/qa/screen-reader', { auth: 'jwt', perm: 'qa.run' }, async (x) => S.screenReader.record(x.principal, x.body));
  add('POST', '/v1/qa/screen-reader/matrix', { auth: 'jwt', perm: 'qa.view' }, async (x) => S.screenReader.matrix(x.principal, x.body));
  add('POST', '/v1/qa/keyboard', { auth: 'jwt', perm: 'qa.run' }, async (x) => S.keyboardNav.record(x.principal, x.body));
  add('POST', '/v1/qa/keyboard/matrix', { auth: 'jwt', perm: 'qa.view' }, async (x) => S.keyboardNav.matrix(x.principal, x.body));
  add('POST', '/v1/qa/false-positive', { auth: 'jwt', perm: 'ai.eval' }, async (x) => S.falsePositiveEval.evaluate(x.principal, x.body));
  add('GET', '/v1/qa/false-positive/field', { auth: 'jwt', perm: 'ai.eval' }, async (x) => S.falsePositiveEval.fieldDispositions(x.principal, { sinceMs: Number(x.query.since || 0) }));
  add('GET', '/client/:file', { auth: 'public' }, async (x) => {
    const name = String(x.params.file); if (!/^[a-z-]+\.js$/.test(name)) throw notFound('No such file');
    const { readFile } = await import('node:fs/promises'); const { fileURLToPath } = await import('node:url');
    try { return { raw: await readFile(fileURLToPath(new URL(`../../public/${name}`, import.meta.url))), contentType: 'text/javascript; charset=utf-8', headers: { 'cache-control': 'no-cache' } }; } catch { throw notFound('No such file'); }
  });
  add('GET', '/v1/accessibility/keyboard', { auth: 'jwt', anyRole: true }, async () => ({ contract: S.keyboardNav.contract(), validation: S.keyboardNav.validate() }));
  add('POST', '/v1/accessibility/describe', { auth: 'jwt', anyRole: true }, async (x) => S.screenReader.describe(x.body.component, x.body.data));
  add('GET', '/v1/sessions/:id/submission', { auth: 'jwt', perm: 'portal.sync' }, async (x) => S.submission.exportForPortal(x.principal, x.params.id));
  add('GET', '/v1/exams/:examId/submissions', { auth: 'jwt', perm: 'portal.sync' }, async (x) => ({ submissions: await S.submission.listForPortal(x.principal, x.params.examId, { since: x.query.since }) }));
  add('POST', '/v1/admin/portal-pull', { auth: 'jwt', perm: 'ops.manage' }, async () => S.portalPull.runAll());
  add('GET', '/v1/admin/portal-pull', { auth: 'jwt', perm: 'ops.manage' }, async () => S.portalPull.status());
  // what the candidate's own page needs to know about the rules in force (a subset of the frozen policy; nothing about thresholds or scoring)
  add('GET', '/v1/live/policy', { auth: 'session', action: 'read_questions' }, async (x) => { const p = pj(x.session.policy_snapshot); return { lockdown: p.lockdown || {}, webcam: p.webcam || {}, microphone: p.microphone || {}, screen: p.screen || {}, secondaryCamera: p.secondaryCamera || {}, accessibility: p.accessibility || {}, sampling: S.sampling.plan(x.session, {}) }; });
  add('GET', '/v1/live/placement-guide', { auth: 'session', action: 'send_events', allowCompanion: true }, async (x) => S.placementGuide.forSession(x.session, x.query.locale === 'sw' ? 'sw' : 'en') || { disabled: true });
  add('POST', '/v1/ai/calibration/propose', { auth: 'jwt', perm: 'ai.eval' }, async (x) => S.reviewerFeedback.proposeCalibrations(x.principal, x.body || {}));
  add('GET', '/v1/ai/calibration', { auth: 'jwt', perm: 'ai.eval' }, async (x) => ({ calibrations: await S.reviewerFeedback.list(x.principal, x.query.status) }));
  add('POST', '/v1/ai/calibration/:id/decide', { auth: 'jwt', perm: 'config.manage' }, async (x) => S.reviewerFeedback.decide(x.principal, x.params.id, x.body || {}));
  add('GET', '/v1/evidence/:eid/deletion-certificate', { auth: 'jwt', perm: 'audit.view' }, async (x) => S.deletion.certificate(x.principal, x.params.eid));
  add('GET', '/v1/admin/storage-reconciliation', { auth: 'jwt', perm: 'ops.manage' }, async () => S.storageReconciliation.check());
  add('POST', '/v1/admin/keys/rewrap', { auth: 'jwt', perm: 'ops.manage' }, async (x) => S.keyRotation.rewrapAll(x.principal, x.body || {}));
  add('GET', '/v1/admin/keys/usage', { auth: 'jwt', perm: 'ops.manage' }, async () => S.keyRotation.usage());
  // ───────────── batch 4: MFA enrolment, OIDC keys, app pages ─────────────
  add('POST', '/v1/mfa/enrol', { auth: 'jwt', anyRole: true, mfaExempt: true }, async (x) => S.mfa.enrol(x.principal));
  add('POST', '/v1/mfa/confirm', { auth: 'jwt', anyRole: true, mfaExempt: true }, async (x) => S.mfa.confirm(x.principal, x.body.code));
  add('POST', '/v1/mfa/upgrade', { auth: 'jwt', anyRole: true, mfaExempt: true }, async (x) => S.mfa.upgrade(x.principal, x.body.code));
  add('GET', '/v1/mfa/status', { auth: 'jwt', anyRole: true, mfaExempt: true }, async (x) => S.mfa.status(x.principal));
  add('POST', '/v1/mfa/verify', { auth: 'jwt', perm: 'portal.sync' }, async (x) => S.mfa.verifyUser(String(x.body.userRef || ''), x.principal.inst, x.body.code));
  add('POST', '/v1/mfa/reset', { auth: 'jwt', perm: 'config.manage' }, async (x) => S.mfa.reset(x.principal, String(x.body.userRef || ''), x.body.reason));
  add('GET', '/v1/admin/oidc', { auth: 'jwt', perm: 'ops.manage' }, async () => S.portalAuth.keyStatus());
  add('POST', '/v1/admin/oidc/refresh', { auth: 'jwt', perm: 'ops.manage' }, async () => S.portalAuth.refreshKeys());
  const APP_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
  const APP_HEADERS = { 'content-security-policy': APP_CSP, 'permissions-policy': 'camera=(self), microphone=(self), display-capture=(self), fullscreen=(self), geolocation=()', 'cache-control': 'no-cache' };
  const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2', svg: 'image/svg+xml' };
  const VERCEL_ANALYTICS_TAGS = '<script defer src="/app/vercel-analytics-init.js"></script><script defer src="/_vercel/insights/script.js"></script>';
  const serve = async (name) => {
    const m = /^([a-z0-9-]+)\.(html|js|css|woff2|svg)$/.exec(name); if (!m) throw notFound('No such file');
    const { readFile } = await import('node:fs/promises'); const { fileURLToPath } = await import('node:url');
    try {
      const file = await readFile(fileURLToPath(new URL(`../../public/app/${name}`, import.meta.url)));
      const raw = m[2] === 'html' && process.env.VERCEL === '1'
        ? Buffer.from(file.toString('utf8').replace('</head>', `${VERCEL_ANALYTICS_TAGS}</head>`))
        : file;
      return { raw, contentType: TYPES[m[2]], headers: m[2] === 'woff2' ? { ...APP_HEADERS, 'cache-control': 'public, max-age=604800, immutable' } : APP_HEADERS };
    } catch { throw notFound('No such file'); }
  };
  add('GET', '/app/:file', { auth: 'public', rate: 'static' }, async (x) => serve(String(x.params.file)));
  add('GET', '/app', { auth: 'public' }, async () => serve('index.html'));
  add('GET', '/pair', { auth: 'public' }, async () => serve('pair.html'));
  addB5Routes(add, ctx);
  addB6Routes(add, ctx);
  addB7Routes(add, ctx);
  addB8Routes(add, ctx);
  addB9Routes(add, ctx);
  addG2Routes(add, ctx);
  addG3Routes(add, ctx);
  addG6Routes(add, ctx);
  addKioskRoutes(add, ctx);
  return R;
}
