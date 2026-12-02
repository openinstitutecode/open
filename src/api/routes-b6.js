import { badRequest } from '../kernel/errors.js';

/** Batch 6 routes: shape checks only; every rule and every authorisation beyond the declared permission lives in the feature service. */
export function addB6Routes(add, ctx) {
  const S = ctx.svc;
  const adm = (method, path, perm, handler, opts = {}) => add(method, path, { auth: 'jwt', perm, ...opts }, handler);
  const run = (name) => async (x) => S[name].run(x.principal, x.body || {});

  // ── database ──
  adm('GET', '/v1/admin/b6/versions/:entity/:id', 'ops.manage', async (x) => { const v = await S.b6Occ.version(x.params.entity, x.params.id); return { version: v, etag: S.b6Occ.etag(x.params.entity, x.params.id, v) }; });
  adm('GET', '/v1/admin/b6/query-timeouts', 'ops.manage', async () => ({ recent: await S.b6QueryTimeout.recent(), summary: await S.b6QueryTimeout.summary() }));
  adm('POST', '/v1/admin/b6/readonly-query', 'ops.manage', async (x) => S.b6ReadWriteSeparation.readOnly(x.principal, x.body.sql, x.body.params || [], { limit: x.body.limit }));
  // ── authentication and access ──
  add('POST', '/v1/auth/logout', { auth: 'jwt', anyRole: true, mfaExempt: true }, async (x) => S.b6TokenRevocation.logout(x.principal, { allDevices: x.body.allDevices === true }));
  adm('POST', '/v1/admin/b6/force-logout', 'security.manage', async (x) => S.b6TokenRevocation.forceLogout(x.principal, x.body.userRef, x.body.reason), { stepUp: 'force_logout' });
  adm('POST', '/v1/admin/b6/step-up', 'ops.manage', async (x) => S.b6StepUp.grant(x.principal, x.body), { mfaExempt: false });
  adm('POST', '/v1/admin/b6/service-credentials', 'security.manage', async (x) => S.b6ServiceCredentials.mint(x.principal, x.body), { stepUp: 'mint_service_credential' });
  adm('GET', '/v1/admin/b6/service-credentials', 'security.manage', async () => ({ credentials: await S.b6ServiceCredentials.list() }));
  adm('POST', '/v1/admin/b6/service-credentials/:jti/revoke', 'security.manage', async (x) => S.b6ServiceCredentials.revoke(x.principal, x.params.jti, x.body.reason));
  adm('GET', '/v1/admin/b6/secret-rotations', 'security.manage', async () => ({ rotations: await S.b6SecretRotation.status() }));
  adm('POST', '/v1/admin/b6/secret-rotations/:name/stage', 'security.manage', async (x) => S.b6SecretRotation.stage(x.principal, x.params.name, x.body.secret), { stepUp: 'rotate_secret' });
  adm('POST', '/v1/admin/b6/secret-rotations/:name/activate', 'security.manage', async (x) => S.b6SecretRotation.activate(x.principal, x.params.name, x.body.fingerprint, { overlapMinutes: x.body.overlapMinutes }), { stepUp: 'rotate_secret' });
  adm('POST', '/v1/admin/b6/secret-rotations/:name/retire', 'security.manage', async (x) => S.b6SecretRotation.retire(x.principal, x.params.name, x.body.fingerprint));
  adm('POST', '/v1/admin/b6/integration-rotation/self-test', 'security.manage', async (x) => S.b6IntegrationRotation.selfTest(x.principal, x.body.fingerprint));
  adm('GET', '/v1/admin/b6/auth-anomalies', 'security.manage', async (x) => ({ recent: await S.b6AuthAnomalies.recent({ kind: x.query.kind }), summary: await S.b6AuthAnomalies.summary() }));
  adm('GET', '/v1/admin/b6/enumeration-signals', 'security.manage', async () => ({ signals: await S.b6EnumProtection.signals() }));
  add('POST', '/v1/admin/b6/break-glass', { auth: 'jwt', anyRole: true }, async (x) => S.b6BreakGlass.request(x.principal, x.body));
  adm('POST', '/v1/admin/b6/break-glass/:id/decision', 'breakglass.approve', async (x) => S.b6BreakGlass.decide(x.principal, x.params.id, x.body), { stepUp: 'approve_break_glass' });
  add('POST', '/v1/admin/b6/break-glass/:id/end', { auth: 'jwt', anyRole: true }, async (x) => S.b6BreakGlass.end(x.principal, x.params.id));
  adm('GET', '/v1/admin/b6/break-glass', 'breakglass.approve', async (x) => ({ grants: await S.b6BreakGlass.list(x.query.status) }));
  adm('POST', '/v1/admin/b6/backup-grants', 'backup.access', async (x) => S.b6BackupAccess.grant(x.principal, x.body.grantee, x.body), { stepUp: 'backup_grant' });
  adm('POST', '/v1/admin/b6/backup-access/authorize', 'ops.manage', async (x) => S.b6BackupAccess.authorize(x.principal, x.body.action));
  adm('GET', '/v1/admin/b6/backup-access/log', 'backup.access', async () => ({ log: await S.b6BackupAccess.log() }));
  // ── evidence ──
  adm('GET', '/v1/admin/b6/quarantine', 'security.manage', async (x) => ({ items: await S.b6Quarantine.list(x.query.state || 'quarantined') }));
  adm('POST', '/v1/admin/b6/quarantine/:evidenceId/decision', 'security.manage', async (x) => S.b6Quarantine.decide(x.principal, x.params.evidenceId, x.body));
  adm('POST', '/v1/admin/b6/evidence-keys/rotate', 'security.manage', async (x) => S.b6EvidenceKeyRotation.rotate(x.principal, x.body), { stepUp: 'rotate_evidence_keys' });
  adm('GET', '/v1/admin/b6/evidence-keys/rotations', 'security.manage', async () => ({ pending: await S.b6EvidenceKeyRotation.pending(), history: await S.b6EvidenceKeyRotation.history() }));
  adm('POST', '/v1/evidence/:id/download-ticket', 'evidence.export', async (x) => S.b6DownloadTickets.issue(x.principal, x.params.id, x.body));
  adm('POST', '/v1/evidence-downloads/redeem', 'evidence.export', async (x) => S.b6DownloadTickets.redeem(x.principal, x.body.ticket, x.ip));
  adm('GET', '/v1/admin/b6/evidence-abuse', 'security.manage', async (x) => ({ signals: await S.b6EvidenceAbuse.list(x.query.status || 'open') }));
  adm('POST', '/v1/admin/b6/evidence-abuse/scan', 'security.manage', async () => S.b6EvidenceAbuse.detect());
  adm('POST', '/v1/admin/b6/evidence-abuse/:id/review', 'security.manage', async (x) => S.b6EvidenceAbuse.review(x.principal, x.params.id, x.body.dismiss === true));
  // ── candidate-side media (signed in-exam requests) ──
  add('POST', '/v1/live/media-stats', { auth: 'session', action: 'send_events', allowCompanion: true, rate: 'session' }, async (x) => S.b6MediaHealth.ingest(x.session, x.body));
  add('POST', '/v1/live/media/:kind/connected', { auth: 'session', action: 'send_events', allowCompanion: true }, async (x) => S.b6ReconnectBackoff.succeeded(x.session.id, x.params.kind));
  add('POST', '/v1/live/microphone/recovery', { auth: 'session', action: 'send_events', rate: 'session' }, async (x) => S.b6MicRecovery.guide(x.session, { permission: x.body.permission, userAgent: x.headers['user-agent'] }));
  add('POST', '/v1/live/microphone/recovery/:id/confirm', { auth: 'session', action: 'send_events' }, async (x) => S.b6MicRecovery.confirm(x.session, x.params.id));
  // ── media operations ──
  adm('GET', '/v1/admin/b6/media/capacity', 'live.board.view', async () => S.b6MediaCapacity.snapshot());
  adm('GET', '/v1/admin/b6/media/health', 'live.board.view', async (x) => S.b6MediaMonitoring.report({ sinceMs: Number(x.query.sinceMs) || undefined }));
  adm('GET', '/v1/sessions/:id/media-health', 'live.media.view', async (x) => ({ streams: await S.b6MediaHealth.status(x.params.id), reconnects: await S.b6ReconnectBackoff.state(x.params.id) }));
  adm('POST', '/v1/admin/b6/media/cleanup', 'ops.manage', async () => S.b6AbandonedStreams.run());
  // ── models ──
  adm('GET', '/v1/admin/b6/ai/inference', 'models.manage', async (x) => ({ models: await S.b6InferenceMetrics.report({ model: x.query.model, sinceMs: Number(x.query.sinceMs) || undefined }) }));
  adm('GET', '/v1/admin/b6/ai/monitoring', 'models.manage', async () => S.b6AiMonitoring.report());
  adm('GET', '/v1/admin/b6/resources', 'ops.manage', async () => ({ now: await S.b6ResourceMonitor.record(), history: await S.b6ResourceMonitor.history(30) }));
  adm('POST', '/v1/admin/b6/ai/drift/baseline', 'models.manage', async (x) => S.b6ModelDrift.setBaseline(x.principal, x.body));
  adm('POST', '/v1/admin/b6/ai/drift/check', 'models.manage', async (x) => S.b6ModelDrift.check(x.body));
  adm('GET', '/v1/admin/b6/ai/drift/:model', 'models.manage', async (x) => ({ history: await S.b6ModelDrift.history(x.params.model) }));
  adm('POST', '/v1/admin/b6/datasets', 'datasets.manage', async (x) => S.b6DatasetGovernance.register(x.principal, x.body));
  adm('GET', '/v1/admin/b6/datasets', 'datasets.manage', async () => ({ datasets: await S.b6DatasetGovernance.list() }));
  adm('POST', '/v1/admin/b6/datasets/:id/grants', 'datasets.manage', async (x) => S.b6DatasetGovernance.grant(x.principal, x.params.id, x.body));
  adm('POST', '/v1/admin/b6/dataset-grants/:id/revoke', 'datasets.manage', async (x) => S.b6DatasetGovernance.revoke(x.principal, x.params.id));
  adm('POST', '/v1/admin/b6/datasets/:id/access', 'models.manage', async (x) => S.b6DatasetGovernance.access(x.principal, x.params.id, x.body.action));
  adm('GET', '/v1/admin/b6/datasets/:id/access-log', 'datasets.manage', async (x) => ({ log: await S.b6DatasetGovernance.accessLog(x.params.id) }));
  // ── incidents and notifications ──
  adm('GET', '/v1/incidents/:id/evidence-completeness', 'incident.review', async (x) => S.b6EvidenceCompleteness.check(x.principal, x.params.id));
  adm('GET', '/v1/incidents/:id/appeal-history', 'incident.review', async (x) => ({ submissions: await S.b6AppealDuplicates.forIncident(x.params.id) }));
  adm('GET', '/v1/admin/b6/reviewer-disagreement', 'incident.govern', async (x) => S.b6ReviewerDisagreement.report(x.principal, { sinceDays: Number(x.query.sinceDays) || undefined, minCases: Number(x.query.minCases) || undefined }));
  adm('GET', '/v1/admin/b6/notification-costs', 'notifications.manage', async () => ({ usage: await S.b6NotificationCosts.usage() }));
  adm('PUT', '/v1/admin/b6/notification-budgets/:channel', 'notifications.manage', async (x) => S.b6NotificationCosts.setBudget(x.principal, x.params.channel, x.body.monthlyLimit, x.body.currency));
  // ── security tooling ──
  adm('POST', '/v1/admin/b6/environments/declare', 'security.manage', async (x) => S.b6EnvSeparation.declare(x.principal, x.body.env));
  adm('GET', '/v1/admin/b6/environments/check', 'security.manage', async () => S.b6EnvSeparation.check());
  adm('POST', '/v1/admin/b6/advisories', 'security.manage', async (x) => S.b6DependencyScan.importAdvisories(x.principal, x.body.advisories, x.body.source));
  adm('POST', '/v1/admin/b6/dependency-scan', 'security.manage', async (x) => S.b6DependencyScan.scan(x.principal));
  adm('GET', '/v1/admin/b6/dependency-findings', 'security.manage', async () => S.b6QaDependencyWorkflow.report());
  adm('POST', '/v1/admin/b6/dependency-findings/:id/triage', 'security.manage', async (x) => S.b6QaDependencyWorkflow.triage(x.principal, x.params.id, x.body));
  adm('POST', '/v1/admin/b6/scans/secrets', 'security.manage', async () => S.b6SecretScan.scan());
  adm('POST', '/v1/admin/b6/scans/xss', 'security.manage', async () => S.b6XssScan.scan());
  adm('POST', '/v1/admin/b6/scans/client-secrets', 'security.manage', async () => S.b6ClientSecrets.scan());
  adm('POST', '/v1/admin/b6/scans/route-permissions', 'security.manage', async () => S.b6RouteConsistency.check());
  adm('POST', '/v1/admin/b6/scans/test-data', 'security.manage', async () => S.b6TestDataIsolation.scan());
  adm('GET', '/v1/admin/b6/diagnostics', 'diag.export', async (x) => S.b6DiagnosticExport.build(x.principal));
  // ── observability ──
  adm('GET', '/v1/admin/b6/latency', 'ops.manage', async (x) => ({ routes: S.b6ApiLatency.snapshot({ minCount: Number(x.query.minCount) || 1 }).slice(0, 100) }));
  adm('GET', '/v1/admin/b6/logs', 'ops.manage', async (x) => ({ lines: S.b6Logs.recent({ correlationId: x.query.correlationId, level: x.query.level }) }));
  adm('GET', '/v1/admin/b6/load-shedding', 'ops.manage', async () => S.b6LoadShedding.state());
  // ── release engineering and recovery ──
  adm('POST', '/v1/admin/b6/build-manifests', 'release.manage', async (x) => S.b6ReproducibleBuild.record(x.principal, x.body));
  // G6: the recorded builds, newest first, so one can be chosen to verify instead of typing an id.
  adm('GET', '/v1/admin/b6/build-manifests', 'release.manage', async () => ({ manifests: await S.b6ReproducibleBuild.list() }));
  adm('GET', '/v1/admin/b6/build-manifests/:id/verify', 'release.manage', async (x) => S.b6ReproducibleBuild.verify(x.params.id));
  adm('POST', '/v1/admin/b6/ci/run', 'release.manage', async (x) => S.b6CiGates.run(x.principal, x.body));
  adm('POST', '/v1/admin/b6/ci/report', 'release.manage', async (x) => S.b6CiGates.report(x.principal, x.body.ref, x.body.results));
  adm('GET', '/v1/admin/b6/ci/can-release', 'release.manage', async (x) => S.b6CiGates.canRelease(x.query.ref || 'local'));
  adm('POST', '/v1/admin/b6/smoke-test', 'release.manage', async (x) => S.b6SmokeTests.run(x.principal, x.body.baseUrl));
  adm('GET', '/v1/admin/b6/migrations/plan', 'release.manage', async () => S.b6MigrationRelease.plan());
  adm('POST', '/v1/admin/b6/migrations/apply', 'release.manage', async (x) => S.b6MigrationRelease.apply(x.principal), { stepUp: 'apply_migrations' });
  adm('POST', '/v1/admin/b6/migrations/rollback', 'release.manage', async (x) => S.b6MigrationRelease.rollback(x.principal, x.body), { stepUp: 'rollback_migration' });
  adm('GET', '/v1/admin/b6/migrations/history', 'release.manage', async () => ({ runs: await S.b6MigrationRelease.history() }));
  adm('GET', '/v1/admin/b6/flags', 'release.manage', async () => ({ flags: await S.b6Flags.list() }));
  adm('PUT', '/v1/admin/b6/flags/:name', 'release.manage', async (x) => { const im = S.b6Occ.parseIfMatch(x.headers['if-match']); const f = () => S.b6Flags.set(x.principal, x.params.name, x.body); return im ? S.b6Occ.guard(x.principal, 'feature_flag', x.params.name, im.version, f) : f(); });
  adm('POST', '/v1/admin/b6/flags/:name/kill', 'release.manage', async (x) => S.b6Flags.kill(x.principal, x.params.name, x.body.reason));
  adm('GET', '/v1/admin/b6/secrets/report', 'security.manage', async () => S.b6SecretInjection.report());
  adm('POST', '/v1/admin/b6/tls/check', 'ops.manage', async (x) => (x.body.host ? S.b6TlsMonitor.checkHost(x.body.host, x.body.port || 443) : S.b6TlsMonitor.checkFile()));
  adm('GET', '/v1/admin/b6/tls/history', 'ops.manage', async () => ({ checks: await S.b6TlsMonitor.history() }));
  adm('GET', '/v1/admin/b6/objectives', 'recovery.manage', async () => ({ rpo: await S.b6Rpo.current(), rto: await S.b6Rto.current(), rpoCompliance: await S.b6Rpo.compliance(), rtoCompliance: await S.b6Rto.compliance() }));
  adm('PUT', '/v1/admin/b6/objectives/rpo', 'recovery.manage', async (x) => S.b6Rpo.define(x.principal, x.body));
  adm('PUT', '/v1/admin/b6/objectives/rto', 'recovery.manage', async (x) => S.b6Rto.define(x.principal, x.body));
  adm('POST', '/v1/admin/b6/recovery/post-recovery', 'recovery.manage', async (x) => S.b6PostRecovery.run(x.principal, x.body), { stepUp: 'post_recovery' });
  adm('POST', '/v1/admin/b6/recovery/drills/run', 'recovery.manage', async (x) => S.b6RecoveryDrills.run(x.principal, x.body));
  adm('POST', '/v1/admin/b6/recovery/drills', 'recovery.manage', async (x) => S.b6DrillHistory.start(x.principal, x.body));
  adm('POST', '/v1/admin/b6/recovery/drills/:id/steps', 'recovery.manage', async (x) => S.b6DrillHistory.step(x.principal, x.params.id, x.body));
  adm('POST', '/v1/admin/b6/recovery/drills/:id/finish', 'recovery.manage', async (x) => S.b6DrillHistory.finish(x.principal, x.params.id, x.body));
  adm('GET', '/v1/admin/b6/recovery/drills', 'recovery.manage', async (x) => ({ drills: await S.b6DrillHistory.history({ kind: x.query.kind }), overdue: await S.b6DrillHistory.overdue() }));
  // ── operations records ──
  adm('POST', '/v1/admin/b6/maintenance', 'notices.manage', async (x) => S.b6Maintenance.schedule(x.principal, x.body));
  adm('GET', '/v1/admin/b6/maintenance', 'notices.manage', async () => ({ windows: await S.b6Maintenance.list() }));
  adm('POST', '/v1/admin/b6/maintenance/:id/complete', 'notices.manage', async (x) => S.b6Maintenance.complete(x.principal, x.params.id, x.body.note));
  adm('POST', '/v1/admin/b6/maintenance/:id/cancel', 'notices.manage', async (x) => S.b6Maintenance.cancel(x.principal, x.params.id));
  add('GET', '/v1/status', { auth: 'public', rate: 'ip' }, async () => S.b6MaintenanceStatus.current());
  adm('POST', '/v1/admin/b6/notices', 'notices.manage', async (x) => S.b6Notices.draft(x.principal, x.body));
  adm('POST', '/v1/admin/b6/notices/:id/publish', 'notices.manage', async (x) => S.b6Notices.publish(x.principal, x.params.id));
  adm('POST', '/v1/admin/b6/notices/:id/withdraw', 'notices.manage', async (x) => S.b6Notices.withdraw(x.principal, x.params.id));
  adm('GET', '/v1/admin/b6/notices', 'notices.manage', async (x) => ({ notices: await S.b6Notices.list(x.query.status) }));
  adm('POST', '/v1/admin/b6/capacity-records', 'perf.run', async (x) => S.b6CapacityRecords.record(x.principal, x.body));
  adm('GET', '/v1/admin/b6/capacity-records', 'perf.run', async () => ({ records: await S.b6CapacityRecords.list(), drift: await S.b6CapacityRecords.drift() }));
  adm('POST', '/v1/admin/b6/risks', 'risk.manage', async (x) => S.b6RiskRegister.add(x.principal, x.body));
  adm('PATCH', '/v1/admin/b6/risks/:id', 'risk.manage', async (x) => { const im = S.b6Occ.parseIfMatch(x.headers['if-match']); const f = () => S.b6RiskRegister.update(x.principal, x.params.id, x.body); return im ? S.b6Occ.guard(x.principal, 'risk', x.params.id, im.version, f) : f(); });
  adm('GET', '/v1/admin/b6/risks', 'risk.manage', async (x) => ({ risks: await S.b6RiskRegister.list({ status: x.query.status }), summary: await S.b6RiskRegister.summary() }));
  adm('GET', '/v1/admin/b6/risks/:id/history', 'risk.manage', async (x) => ({ history: await S.b6RiskRegister.history(x.params.id) }));
  // ── performance and verification runs (isolated contexts; never touch live data) ──
  const PERF = { 'connection-sizing': ['b6ConnectionSizing', 'measure'], profile: ['b6Profiler', 'scenario'], 'upload-throughput': ['b6UploadThroughput', 'run'], 'media-load': ['b6MediaLoad', 'run'], 'ai-intake': ['b6AiIntakeCapacity', 'run'], 'dashboard-load': ['b6DashboardLoad', 'run'], 'index-performance': ['b6IndexPerformance', 'run'], 'bounded-memory': ['b6BoundedMemory', 'run'], 'connection-leak': ['b6ConnectionLeak', 'run'], 'stateless-scaling': ['b6StatelessScaling', 'run'], 'shared-state': ['b6SharedState', 'run'], 'cache-correctness': ['b6CacheCorrectness', 'run'], 'failure-under-load': ['b6FailureUnderLoad', 'run'], 'load-soak': ['b6QaLoadSoak', 'run'] };
  for (const [name, [svc, fn]] of Object.entries(PERF)) adm('POST', `/v1/admin/b6/perf/${name}`, 'perf.run', async (x) => S[svc][fn](x.principal, x.body || {}), { rate: 'admin_heavy' });
  adm('GET', '/v1/admin/b6/perf/report', 'perf.run', async (x) => S.b6CapacityReport.generate(x.principal, { sinceDays: Number(x.query.sinceDays) || undefined }));
  const QA = { 'duplicate-submission': ['b6QaDuplicateSubmission', 'scenario'], 'evidence-integrity': ['b6QaEvidenceIntegrity', 'scenario'], retention: ['b6QaRetention', 'scenario'], 'media-interruption': ['b6QaMediaInterruption', 'scenario'], 'ai-outage': ['b6QaAiOutage', 'scenario'], 'integration-outage': ['b6QaIntegrationOutage', 'scenario'], 'database-recovery': ['b6QaDatabaseRecovery', 'run'], 'backup-restore': ['b6BackupRestoreTest', 'run'], 'security-regression': ['b6QaSecurityRegression', 'run'], 'browser-matrix': ['b6QaBrowserMatrix', 'run'], 'browser-workflow': ['b6QaBrowserWorkflow', 'run'] };
  for (const [name, [svc, fn]] of Object.entries(QA)) adm('POST', `/v1/admin/b6/qa/${name}`, 'qa.verify', async (x) => S[svc][fn](x.principal, x.body || {}), { rate: 'admin_heavy' });
  adm('GET', '/v1/admin/b6/qa/verify/submissions', 'qa.verify', async () => S.b6QaDuplicateSubmission.verify());
  adm('GET', '/v1/admin/b6/qa/verify/retention', 'qa.verify', async () => S.b6QaRetention.verify());
  adm('GET', '/v1/admin/b6/qa/verify/incidents', 'qa.verify', async () => S.b6QaIncidentWorkflow.verify());
  adm('GET', '/v1/admin/b6/qa/verify/appeals', 'qa.verify', async () => S.b6QaAppealWorkflow.verify());
  adm('POST', '/v1/admin/b6/qa/accessibility', 'qa.verify', async () => S.b6QaAccessibility.run());
  adm('POST', '/v1/admin/b6/qa/classify-failures', 'qa.verify', async (x) => { if (typeof x.body.output !== 'string') throw badRequest('output (test run text) required'); return S.b6QaFailureClassification.classifyRun(x.body.output); });
  adm('POST', '/v1/admin/b6/qa/fixture-sample', 'qa.verify', async (x) => S.b6QaTestData.sample(x.principal, x.body.table, x.body));
  adm('POST', '/v1/admin/b6/qa/unsafe-input-check', 'qa.verify', async (x) => ({ outcome: (() => { try { S.b6SafeParse.parse(x.body.text); return 'accepted'; } catch (e) { return `refused: ${e.message}`; } })() }));
}
