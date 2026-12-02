import { badRequest, notFound } from '../kernel/errors.js';

/** Batch 7 routes: shape checks only; every rule and every authorisation beyond the declared permission lives in the feature service. */
export function addB7Routes(add, ctx) {
  const S = ctx.svc;
  const adm = (method, path, perm, handler, opts = {}) => add(method, path, { auth: 'jwt', perm, ...opts }, handler);
  /** Support responses pass through the response minimiser (PRO-B7-SEC-010): secret and storage-internal fields can never reach this console. */
  const sup = (method, path, handler) => { const wrapped = async (x) => S.b7ResponseMinimization.scrub(await handler(x), { maskContacts: false }); wrapped.inner = handler; add(method, path, { auth: 'jwt', perm: 'support.console' }, wrapped); };
  const live = (method, path, handler) => add(method, path, { auth: 'session', action: 'heartbeat' }, handler);
  const need = (v, name) => { if (v === undefined || v === null || v === '') throw badRequest(`${name} required`); return v; };

  //  candidate session: media and device telemetry (MED, SES)
  live('GET', '/v1/live/b7/time-sync', async (x) => S.b7TimeSync.exchange(need(x.query.t0, 't0')));
  live('POST', '/v1/live/b7/time-sync', async (x) => S.b7TimeSync.record(x.session.id, String(x.body.deviceId || 'primary'), x.body));
  live('POST', '/v1/live/b7/media-quality', async (x) => { const q = await S.b7StreamQuality.ingest(x.session.id, need(x.body.kind, 'kind'), x.body.metrics || {}); const a = await S.b7AdaptiveMedia.observe(x.session.id, x.body.kind, q.level); return { quality: q, recommendation: a }; });
  live('POST', '/v1/live/b7/ice-state', async (x) => S.b7IceRecovery.report(x.session.id, need(x.body.kind, 'kind'), need(x.body.iceState, 'iceState')));
  live('POST', '/v1/live/b7/media-error', async (x) => S.b7CameraPermissionRecovery.report(x.session.id, { deviceKind: x.body.deviceKind || 'camera', errorName: x.body.errorName, browser: x.body.browser || '' }));
  live('POST', '/v1/live/b7/media-error/resolve', async (x) => S.b7CameraPermissionRecovery.resolve(x.session.id, x.body.deviceKind || 'camera'));
  live('POST', '/v1/live/b7/screen-share', async (x) => (x.body.state === 'restored' ? S.b7ScreenShareRecovery.restored(x.session.id, { surface: x.body.surface }) : S.b7ScreenShareRecovery.lost(x.session.id, x.body.reason)));
  live('POST', '/v1/live/b7/network', async (x) => S.b7NetworkHandover.observe(x.session.id, { ip: x.ip, connType: x.body.connType || null }));
  live('POST', '/v1/live/b7/capabilities', async (x) => S.b7CapabilityDiagnostics.record(x.session.id, x.body));
  live('POST', '/v1/live/b7/bandwidth-plan', async (x) => S.b7LowBandwidth.plan({ uplinkKbps: Number(x.body.uplinkKbps), streams: x.body.streams }));
  live('POST', '/v1/live/b7/client-clock', async (x) => S.b7ClientSkew.observe(x.session.id, x.body.clientNowMs));
  live('GET', '/v1/live/b7/pairing-remaining', async (x) => S.b7PairingExpiry.remaining(x.session.id));

  //  public entry points
  add('POST', '/v1/launch/redeem', { auth: 'public', rate: 'signalling' }, async (x) => S.b7LaunchHandoff.redeem(x.body.ticket));
  add('POST', '/v1/auth/oidc/login', { auth: 'public', rate: 'signalling' }, async (x) => { const cfg = S.b7OidcConfig; void cfg; const meta = await S.b7OidcAdapter.discover(need(ctx.config.oidc?.issuer, 'OIDC issuer is not configured')); const b = S.b7OidcAdapter.begin(meta, { clientId: need(process.env.PROCTOR_OIDC_CLIENT_ID, 'OIDC client id is not configured'), redirectUri: need(process.env.PROCTOR_OIDC_REDIRECT_URI, 'OIDC redirect uri is not configured') }); return { url: b.url, state: b.state }; });
  add('POST', '/v1/auth/oidc/callback', { auth: 'public', rate: 'signalling' }, async (x) => { const meta = await S.b7OidcAdapter.discover(need(ctx.config.oidc?.issuer, 'OIDC issuer is not configured')); const r = await S.b7OidcAdapter.complete({ meta, state: need(x.body.state, 'state'), code: need(x.body.code, 'code'), clientSecret: process.env.PROCTOR_OIDC_CLIENT_SECRET || null, mapping: process.env.PROCTOR_OIDC_ROLE_MAP ? JSON.parse(process.env.PROCTOR_OIDC_ROLE_MAP) : {} }); const claims = { sub: r.principal.sub, role: r.principal.role, inst: ctx.config.institutionId, amr: r.principal.amr, ...(r.principal.student_ref ? { student_ref: r.principal.student_ref } : {}) }; return { token: S.portalAuth.issue(claims, 3600), role: r.principal.role, expiresInSec: 3600 }; });

  //  integration (INT) and service-to-service
  adm('POST', '/v1/integration/launch-tickets', 'portal.sync', async (x) => S.b7LaunchHandoff.issue(x.principal, x.body));
  adm('POST', '/v1/integration/identities', 'portal.sync', async (x) => S.b7IdentitySync.sync(x.principal, x.body.entries, { source: x.body.source }));
  adm('POST', '/v1/integration/schedule', 'portal.sync', async (x) => S.b7ScheduleIngestion.ingest(x.principal, x.body.exams, { dryRun: x.body.dryRun !== false, source: x.body.source }));
  adm('GET', '/v1/integration/eligibility/:examId/:studentRef', 'portal.sync', async (x) => S.b7EligibilityAdapter.check({ examId: x.params.examId, studentRef: x.params.studentRef, failMode: x.query.failMode === 'open_flagged' ? 'open_flagged' : 'closed' }));
  adm('GET', '/v1/integration/receipts/:code', 'portal.sync', async (x) => S.b7ReceiptIntegration.verify(x.params.code));
  adm('POST', '/v1/integration/receipts/:code/ack', 'portal.sync', async (x) => S.b7ReceiptIntegration.acknowledge(x.params.code, x.body.portalRef));
  adm('GET', '/v1/integration/sessions/:id/outcome', 'portal.sync', async (x) => S.b7OutcomeDelivery.status(x.params.id));
  adm('POST', '/v1/admin/b7/integration/policy/:examId', 'integration.manage', async (x) => { const f = await S.b7PolicyRetrieval.fetch(x.params.examId); return { fetched: f, applied: x.body.apply === true ? await S.b7PolicyRetrieval.apply(x.principal, x.params.examId, f) : null }; });
  adm('POST', '/v1/admin/b7/integration/outcomes/backfill', 'integration.manage', async () => S.b7OutcomeDelivery.backfill());
  adm('POST', '/v1/admin/b7/integration/incidents/:id/release', 'incident.govern', async (x) => S.b7IncidentOutcome.release(x.principal, x.params.id));
  // G6: cases with a decision on file, so one can be chosen for release to the school portal instead of typing its id.
  adm('GET', '/v1/admin/b7/integration/incidents', 'incident.govern', async (x) => {
    const args = [Math.min(Number(x.query.limit) || 30, 60)];
    const items = (await ctx.db.query(`SELECT id, case_no, session_id, classification, status, finding, appeal_due_at, created_at FROM proctoring_incidents ORDER BY created_at DESC LIMIT $1`, args)).rows;
    for (const it of items) it.readiness = await S.b7IncidentOutcome.readiness(it.id);
    return { items };
  }, { query: { limit: { type: 'int', min: 1, max: 200 } } });
  adm('GET', '/v1/admin/b7/integration/incidents/:id/readiness', 'incident.govern', async (x) => S.b7IncidentOutcome.readiness(x.params.id));
  adm('GET', '/v1/admin/b7/integration/media-providers', 'integration.manage', async () => ({ adapters: S.b7MediaProviderAdapter.describe(), chosen: await S.b7MediaProviderAdapter.choose(), circuits: await S.b7MediaProviderOutage.status() }));
  adm('GET', '/v1/admin/b7/integration/failures', 'integration.manage', async (x) => S.b7IntegrationFailures.report(x.principal, { sinceIso: x.query.since }));
  adm('POST', '/v1/admin/b7/integration/contracts', 'integration.manage', async (x) => S.b7SchemaVersioning.register(x.principal, x.body.name, Number(x.body.version), x.body.schema));
  adm('GET', '/v1/admin/b7/integration/contracts', 'integration.manage', async (x) => ({ contracts: await S.b7SchemaVersioning.list(x.query.name) }));
  adm('POST', '/v1/admin/b7/integration/contracts/verify', 'integration.manage', async (x) => S.b7ContractTesting.verify(x.principal, x.body));
  adm('POST', '/v1/admin/b7/oidc/validate-metadata', 'integration.manage', async (x) => S.b7OidcMetadata.validate(x.body.document, x.body.issuer));
  adm('POST', '/v1/admin/b7/oidc/observe-keys', 'security.manage', async (x) => S.b7SigningKeyRotation.observe(x.body.issuer, x.body.jwks));

  //  media operations
  adm('POST', '/v1/admin/b7/media/ice-check', 'video.manage', async (x) => S.b7IceConfig.check(x.principal, { servers: x.body.servers }));
  adm('GET', '/v1/admin/b7/media/ice-history', 'video.manage', async () => ({ probes: await S.b7IceConfig.history() }));
  adm('GET', '/v1/admin/b7/media/sessions/:id/quality', 'session.view', async (x) => ({ summary: await S.b7StreamQuality.summary(x.params.id), timeline: await S.b7StreamQuality.timeline(x.params.id) }));
  adm('GET', '/v1/admin/b7/media/sessions/:id/ownership', 'session.view', async (x) => S.b7StreamOwnership.sweep(x.params.id));
  adm('GET', '/v1/admin/b7/media/conflicts', 'session.view', async (x) => S.b7DeviceConflicts.scan(x.principal, { examId: x.query.examId }));
  adm('POST', '/v1/admin/b7/media/align-marker/:id', 'session.view', async (x) => S.b7MultiCameraSync.alignMarker(x.params.id, x.body.marks));
  adm('GET', '/v1/admin/b7/media/sessions/:id/clock', 'session.view', async (x) => ({ devices: await S.b7TimeSync.skewReport(x.params.id) }));
  adm('GET', '/v1/admin/b7/media/stream-access', 'audit.view', async (x) => S.b7StreamAccessAudit.report(x.principal, { sessionId: x.query.sessionId, viewer: x.query.viewer, sinceIso: x.query.since }));
  adm('GET', '/v1/admin/b7/media/stream-access/anomalies', 'audit.view', async (x) => S.b7StreamAccessAudit.anomalies(x.principal, { sinceIso: x.query.since }));
  adm('GET', '/v1/admin/b7/media/pairing/stats', 'ops.manage', async (x) => S.b7PairingExpiry.stats(x.principal));
  adm('GET', '/v1/admin/b7/media/pairing/:id/audit', 'session.view', async (x) => S.b7PairingSecurity.audit(x.params.id));
  adm('GET', '/v1/admin/b7/media/browsers', 'report.view', async () => ({ browsers: await S.b7CapabilityDiagnostics.fleet() }));
  adm('POST', '/v1/admin/b7/media/live-view-check', 'session.view', async (x) => S.b7LiveViewAuthz.decide(x.principal, need(x.body.sessionId, 'sessionId'), need(x.body.kind, 'kind'), { purpose: x.body.purpose }));

  //  database, authentication, security audits
  adm('GET', '/v1/admin/b7/db/migrations', 'ops.manage', async (x) => S.b7MigrationInventory.verify(x.principal));
  adm('GET', '/v1/admin/b7/db/migrations/:name/diagnose', 'recovery.manage', async (x) => S.b7MigrationRecovery.diagnose(x.principal, x.params.name));
  adm('POST', '/v1/admin/b7/db/migrations/analyse', 'ops.manage', async (x) => S.b7MigrationCompatibility.analyse(String(need(x.body.sql, 'sql')).slice(0, 200000)));
  adm('GET', '/v1/admin/b7/db/pool', 'ops.manage', async (x) => ({ check: await S.b7PoolMonitor.check({ raise: false }), observability: await S.b7PoolObservability.report(x.principal) }));
  adm('GET', '/v1/admin/b7/db/transactions', 'ops.manage', async (x) => S.b7TransactionAudit.scan(x.principal));
  adm('GET', '/v1/admin/b7/db/referential', 'ops.manage', async (x) => S.b7ReferentialSweep.sweep(x.principal));
  adm('GET', '/v1/admin/b7/db/duplicates', 'ops.manage', async (x) => S.b7DuplicateRecords.scan(x.principal));
  adm('GET', '/v1/admin/b7/db/reconcile', 'sessions.reconcile', async (x) => S.b7DataReconciliation.run(x.principal));
  adm('GET', '/v1/admin/b7/auth/object-level', 'security.manage', async (x) => S.b7ObjectAuthzAudit.audit(x.principal));
  adm('GET', '/v1/admin/b7/auth/institution-isolation', 'security.manage', async (x) => S.b7InstitutionIsolation.scan(x.principal));
  adm('GET', '/v1/admin/b7/auth/exam-scope', 'security.manage', async (x) => S.b7ExamScope.scan(x.principal));
  adm('GET', '/v1/admin/b7/auth/csrf', 'security.manage', async (x) => S.b7Csrf.assessment(x.principal));
  adm('POST', '/v1/admin/b7/auth/validate-claims', 'security.manage', async (x) => S.b7TokenClaims.validate(x.body.claims, { audience: x.body.audience, issuer: x.body.issuer }));
  adm('POST', '/v1/admin/b7/auth/cookie-check', 'security.manage', async (x) => S.b7CookiePolicy.validate(String(need(x.body.header, 'header'))));
  adm('GET', '/v1/admin/b7/security/access-control', 'security.manage', async (x) => { const r = S.b7AccessControlAudit.audit(x.principal); return { routes: r.routes, findings: r.findings, highSeverity: r.highSeverity }; });
  adm('GET', '/v1/admin/b7/security/injection-scan', 'security.manage', async (x) => S.b7InjectionScan.scan(x.principal));
  adm('POST', '/v1/admin/b7/security/rate-limit-test', 'security.manage', async (x) => S.b7RateLimitBypass.run(x.principal, x.body || {}), { stepUp: 'security_test' });
  adm('POST', '/v1/admin/b7/security/race-test', 'security.manage', async (x) => S.b7RaceTests.scenarios(x.principal), { stepUp: 'security_test' });
  adm('POST', '/v1/admin/b7/security/escalation-test', 'security.manage', async (x) => S.b7PrivilegeEscalation.run(x.principal, x.body || {}), { stepUp: 'security_test' });
  adm('GET', '/v1/admin/b7/security/upload-test', 'security.manage', async (x) => S.b7UploadVulnerability.run(x.principal));
  adm('GET', '/v1/admin/b7/security/keys', 'security.manage', async (x) => S.b7KeyManagement.check(x.principal));
  adm('GET', '/v1/admin/b7/security/events', 'security.manage', async (x) => S.b7SecurityEvents.summary(x.principal));
  adm('POST', '/v1/admin/b7/security/incidents/:id/start', 'security.manage', async (x) => S.b7SecurityIncidents.start(x.principal, x.params.id));
  adm('POST', '/v1/admin/b7/security/incidents/:id/steps', 'security.manage', async (x) => S.b7SecurityIncidents.complete(x.principal, x.params.id, x.body.step));
  adm('POST', '/v1/admin/b7/security/incidents/:id/transition', 'security.manage', async (x) => S.b7SecurityIncidents.transition(x.principal, x.params.id, x.body.to, x.body.note));
  adm('GET', '/v1/admin/b7/security/incidents/:id', 'security.manage', async (x) => S.b7SecurityIncidents.view(x.params.id));
  adm('GET', '/v1/admin/b7/security/body-limits', 'security.manage', async (x) => S.b7BodyLimits.audit(x.principal));
  adm('POST', '/v1/admin/b7/security/alert-routes', 'security.manage', async (x) => S.b7AlertRouting.add(x.principal, x.body));
  adm('GET', '/v1/admin/b7/security/alert-routes', 'security.manage', async () => ({ routes: await S.b7AlertRouting.routes() }));

  //  AI model operations
  adm('POST', '/v1/admin/b7/ai/models/:id/verify-file', 'models.manage', async (x) => S.b7ModelProvenanceCheck.verifyFile(x.principal, x.params.id, need(x.body.filePath, 'filePath')));
  adm('GET', '/v1/admin/b7/ai/calibration', 'ai.eval', async (x) => S.b7Calibration.evaluate(x.principal, { kind: x.query.kind }));
  adm('GET', '/v1/admin/b7/ai/fairness', 'ai.eval', async (x) => S.b7ModelFairness.evaluate(x.principal, { kind: x.query.kind }));
  adm('GET', '/v1/admin/b7/ai/minimisation-audit', 'privacy.manage', async (x) => S.b7InferenceMinimization.audit(x.principal));
  adm('GET', '/v1/admin/b7/ai/cost', 'report.view', async (x) => S.b7AiCost.report(x.principal, { by: x.query.by || 'exam', sinceIso: x.query.since }));
  adm('GET', '/v1/admin/b7/ai/health', 'models.manage', async () => ({ models: await S.b7ModelHealth.overview() }));
  adm('GET', '/v1/admin/b7/ai/errors', 'ai.eval', async () => ({ spikes: await S.b7ModelErrors.detect() }));
  adm('GET', '/v1/admin/b7/ai/queue', 'models.manage', async () => S.b7InferencePriority.stats());

  //  observability and operations
  adm('GET', '/v1/admin/b7/metrics', 'ops.manage', async () => ({ raw: Buffer.from(await S.b7Metrics.render()), contentType: 'text/plain; version=0.0.4; charset=utf-8', headers: { 'cache-control': 'no-store' } }));
  adm('GET', '/v1/admin/b7/slis', 'report.view', async (x) => ({ indicators: await S.b7Slis.all(x.principal) }));
  adm('GET', '/v1/admin/b7/slos', 'report.view', async (x) => S.b7Slos.evaluate(x.principal));
  adm('PUT', '/v1/admin/b7/slos/:sli', 'ops.manage', async (x) => S.b7Slos.set(x.principal, x.params.sli, Number(x.body.target), x.body.windowDays === undefined ? 30 : Number(x.body.windowDays)));
  adm('GET', '/v1/admin/b7/uploads/report', 'report.view', async (x) => S.b7UploadMonitoring.report(x.principal));
  adm('GET', '/v1/admin/b7/notifications/report', 'notifications.manage', async (x) => S.b7NotificationMonitoring.report(x.principal));
  adm('GET', '/v1/admin/b7/notifications/providers', 'notifications.manage', async (x) => ({ providers: await S.b7ProviderHealth.status(x.principal) }));
  adm('POST', '/v1/admin/b7/notifications/providers/probe', 'notifications.manage', async () => ({ probes: await S.b7ProviderHealth.probe() }));
  adm('POST', '/v1/admin/b7/escalation/tick', 'ops.manage', async () => S.b7AlertEscalation.tick());
  adm('GET', '/v1/admin/b7/escalation/policy', 'ops.manage', async () => ({ levels: await S.b7AlertEscalation.policy() }));
  adm('PUT', '/v1/admin/b7/escalation/policy/:severity/:level', 'ops.manage', async (x) => S.b7AlertEscalation.setLevel(x.principal, x.params.severity, Number(x.params.level), Number(x.body.afterMinutes), x.body.target));
  adm('POST', '/v1/admin/b7/escalation/alerts/:id/acknowledge', 'ops.manage', async (x) => S.b7AlertEscalation.acknowledge(x.principal, x.params.id));
  adm('GET', '/v1/admin/b7/runbooks', 'ops.manage', async () => ({ runbooks: await S.b7Runbooks.list(), gaps: await S.b7Runbooks.gaps() }));
  adm('POST', '/v1/admin/b7/runbooks', 'ops.manage', async (x) => S.b7Runbooks.upsert(x.principal, x.body));
  adm('GET', '/v1/admin/b7/runbooks/:code', 'ops.manage', async (x) => S.b7Runbooks.get(x.params.code));
  adm('POST', '/v1/admin/b7/runbooks/:code/reviewed', 'ops.manage', async (x) => S.b7Runbooks.markReviewed(x.principal, x.params.code, { drilled: x.body.drilled === true }));
  adm('POST', '/v1/admin/b7/runbooks/:code/runs', 'ops.manage', async (x) => S.b7RunbookRuns.start(x.principal, x.params.code, { alertId: x.body.alertId }));
  // G6: follow a runbook run. The service could start, step and finish a run but nothing could read one back.
  adm('GET', '/v1/admin/b7/runbook-runs', 'ops.manage', async (x) => ({ runs: await S.b7RunbookRuns.recent(Number(x.query.limit) || 20) }), { query: { limit: { type: 'int', min: 1, max: 100 } } });
  adm('GET', '/v1/admin/b7/runbook-runs/:id', 'ops.manage', async (x) => {
    const run = (await ctx.db.query('SELECT id, runbook_code, alert_id, started_by, started_at, finished_at, outcome, steps_done FROM b7_runbook_runs WHERE id=$1', [x.params.id])).rows[0];
    if (!run) throw notFound('No such run');
    const rb = await S.b7Runbooks.get(run.runbook_code);
    let done = []; try { done = typeof run.steps_done === 'string' ? JSON.parse(run.steps_done) : run.steps_done || []; } catch { done = []; }
    return { run: { ...run, steps_done: undefined }, title: rb.title, steps: rb.steps.map((text, index) => ({ index, text, done: done.find((d) => d.index === index) || null })) };
  });
  adm('POST', '/v1/admin/b7/runbooks/import', 'ops.manage', async (x) => S.b7Runbooks.importMarkdown(x.principal));
  adm('POST', '/v1/admin/b7/runbook-runs/:id/steps/:index', 'ops.manage', async (x) => S.b7RunbookRuns.complete(x.principal, x.params.id, Number(x.params.index), x.body.note));
  adm('POST', '/v1/admin/b7/runbook-runs/:id/finish', 'ops.manage', async (x) => S.b7RunbookRuns.finish(x.principal, x.params.id, x.body.outcome));
  adm('POST', '/v1/admin/b7/oncall', 'ops.manage', async (x) => S.b7OnCall.add(x.principal, x.body));
  adm('GET', '/v1/admin/b7/oncall', 'ops.manage', async (x) => ({ roster: await S.b7OnCall.roster(), gaps: await S.b7OnCall.gaps(x.principal) }));
  adm('PUT', '/v1/admin/b7/dependencies', 'ops.manage', async (x) => S.b7Dependencies.upsert(x.principal, x.body));
  adm('GET', '/v1/admin/b7/dependencies', 'ops.manage', async (x) => ({ dependencies: await S.b7Dependencies.list(), review: await S.b7Dependencies.review(x.principal) }));

  //  QA and performance
  adm('POST', '/v1/admin/b7/qa/authz-baseline', 'qa.verify', async (x) => S.b7AuthzRegression.approve(x.principal));
  adm('GET', '/v1/admin/b7/qa/authz-baseline', 'qa.verify', async (x) => S.b7AuthzRegression.compare(x.principal));
  adm('GET', '/v1/admin/b7/qa/lifecycle', 'qa.verify', async (x) => S.b7LifecycleTests.run(x.principal));
  adm('POST', '/v1/admin/b7/qa/concurrency', 'qa.verify', async (x) => S.b7ConcurrencyTests.run(x.principal));
  adm('GET', '/v1/admin/b7/qa/migrations', 'qa.verify', async (x) => S.b7MigrationTests.run(x.principal));
  adm('POST', '/v1/admin/b7/qa/test-runs', 'qa.verify', async (x) => S.b7TestProvenance.record(x.principal, { tap: x.body.tap, command: x.body.command }));
  adm('GET', '/v1/admin/b7/qa/test-runs', 'qa.verify', async () => ({ runs: await S.b7TestProvenance.list() }));
  adm('GET', '/v1/admin/b7/qa/regression', 'qa.verify', async (x) => (x.query.from && x.query.to ? S.b7RegressionComparison.compare(x.principal, x.query.from, x.query.to) : S.b7RegressionComparison.latestPair(x.principal)));
  adm('POST', '/v1/admin/b7/qa/acceptance', 'qa.verify', async (x) => S.b7Acceptance.add(x.principal, x.body));
  adm('GET', '/v1/admin/b7/qa/acceptance', 'qa.verify', async (x) => S.b7Acceptance.verify(x.principal));
  adm('POST', '/v1/admin/b7/perf/benchmarks', 'perf.run', async (x) => S.b7Benchmarks.run(x.principal, { label: x.body.label, only: x.body.only }));
  adm('GET', '/v1/admin/b7/perf/benchmarks', 'perf.run', async (x) => S.b7Benchmarks.compare(x.principal));
  adm('POST', '/v1/admin/b7/perf/backpressure', 'perf.run', async (x) => S.b7BackpressureTests.run(x.principal, x.body || {}));
  adm('POST', '/v1/admin/b7/perf/api-concurrency', 'perf.run', async (x) => S.b7ApiConcurrency.run(x.principal, x.body || {}));
  adm('POST', '/v1/admin/b7/perf/soak', 'perf.run', async (x) => S.b7SoakAnalysis.run(x.principal, x.body || {}));

  //  evidence
  adm('GET', '/v1/admin/b7/evidence/uploads/stale', 'evidence.admin', async (x) => S.b7UploadRecovery.stale(x.principal));
  adm('GET', '/v1/admin/b7/evidence/:id/upload-plan', 'evidence.admin', async (x) => S.b7UploadRecovery.plan(x.principal, x.params.id));
  adm('POST', '/v1/admin/b7/evidence/:id/upload-repair', 'evidence.admin', async (x) => S.b7UploadRecovery.repair(x.principal, x.params.id));
  adm('POST', '/v1/admin/b7/evidence/:id/scan', 'evidence.admin', async (x) => S.b7UploadScan.scanEvidence(x.principal, x.params.id));
  adm('POST', '/v1/admin/b7/evidence/:id/restore', 'evidence.admin', async (x) => S.b7SelectiveRestore.restore(x.principal, x.params.id, need(x.body.backupDir, 'backupDir'), { force: x.body.force === true }), { stepUp: 'evidence_restore' });
  adm('GET', '/v1/admin/b7/evidence/:id/lifecycle', 'evidence.admin', async (x) => ({ state: await S.b7EvidenceLifecycle.stateOf(x.params.id), history: await S.b7EvidenceLifecycle.history(x.params.id), transitions: S.b7EvidenceLifecycle.transitions() }));
  adm('GET', '/v1/admin/b7/evidence/census', 'evidence.admin', async (x) => S.b7EvidenceLifecycle.census(x.principal));
  adm('GET', '/v1/admin/b7/evidence/:id/provenance', 'evidence.admin', async (x) => S.b7Provenance.timeline(x.params.id));
  adm('GET', '/v1/admin/b7/evidence/derivatives/outstanding', 'evidence.admin', async (x) => ({ items: await S.b7DeletionPropagation.outstanding(x.principal) }));
  adm('GET', '/v1/admin/b7/evidence/storage-providers', 'evidence.admin', async () => ({ providers: S.b7StorageProviders.names(), filesystem: await S.b7StorageProviders.verifyRoundTrip(S.b7StorageProviders.get('filesystem')) }));

  //  sessions and incidents
  adm('POST', '/v1/admin/b7/sessions/expiry-reconcile', 'sessions.reconcile', async (x) => S.b7ExpiryReconciliation.reconcile(x.principal, { dryRun: x.body.dryRun !== false }));
  adm('GET', '/v1/admin/b7/sessions/finalization', 'sessions.reconcile', async (x) => S.b7FinalizationRecovery.scan(x.principal));
  adm('POST', '/v1/admin/b7/sessions/:id/finalization-repair', 'sessions.reconcile', async (x) => S.b7FinalizationRecovery.repair(x.principal, x.params.id));
  add('POST', '/v1/sessions/:id/time-credit', { auth: 'jwt', perm: 'interruption.record' }, async (x) => S.b7NetworkRecovery.credit(x.principal, x.params.id, need(x.body.interruptionId, 'interruptionId'), { creditMs: x.body.creditMs, reason: x.body.reason }));
  add('POST', '/v1/sessions/:id/recovery-requests', { auth: 'jwt', perm: 'session.reconnect.assist' }, async (x) => S.b7RecoveryAuth.request(x.principal, x.params.id, x.body.kind, x.body.reason));
  add('POST', '/v1/recovery-requests/:id/decision', { auth: 'jwt', anyRole: true }, async (x) => S.b7RecoveryAuth.decide(x.principal, x.params.id, x.body.approve === true, x.body.note));
  add('GET', '/v1/recovery-requests/pending', { auth: 'jwt', anyRole: true }, async (x) => ({ requests: await S.b7RecoveryAuth.pending(x.principal) }));
  adm('GET', '/v1/incidents/:id/duplicates', 'incident.manage', async (x) => ({ candidates: await S.b7IncidentDedup.candidates(x.query.sessionId, { classification: x.query.classification }) }));
  adm('POST', '/v1/incidents/:id/merge-links', 'incident.manage', async (x) => S.b7IncidentDedup.merge(x.principal, x.params.id, x.body));
  adm('POST', '/v1/sessions/:id/incident-suggestions', 'incident.open', async (x) => S.b7IncidentCorrelation.suggest(x.principal, x.params.id));
  adm('POST', '/v1/incident-suggestions/:id/accept', 'incident.open', async (x) => S.b7IncidentCorrelation.accept(x.principal, x.params.id, x.body.summary));
  adm('POST', '/v1/incident-suggestions/:id/reject', 'incident.open', async (x) => S.b7IncidentCorrelation.reject(x.principal, x.params.id));
  adm('POST', '/v1/incidents/:id/reviewer-suggestion', 'incident.manage', async (x) => S.b7ReviewerBalance.suggest(x.principal, x.params.id, x.body.pool));
  adm('POST', '/v1/incidents/:id/appeal-acknowledgement', 'appeal.manage', async (x) => S.b7AppealAck.acknowledge(x.principal, x.params.id, { message: x.body.message }));
  adm('GET', '/v1/appeals/overdue-acknowledgements', 'appeal.manage', async (x) => ({ overdue: await S.b7AppealAck.overdue(x.principal) }));
  adm('GET', '/v1/incidents/:id/preservation', 'incident.manage', async (x) => S.b7AppealPreservation.status(x.params.id));
  adm('POST', '/v1/incidents/:id/export', 'evidence.export', async (x) => S.b7CaseExport.export(x.principal, x.params.id, { purpose: x.body.purpose, anonymise: x.body.anonymise === true }), { stepUp: 'case_export' });

  //  deployment
  adm('GET', '/v1/admin/b7/releases', 'release.manage', async () => ({ running: S.b7Releases.running(), current: await S.b7Releases.current(), drift: await S.b7Releases.drift(), history: await S.b7Releases.history() }));
  adm('POST', '/v1/admin/b7/releases', 'release.manage', async (x) => S.b7Releases.record(x.principal, x.body));
  adm('GET', '/v1/admin/b7/releases/rollback-plan', 'release.manage', async (x) => S.b7Rollback.plan(x.principal, need(x.query.to, 'to')));
  adm('POST', '/v1/admin/b7/releases/:version/rolled-back', 'release.manage', async (x) => S.b7Rollback.markRolledBack(x.principal, x.params.version));
  adm('POST', '/v1/admin/b7/backups/encrypted', 'backup.access', async (x) => { const dir = need(x.body.dir, 'dir'); const r = await S.b7EncryptedBackup.create(x.principal, dir); return { ...r, verification: S.b7EncryptedBackup.verify(dir) }; }, { stepUp: 'backup_create' });
  adm('POST', '/v1/admin/b7/backups/encrypted/schedule', 'backup.access', async (x) => S.b7EncryptedBackup.schedule(x.principal, { everyHours: x.body.everyHours }));
  adm('POST', '/v1/admin/b7/dr-runbook', 'ops.manage', async (x) => S.b7DrRunbook.store(x.principal, x.body || {}));
  adm('GET', '/v1/admin/b7/dr-runbook', 'ops.manage', async (x) => S.b7DrRunbook.generate({ rtoMinutes: x.query.rto ? Number(x.query.rto) : undefined, rpoMinutes: x.query.rpo ? Number(x.query.rpo) : undefined, backupIntervalMinutes: x.query.backupInterval ? Number(x.query.backupInterval) : undefined }));

  //  support console (UI-SUP): every view is audited with its stated reason
  const audited = (action, type, idOf) => async (x, fn) => { const out = await fn(); await S.b7SupAudit.record(x.principal, action, type, idOf(x), { reason: String(x.query.reason || x.body?.reason || '').slice(0, 200) }); return out; };
  const viewSession = audited('view_session', 'session', (x) => x.params.id);
  sup('GET', '/v1/support/queue', async (x) => S.b7SupQueue.list(x.principal));
  sup('GET', '/v1/support/lookup', async (x) => S.b7SupLookup.find(x.principal, { sessionId: x.query.sessionId, studentRef: x.query.studentRef, examId: x.query.examId }));
  sup('GET', '/v1/support/sessions/:id', async (x) => viewSession(x, () => S.b7SupLookup.detail(x.principal, x.params.id)));
  sup('GET', '/v1/support/sessions/:id/connectivity', async (x) => viewSession(x, () => S.b7SupConnectivity.diagnose(x.principal, x.params.id)));
  sup('GET', '/v1/support/sessions/:id/devices', async (x) => viewSession(x, () => S.b7SupDeviceCheck.check(x.principal, x.params.id)));
  sup('GET', '/v1/support/sessions/:id/uploads', async (x) => viewSession(x, () => S.b7SupUploads.diagnose(x.principal, x.params.id)));
  sup('GET', '/v1/support/sessions/:id/integration', async (x) => viewSession(x, () => S.b7SupIntegration.forSession(x.principal, x.params.id)));
  sup('GET', '/v1/support/integration/overview', async (x) => S.b7SupIntegration.overview(x.principal));
  sup('GET', '/v1/support/jobs/failures', async (x) => S.b7SupJobs.failures(x.principal, { type: x.query.type }));
  sup('GET', '/v1/support/candidates/:ref/notifications', async (x) => S.b7SupNotifications.forCandidate(x.principal, x.params.ref));
  sup('POST', '/v1/support/sessions/:id/recovery-requests', async (x) => S.b7SupRecovery.request(x.principal, x.params.id, x.body.kind, x.body.reason));
  sup('GET', '/v1/support/recovery-requests', async (x) => S.b7SupRecovery.mine(x.principal, x.query.sessionId));
  sup('POST', '/v1/support/escalations', async (x) => S.b7SupEscalation.create(x.principal, x.body));
  sup('GET', '/v1/support/escalations', async (x) => ({ escalations: await S.b7SupEscalation.list(x.principal, { status: x.query.status }) }));
  sup('GET', '/v1/support/escalations/:id', async (x) => S.b7SupEscalation.diagnostics(x.principal, x.params.id));
  adm('POST', '/v1/admin/b7/support/escalations/:id/status', 'ops.manage', async (x) => S.b7SupEscalation.update(x.principal, x.params.id, x.body.status));
  sup('POST', '/v1/support/notes', async (x) => S.b7SupNotes.add(x.principal, x.body));
  sup('GET', '/v1/support/notes/:ticketRef', async (x) => ({ notes: await S.b7SupNotes.list(x.principal, x.params.ticketRef), codes: S.b7SupNotes.codes() }));
  sup('GET', '/v1/support/status', async (x) => S.b7SupOutage.current(x.principal));
  sup('GET', '/v1/support/audit', async (x) => S.b7SupAudit.list(x.principal, { actor: x.query.actor }));
  adm('GET', '/v1/admin/b7/support/audit-patterns', 'audit.view', async (x) => S.b7SupAudit.patterns(x.principal));
}
