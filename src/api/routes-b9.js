import { badRequest } from '../kernel/errors.js';

/** Batch 9 routes: shape checks only. Every rule, and every authorisation beyond the declared permission, lives in the feature service. */
export function addB9Routes(add, ctx) {
  const S = ctx.svc;
  const adm = (method, path, perm, handler, opts = {}) => add(method, path, { auth: 'jwt', perm, ...opts }, handler);
  const me = (method, path, handler) => add(method, path, { auth: 'jwt', self: true, candidateOnly: true }, handler);
  const need = (v, name) => { if (v === undefined || v === null || v === '') throw badRequest(`${name} required`); return v; };
  const P8 = '/v1/b8'; const P9 = '/v1/b9';
  const c = (method, path, handler) => me(method, `${P8}/me${path}`, handler);

  // REG-001: registrar sees only that a session ended, how, and whether the portal received it
  adm('GET', `${P8}/registrar/outcomes`, 'outcome.view', async (x) => S.b9RegOutcomes.list(x.principal, { examId: x.query.examId || null, studentRef: x.query.studentRef || null }, x.query));
  adm('GET', `${P8}/registrar/outcomes/:sid`, 'outcome.view', async (x) => S.b9RegOutcomes.one(x.principal, x.params.sid));

  // CAN-012: second-camera pairing page
  c('GET', '/sessions/:sid/secondary/pairing', async (x) => S.b9CanPairing.status(x.principal, x.params.sid));
  c('POST', '/sessions/:sid/secondary/pairing', async (x) => S.b9CanPairing.createCode(x.principal, x.params.sid, { replace: x.body.replace === true }));
  c('POST', '/sessions/:sid/secondary/pairing/remove', async (x) => S.b9CanPairing.unpair(x.principal, x.params.sid));
  c('GET', '/sessions/:sid/secondary/pairing/history', async (x) => S.b9CanPairing.history(x.principal, x.params.sid));
  // CAN-013: second-camera preview
  c('GET', '/sessions/:sid/secondary/preview', async (x) => S.b9CanPreview.status(x.principal, x.params.sid));
  c('POST', '/sessions/:sid/secondary/preview/confirm', async (x) => S.b9CanPreview.confirm(x.principal, x.params.sid, x.body));
  add('POST', '/v1/live/companion/frame-check', { auth: 'session', action: 'send_events', allowCompanion: true, rate: 'session' }, async (x) => S.b9CanPreview.report(x.session, x.device, x.body));
  // CAN-014: Safe Exam Browser verification page
  c('GET', '/sessions/:sid/seb', async (x) => S.b9CanSeb.status(x.principal, x.params.sid));
  c('POST', '/sessions/:sid/seb/verify', async (x) => S.b9CanSeb.verify(x.principal, x.params.sid, { headers: x.headers, absoluteUrl: new URL(ctx.config.publicBaseUrl).origin + x.req.url }));
  c('GET', '/sessions/:sid/seb/launch', async (x) => S.b9CanSeb.launch(x.principal, x.params.sid));
  c('GET', '/sessions/:sid/seb/instructions', async (x) => S.b9CanSeb.instructions(x.principal, x.params.sid, x.query.os));
  // CAN-022: emergency interruption workflow
  c('GET', '/emergency/kinds', async () => ({ kinds: S.b9CanEmergency.kinds() }));
  c('POST', '/sessions/:sid/emergency', async (x) => S.b9CanEmergency.declare(x.principal, x.params.sid, x.body));
  c('GET', '/sessions/:sid/emergency', async (x) => S.b9CanEmergency.status(x.principal, x.params.sid));
  c('POST', '/sessions/:sid/emergency/ready', async (x) => S.b9CanEmergency.ready(x.principal, x.params.sid));
  adm('GET', `${P8}/desk/candidate-emergencies`, 'live.board.view', async (x) => S.b9CanEmergency.queue(x.principal));
  adm('POST', `${P8}/desk/candidate-emergencies/:id/acknowledge`, 'live.board.view', async (x) => S.b9CanEmergency.acknowledge(x.principal, x.params.id));
  adm('POST', `${P8}/desk/candidate-emergencies/:id/close`, 'session.resume', async (x) => S.b9CanEmergency.close(x.principal, x.params.id, x.body));
  // CAN-024: session resumption confirmation
  c('GET', '/sessions/:sid/resume', async (x) => S.b9CanResume.status(x.principal, x.params.sid));
  c('POST', '/sessions/:sid/resume', async (x) => S.b9CanResume.confirm(x.principal, x.params.sid, x.body));
  adm('GET', `${P8}/desk/resume-requests`, 'live.board.view', async (x) => S.b9CanResume.queue(x.principal));
  adm('POST', `${P8}/desk/resume-requests/:id/handled`, 'session.resume', async (x) => S.b9CanResume.handled(x.principal, x.params.id, x.body.note));
  // DB-020: database failure recovery
  adm('GET', `${P9}/ops/db-recovery`, 'ops.manage', async (x) => S.b9DbRecovery.status(x.principal));
  adm('GET', `${P9}/ops/db-recovery/history`, 'ops.manage', async (x) => S.b9DbRecovery.history(x.principal, x.query));
  adm('POST', `${P9}/ops/db-recovery/drill`, 'qa.run', async (x) => S.b9DbRecovery.drill(x.principal));
  // SEC-004: CSRF enforcement
  adm('GET', `${P9}/security/csrf`, 'security.manage', async (x) => S.b9Csrf.assessment(x.principal));
  adm('GET', `${P9}/security/csrf/refusals`, 'security.manage', async (x) => S.b9Csrf.refusals(x.principal, x.query));
  // AIM-002: model pin enforcement
  adm('GET', `${P9}/models/pin-coverage`, 'models.manage', async (x) => S.b9ModelPinEnforcement.coverage(x.principal, x.query));
  adm('GET', `${P9}/models/pin-exceptions`, 'models.manage', async (x) => S.b9ModelPinEnforcement.exceptions(x.principal));
  adm('POST', `${P9}/models/pin-exceptions`, 'models.manage', async (x) => S.b9ModelPinEnforcement.grantException(x.principal, { detector: need(x.body.detector, 'detector'), reason: x.body.reason, hours: x.body.hours ?? 24 }), { introspect: true });
  adm('POST', `${P9}/models/pin-exceptions/:id/revoke`, 'models.manage', async (x) => S.b9ModelPinEnforcement.revokeException(x.principal, x.params.id));
  // AUT-004: token revocation strategy
  add('POST', '/v1/auth/backchannel-logout', { auth: 'public', binary: true, bodyLimit: 16 * 1024 }, async (x) => { const token = S.b9TokenRevocation.extractToken(x.raw, x.headers['content-type']); if (!token) throw badRequest('logout_token required', null, 'logout_token_required'); return S.b9TokenRevocation.handleLogoutToken(token); });
  adm('GET', `${P9}/auth/revocation-strategy`, 'security.manage', async (x) => S.b9TokenRevocation.strategy(x.principal));
  adm('GET', `${P9}/auth/revocations`, 'security.manage', async (x) => S.b9TokenRevocation.recent(x.principal));
  adm('POST', `${P9}/auth/revoke-idp-session`, 'security.manage', async (x) => S.b9TokenRevocation.revokeSession(x.principal, { sid: x.body.sid, reason: x.body.reason }), { introspect: true });
  // EVD-019: media redaction
  adm('POST', `${P9}/sessions/:id/media-redactions`, 'redaction.manage', async (x) => S.b9MediaRedaction.redact(x.principal, x.params.id, x.body), { bodyLimit: 64 * 1024 });
  adm('GET', `${P9}/evidence/:eid/media-redactions`, 'redaction.manage', async (x) => S.b9MediaRedaction.forEvidence(x.principal, x.params.eid));
  adm('GET', `${P9}/media-redactions/:rid`, 'redaction.manage', async (x) => S.b9MediaRedaction.get(x.principal, x.params.rid));
  adm('GET', `${P9}/media-redactions-capabilities`, 'redaction.manage', async (x) => S.b9MediaRedaction.capabilities(x.principal));
  // QA-003: unit-test coverage
  adm('POST', `${P9}/qa/unit-coverage`, 'qa.run', async (x) => S.b9UnitCoverage.ingest(x.principal, { lcov: x.body.lcov, source: x.body.source }), { bodyLimit: 9 * 1024 * 1024 });
  adm('GET', `${P9}/qa/unit-coverage`, 'qa.run', async (x) => S.b9UnitCoverage.latest(x.principal));
  adm('GET', `${P9}/qa/unit-coverage/history`, 'qa.run', async (x) => S.b9UnitCoverage.history(x.principal));
  adm('GET', `${P9}/qa/unit-test-inventory`, 'qa.run', async (x) => S.b9UnitCoverage.inventory(x.principal));
  void adm; void need; void P9;
}
