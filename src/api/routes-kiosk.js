import { badRequest } from '../kernel/errors.js';

/** Kiosk routes: shape checks only. Every rule, permission and state check lives in the PRO-KSK services. */
export function addKioskRoutes(add, ctx) {
  const S = ctx.svc;
  const need = (v, name) => { if (v === undefined || v === null || v === '') throw badRequest(`${name} required`); return v; };
  const adm = (method, path, perm, handler) => add(method, path, { auth: 'jwt', perm }, handler);
  const live = (method, path, handler, action = 'heartbeat') => add(method, path, { auth: 'session', action }, handler);
  const pub = (method, path, handler) => add(method, path, { auth: 'public', rate: 'signalling' }, handler);

  // candidate web app: ask for a launch link for this session
  add('POST', '/v1/sessions/:id/kiosk-launch', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => S.kioskLaunch.mintLink(x.principal, x.params.id));

  // kiosk, before it has a session token (authenticated by the launch token / ticket)
  pub('POST', '/v1/kiosk/handshake', async (x) => S.kioskLaunch.redeem({ launchToken: need(x.body.launchToken, 'launchToken'), instance: need(x.body.instance, 'instance') }, { ip: x.ip }));
  pub('POST', '/v1/kiosk/preflight', async (x) => S.kioskPreflight.submit({ ticket: need(x.body.ticket, 'ticket'), report: need(x.body.report, 'report') }, { userAgent: x.headers['user-agent'] || '' }));
  pub('POST', '/v1/kiosk/start', async (x) => S.kioskStart.start({ ticket: need(x.body.ticket, 'ticket'), traits: x.body.traits || {} }));
  pub('POST', '/v1/kiosk/renew', async (x) => S.kioskStart.renew({ sessionId: need(x.body.sessionId, 'sessionId'), instanceId: need(x.body.instanceId, 'instanceId'), proof: need(x.body.proof, 'proof') }));
  pub('GET', '/v1/kiosk/updates/manifest', async (x) => S.kioskUpdates.manifest({ platform: String(x.query.platform || ''), arch: String(x.query.arch || ''), version: String(x.query.version || '') }));
  /** A block of bytes for the kiosk's bandwidth estimate. Capped so it cannot be used to pull large data. */
  pub('GET', '/v1/kiosk/probe', async (x) => { const n = Math.min(Math.max(parseInt(x.query.bytes, 10) || 0, 0), 524288); return { serverTime: ctx.clock.now(), pad: 'x'.repeat(n) }; });

  // kiosk, in session (session token + signed requests)
  live('POST', '/v1/live/kiosk/events', async (x) => {
    const inst = (await ctx.db.query('SELECT instance_id FROM kiosk_instances WHERE session_id=$1 ORDER BY ordinal DESC LIMIT 1', [x.session.id])).rows[0];
    return S.kioskChain.ingest(x.session, { instanceId: x.body.instanceId || inst?.instance_id, fromSeq: x.body.fromSeq, prevHash: x.body.prevHash, events: x.body.events });
  }, 'send_events');
  live('POST', '/v1/live/kiosk/exit-request', async (x) => S.kioskExit.request(x.session, { submitted: !!x.body.submitted }));
  live('POST', '/v1/live/kiosk/exit-pin', async (x) => S.kioskExit.pin(x.session, { pin: String(need(x.body.pin, 'pin')) }));
  live('GET', '/v1/live/kiosk/commands', async (x) => S.kioskCommands.pending(x.session.id, x.query.after));
  live('POST', '/v1/live/kiosk/commands/:id/ack', async (x) => S.kioskCommands.ack(x.session.id, x.params.id, x.body));
  live('GET', '/v1/live/kiosk/blocklist', async (x) => S.kioskBlocklist.since(x.query.since));
  live('POST', '/v1/live/kiosk/watchdog', async (x) => S.kioskWatchdog.alert(x.session, x.body || {}));

  // staff
  add('POST', '/v1/sessions/:id/kiosk/command', { auth: 'jwt', perm: 'session.view' }, async (x) => S.kioskCommands.issue(x.principal, x.params.id, { cmd: need(x.body.cmd, 'cmd'), params: x.body.params || {} }));
  add('GET', '/v1/sessions/:id/kiosk/commands', { auth: 'jwt', perm: 'session.view' }, async (x) => S.kioskCommands.history(x.principal, x.params.id));
  add('POST', '/v1/sessions/:id/kiosk/exit-permit', { auth: 'jwt', perm: 'session.lock' }, async (x) => S.kioskExit.permit(x.principal, x.params.id, { reason: x.body.reason }));
  add('GET', '/v1/sessions/:id/kiosk/report', { auth: 'jwt', perm: 'session.view' }, async (x) => S.kioskReport.forSession(x.principal, x.params.id));
  adm('PUT', '/v1/admin/kiosk/exams/:examId/policy', 'policy.edit', async (x) => S.kioskPolicy.setOverride(x.principal, x.params.examId, x.body.policy));
  adm('GET', '/v1/admin/kiosk/exams/:examId/policy', 'policy.view', async (x) => ({ examId: x.params.examId, policy: await S.kioskPolicy.override(x.params.examId) }));
  adm('PUT', '/v1/admin/kiosk/exams/:examId/pin', 'policy.edit', async (x) => S.kioskExit.setPin(x.principal, x.params.examId, need(x.body.pin, 'pin')));
  adm('POST', '/v1/admin/kiosk/blocklist', 'policy.edit', async (x) => S.kioskBlocklist.publish(x.principal, x.body));
  adm('POST', '/v1/admin/kiosk/releases', 'release.manage', async (x) => S.kioskUpdates.register(x.principal, x.body));
  adm('POST', '/v1/admin/kiosk/releases/:id/publish', 'release.manage', async (x) => S.kioskUpdates.publish(x.principal, x.params.id));
  add('GET', '/v1/sessions/:id/kiosk/status', { auth: 'jwt', self: true, candidateOnly: true }, async (x) => S.kioskOverview.candidateStatus(x.principal, x.params.id));
  pub('GET', '/v1/kiosk/downloads', async () => S.kioskOverview.downloads());
  add('GET', '/v1/exams/:examId/kiosk/fleet', { auth: 'jwt', perm: 'session.view' }, async (x) => S.kioskOverview.fleet(x.principal, x.params.examId));
  adm('GET', '/v1/admin/kiosk/releases', 'release.manage', async (x) => S.kioskOverview.releases(x.principal));
  adm('GET', '/v1/admin/kiosk/blocklist', 'policy.view', async (x) => S.kioskOverview.blocklist(x.principal));
  adm('GET', '/v1/admin/kiosk/exams/:examId/pin', 'policy.view', async (x) => S.kioskOverview.pinStatus(x.principal, x.params.examId));
  adm('GET', '/v1/admin/kiosk/keys', 'release.manage', async () => ({ keys: S.kioskSigning.publicKeys() }));
}
