import { badRequest, notFound } from '../kernel/errors.js';
import { DETECTORS } from '../services/b9/PRO-B9-AIM-002.model-pin-enforcement.js';

/**
 * Batch 5 routes. As in routes.js, handlers only check input shape and call one feature service; every rule (and every authorisation
 * beyond the route's declared permission) lives in the service so it is tested through the service.
 */
export function addB5Routes(add, ctx) {
  const S = ctx.svc;
  const adm = (method, path, perm, handler, opts = {}) => add(method, path, { auth: 'jwt', perm, ...opts }, handler);
  const pg = (x, max = 200) => S.b5Pagination.parse(x.query, { maxLimit: max });
  const PAGE_Q = { limit: { type: 'int', min: 1, max: 200 }, offset: { type: 'int', min: 0 } };

  // ── probes (PRO-B5-SVC-002/003) ──
  add('GET', '/livez', { auth: 'public' }, async () => { const r = S.b5Liveness.check(); return { httpStatus: r.alive ? 200 : 503, body: r }; });
  add('GET', '/readyz', { auth: 'public' }, async () => { const r = await S.b5Readiness.check(); return { httpStatus: r.ready ? 200 : 503, body: r }; });

  // ── service lifecycle (SVC) ──
  adm('GET', '/v1/admin/services', 'ops.manage', async () => ({ services: await S.b5Inventory.list(), release: S.b5Inventory.releaseVersion() }));
  adm('POST', '/v1/admin/services/sync', 'ops.manage', async (x) => { const r = await S.b5Inventory.sync(x.principal.userRef); return { services: r }; });
  adm('PUT', '/v1/admin/services/:id/ownership', 'ops.manage', async (x) => { const im = S.b6Occ.parseIfMatch(x.headers['if-match']); return im ? S.b6Occ.guard(x.principal, 'service_ownership', x.params.id, im.version, () => S.b5Ownership.set(x.principal, x.params.id, x.body)) : S.b5Ownership.set(x.principal, x.params.id, x.body); });
  adm('GET', '/v1/admin/dependencies', 'ops.manage', async () => S.b5DependencyHealth.aggregate());
  adm('GET', '/v1/admin/services/graph', 'ops.manage', async () => S.b5DependencyGraph.graph());
  adm('GET', '/v1/admin/services/compatibility', 'ops.manage', async () => S.b5VersionCompat.check());
  adm('GET', '/v1/admin/services/consistency', 'ops.manage', async () => S.b5InventoryConsistency.check());
  adm('GET', '/v1/admin/services/startup-plan', 'ops.manage', async () => ({ order: S.b5StartupOrder.plan() }));
  adm('GET', '/v1/admin/resources', 'ops.manage', async () => S.b5ResourceLimits.snapshot());
  adm('GET', '/v1/admin/isolation', 'ops.manage', async () => ({ units: S.b5FailureIsolation.state() }));
  adm('POST', '/v1/admin/isolation/:name/release', 'ops.manage', async (x) => ({ released: S.b5FailureIsolation.release(x.params.name) }));
  adm('GET', '/v1/admin/optional-dependencies', 'ops.manage', async () => ({ providers: S.b5OptionalDeps.providers(), circuits: S.b5OptionalDeps.state() }));
  adm('GET', '/v1/admin/config-check', 'ops.manage', async () => S.b5ConfigValidation.validate(ctx.config));
  add('GET', '/v1/services/capabilities', { auth: 'jwt', anyRole: true }, async () => S.b5Capabilities.declare());

  // ── API governance (API) ──
  adm('GET', '/v1/admin/api/routes', 'ops.manage', async () => S.b5RouteInventory.list(ctx.routes));
  adm('GET', '/v1/admin/api/permissions', 'ops.manage', async () => S.b5PermissionRegistry.build(ctx.routes));
  adm('GET', '/v1/admin/api/docs', 'ops.manage', async () => S.b5ApiDocs.openapi(ctx.routes));
  adm('GET', '/v1/admin/api/deprecations', 'ops.manage', async () => ({ deprecated: S.b5ApiVersion.list(), usage: (await S.b5DeprecationTelemetry.report()).routes }));
  adm('POST', '/v1/admin/api/deprecations', 'ops.manage', async (x) => {
    const { route, since, sunset, successor } = x.body; if (!ctx.routes.some((r) => `${r.method} ${r.path}` === route)) throw badRequest('unknown route');
    if (sunset && Number.isNaN(Date.parse(sunset))) throw badRequest('sunset must be a date'); S.b5ApiVersion.deprecate(route, { since, sunset, successor });
    await ctx.svc.auditLog.record({ actor: x.principal.userRef, role: x.principal.roles[0], action: 'api.deprecate', targetType: 'route', targetId: route, details: { since, sunset, successor } }); return { route, deprecated: true };
  });
  adm('DELETE', '/v1/admin/api/deprecations', 'ops.manage', async (x) => {
    const route = String(x.query.route || ''); if (!S.b5ApiVersion.list().some((d) => d.route === route)) throw notFound('that route is not marked as retiring');
    S.b5ApiVersion.undeprecate(route);
    await ctx.svc.auditLog.record({ actor: x.principal.userRef, role: x.principal.roles[0], action: 'api.undeprecate', targetType: 'route', targetId: route, details: {} }); return { route, deprecated: false };
  });
  adm('GET', '/v1/admin/api/contract-violations', 'ops.manage', async () => ({ violations: await S.b5ResponseContract.recent() }));
  adm('GET', '/v1/admin/api/abuse-signals', 'ops.manage', async () => ({ signals: await S.b5AbuseDetection.signals() }));

  // ── durable jobs (JOB) ──
  adm('POST', '/v1/admin/jobs', 'jobs.manage', async (x) => { const r = await S.b5JobQueue.enqueue(x.principal, x.body); return { httpStatus: r.duplicate ? 200 : 201, body: r }; }, { idempotent: true });
  adm('GET', '/v1/admin/jobs', 'jobs.manage', async (x) => { const p = pg(x); return S.b5Pagination.envelope(await S.b5JobQueue.list({ status: x.query.status, type: x.query.type, ...p }), p); }, { query: { ...PAGE_Q, status: { type: 'enum', values: ['queued', 'running', 'succeeded', 'failed', 'dead', 'cancelled', 'blocked'] }, type: { type: 'string', max: 60 } } });
  adm('GET', '/v1/admin/jobs/dead-letter', 'jobs.manage', async (x) => { const p = pg(x); return S.b5Pagination.envelope(await S.b5JobDeadLetter.list(p), p); }, { query: PAGE_Q });
  adm('GET', '/v1/admin/jobs/stuck', 'jobs.manage', async () => S.b5JobStuck.detect());
  adm('GET', '/v1/admin/jobs/capacity', 'jobs.manage', async () => S.b5JobCapacity.stats());
  adm('GET', '/v1/admin/jobs/:jid', 'jobs.manage', async (x) => S.b5JobQueue.get(x.params.jid));
  adm('POST', '/v1/admin/jobs/:jid/cancel', 'jobs.manage', async (x) => S.b5JobCancel.cancel(x.principal, x.params.jid, x.body.reason));
  adm('POST', '/v1/admin/jobs/:jid/replay', 'jobs.replay', async (x) => S.b5JobReplay.request(x.principal, x.params.jid, x.body.reason));
  adm('POST', '/v1/admin/job-replays/:rid/approve', 'jobs.replay', async (x) => S.b5JobReplay.approve(x.principal, x.params.rid));
  adm('GET', '/v1/admin/job-schedules', 'jobs.manage', async () => ({ schedules: await S.b5JobSchedules.inspect() }));
  adm('PUT', '/v1/admin/job-schedules/:name', 'jobs.manage', async (x) => S.b5JobSchedules.register(x.principal, { ...x.body, name: x.params.name }));

  // ── event bus (EVT) ──
  adm('GET', '/v1/admin/events/consumers', 'events.manage', async () => ({ consumers: (await S.b5EventBoundaries.consumers()).map((c) => ({ name: c.name, eventTypes: JSON.parse(c.event_types), maxSensitivity: c.max_sensitivity, enabled: !!Number(c.enabled) })) }));
  adm('PUT', '/v1/admin/events/consumers/:name/clearance', 'events.manage', async (x) => S.b5EventBoundaries.setClearance(x.principal, x.params.name, x.body.maxSensitivity));
  adm('GET', '/v1/admin/events/lag', 'events.manage', async () => S.b5EventLag.lag());
  adm('GET', '/v1/admin/events/metrics', 'events.manage', async () => S.b5EventMetrics.snapshot());
  adm('GET', '/v1/admin/events/schemas', 'events.manage', async () => ({ schemas: S.b5EventSchemas.types() }));
  adm('GET', '/v1/admin/events/dead', 'events.manage', async (x) => { const p = pg(x); return S.b5Pagination.envelope(await S.b5EventPoison.list(p), p); }, { query: PAGE_Q });
  adm('POST', '/v1/admin/events/reconcile', 'events.manage', async (x) => S.b5EventReconciliation.reconcile(x.principal, { sinceDays: Number(x.body.sinceDays) || 7, repair: x.body.repair === true }));
  adm('POST', '/v1/admin/events/purge', 'events.manage', async (x) => S.b5EventRetention.purge(x.principal));
  adm('POST', '/v1/admin/events/dispatch', 'events.manage', async () => S.b5EventDelivery.dispatchDue());
  adm('GET', '/v1/admin/events/:eid', 'events.manage', async (x) => S.b5EventProvenance.trace(x.params.eid));
  adm('POST', '/v1/admin/events/:eid/replay', 'events.replay', async (x) => S.b5EventReplay.replay(x.principal, x.params.eid, x.body.consumer, x.body.reason));

  // ── notifications (NOT) ──
  adm('GET', '/v1/admin/notification-templates', 'notifications.manage', async () => ({ templates: await S.b5NotifTemplates.list(), purposes: Object.keys(S.b5NotifTemplates.PURPOSES), locales: S.b5NotifLocale.LOCALES }));
  adm('POST', '/v1/admin/notification-templates', 'notifications.manage', async (x) => S.b5NotifVersions.publish(x.principal, x.body));
  adm('GET', '/v1/admin/notification-templates/:code/history', 'notifications.manage', async (x) => ({ versions: await S.b5NotifVersions.history(x.params.code, x.query.locale || 'en') }), { query: { locale: { type: 'enum', values: ['en', 'sw'] } } });
  // G6: one earlier version of a template, with its wording, so two versions can be compared.
  adm('GET', '/v1/admin/notification-templates/:code/versions/:version', 'notifications.manage', async (x) => ({ template: await S.b5NotifTemplates.get(x.params.code, x.query.locale || 'en', Number(x.params.version)) }), { query: { locale: { type: 'enum', values: ['en', 'sw'] } } });
  // G6: recent notifications, newest first, so a person can pick one instead of typing an id. The body is left out; the detail route shows the history.
  adm('GET', '/v1/admin/notifications', 'notifications.manage', async (x) => {
    const where = []; const args = [];
    if (x.query.status) { args.push(x.query.status); where.push(`status=$${args.length}`); }
    if (x.query.purpose) { args.push(x.query.purpose); where.push(`purpose=$${args.length}`); }
    const limit = Number(x.query.limit) || 50; const offset = Number(x.query.offset) || 0; args.push(limit, offset);
    const rows = (await ctx.db.query(`SELECT id, template_code, template_version, locale, recipient_kind, purpose, channel, status, attempts, send_at, subject, last_error, created_at, updated_at FROM b5_notifications ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT $${args.length - 1} OFFSET $${args.length}`, args)).rows;
    const counts = (await ctx.db.query('SELECT status, COUNT(*) AS n FROM b5_notifications GROUP BY status')).rows;
    return { items: rows, counts: Object.fromEntries(counts.map((r) => [r.status, Number(r.n)])) };
  }, { query: { ...PAGE_Q, status: { type: 'enum', values: ['queued', 'sending', 'sent', 'delivered', 'failed', 'suppressed', 'dead'] }, purpose: { type: 'string' } } });
  adm('POST', '/v1/admin/notifications', 'notifications.manage', async (x) => { const r = await S.b5NotifSchedule.schedule(x.principal, x.body); return { httpStatus: r.duplicate ? 200 : 201, body: r }; }, { idempotent: true });
  adm('GET', '/v1/admin/notifications/:nid', 'notifications.manage', async (x) => ({ id: x.params.nid, history: await S.b5NotifHistory.history(x.params.nid) }));
  adm('POST', '/v1/admin/notifications/:nid/cancel', 'notifications.manage', async (x) => S.b5NotifSchedule.cancel(x.principal, x.params.nid));
  add('POST', '/v1/webhooks/notification-receipts', { auth: 'signed_webhook' }, async (x) => S.b5NotifReceipts.record({ notificationId: x.body.notificationId, status: x.body.status, detail: x.body.detail }));

  // ── database and data integrity (DB) ──
  adm('GET', '/v1/admin/db/preflight', 'ops.manage', async () => S.b5MigrationPreflight.preflight());
  adm('GET', '/v1/admin/db/slow-queries', 'ops.manage', async () => ({ thresholdMs: S.b5SlowQueries.thresholdMs, slow: S.b5SlowQueries.slow(), top: S.b5SlowQueries.top(10) }));
  adm('GET', '/v1/admin/db/indexes', 'ops.manage', async () => S.b5IndexAdequacy.analyse());
  adm('GET', '/v1/admin/db/drift', 'ops.manage', async () => S.b5SchemaDrift.detect());
  adm('POST', '/v1/admin/db/orphans', 'ops.manage', async (x) => S.b5Orphans.detect(x.principal.userRef));
  adm('POST', '/v1/admin/db/consistency', 'ops.manage', async (x) => S.b5Consistency.check(x.principal.userRef));
  adm('POST', '/v1/admin/db/capacity', 'ops.manage', async () => S.b5Capacity.sample());
  adm('GET', '/v1/admin/db/capacity/growth', 'ops.manage', async (x) => S.b5Capacity.growth({ days: Number(x.query.days) || 7 }), { query: { days: { type: 'int', min: 1, max: 90 } } });

  // ── session lifecycle (SES) ──
  adm('GET', '/v1/admin/sessions/transition-rules', 'session.view', async () => ({ rules: await S.b5SessionStates.rules(), ...(await S.b5SessionStates.graph()) }));
  // G6: recent sessions, so an administrator can pick one to look into instead of typing an id.
  adm('GET', '/v1/admin/sessions', 'session.view', async (x) => {
    const args = []; let where = '';
    if (x.query.state) { args.push(x.query.state); where = `WHERE state=$${args.length}`; }
    if (x.query.exam) { args.push(x.query.exam); where += `${where ? ' AND' : 'WHERE'} exam_id=$${args.length}`; }
    args.push(Number(x.query.limit) || 50);
    const items = (await ctx.db.query(`SELECT id, exam_id, student_ref, attempt_no, state, admitted_at, started_at, deadline_at, paused_at, submitted_at FROM proctoring_sessions ${where} ORDER BY COALESCE(started_at, admitted_at, deadline_at, submitted_at) DESC, id LIMIT $${args.length}`, args)).rows;
    const counts = Object.fromEntries((await ctx.db.query('SELECT state, COUNT(*) AS n FROM proctoring_sessions GROUP BY state')).rows.map((r) => [r.state, Number(r.n)]));
    return { items, counts };
  }, { query: { limit: { type: 'int', min: 1, max: 200 }, state: { type: 'enum', values: ['waiting', 'admitted', 'active', 'paused', 'locked', 'disconnected', 'submitted', 'closed', 'abandoned', 'terminated'] }, exam: { type: 'string' } } });
  adm('POST', '/v1/admin/sessions/reconcile', 'sessions.reconcile', async (x) => S.b5SessionReconcile.reconcile(x.principal));
  adm('GET', '/v1/admin/sessions/:id/history', 'session.view', async (x) => S.b5SessionHistory.history(x.principal, x.params.id));
  adm('GET', '/v1/admin/sessions/:id/interventions', 'audit.view', async (x) => S.b5Interventions.forSession(x.principal, x.params.id));

  // ── incident governance (INC) ──
  adm('POST', '/v1/incidents/:iid/coi', 'incident.coi', async (x) => S.b5Coi.declare(x.principal, x.params.iid, x.body));
  adm('POST', '/v1/incidents/:iid/reopen', 'incident.reopen', async (x) => S.b5CaseReopen.reopen(x.principal, x.params.iid, x.body));
  adm('GET', '/v1/incidents/:iid/decisions', 'incident.manage', async (x) => S.b5DecisionVersions.list(x.principal, x.params.iid));
  adm('GET', '/v1/incidents/:iid/reversals', 'incident.manage', async (x) => S.b5DecisionReversals.history(x.principal, x.params.iid));
  adm('GET', '/v1/incidents/:iid/checklist', 'incident.review', async (x) => S.b5FairnessChecklist.status(x.principal, x.params.iid));
  adm('POST', '/v1/incidents/:iid/checklist/:step', 'incident.review', async (x) => S.b5FairnessChecklist.complete(x.principal, x.params.iid, x.params.step, x.body.note));
  adm('GET', '/v1/incidents/:iid/closure-check', 'incident.manage', async (x) => ({ missing: await S.b5ClosureValidation.missing(x.principal, x.params.iid) }));
  adm('POST', '/v1/admin/incidents/deadlines/scan', 'incident.govern', async (x) => S.b5ReviewDeadlines.scan(x.principal, { slaDays: Number(x.body.slaDays) || undefined }));

  // ── model operations (AIM) ──
  adm('POST', '/v1/admin/models', 'models.manage', async (x) => { const r = await S.b5ModelRegistry.register(x.principal, x.body); return { httpStatus: 201, body: r }; }, { idempotent: true });
  adm('GET', '/v1/admin/models', 'models.manage', async () => ({ models: await S.b5ModelRegistry.list() }));
  adm('GET', '/v1/admin/models/:mid', 'models.manage', async (x) => S.b5ModelRegistry.get(x.params.mid));
  adm('POST', '/v1/admin/models/:mid/decision', 'models.approve', async (x) => S.b5ModelApproval.decide(x.principal, x.params.mid, x.body));
  adm('POST', '/v1/admin/model-workflows/:wf/deploy', 'models.manage', async (x) => S.b5ModelApproval.deploy(x.principal, x.params.wf, x.body.modelId, x.body.reason));
  adm('POST', '/v1/admin/model-workflows/:wf/rollback', 'models.manage', async (x) => S.b5ModelRollback.rollback(x.principal, x.params.wf, x.body.reason));
  adm('GET', '/v1/admin/model-pins', 'models.manage', async () => ({ pins: await S.b5ModelPins.list() }));
  adm('POST', '/v1/admin/thresholds', 'models.manage', async (x) => { const r = await S.b5Thresholds.propose(x.principal, x.body); return { httpStatus: 201, body: r }; });
  adm('POST', '/v1/admin/thresholds/:tid/decision', 'models.approve', async (x) => S.b5Thresholds.approve(x.principal, x.params.tid, { approve: x.body.approve !== false }));
  // G6: every rule that has a threshold, with its live value and whether a proposal is waiting for a second person, so rule names are chosen, not typed.
  adm('GET', '/v1/admin/thresholds', 'models.manage', async () => {
    const rows = (await ctx.db.query('SELECT rule_ref, version, value, status, created_at FROM b5_threshold_versions ORDER BY rule_ref, version DESC')).rows;
    const by = new Map();
    for (const r of rows) { const e = by.get(r.rule_ref) || { rule: r.rule_ref, versions: 0, active: null, pending: 0, lastChangedAt: r.created_at }; e.versions += 1; if (r.status === 'active' && !e.active) e.active = { value: Number(r.value), version: Number(r.version) }; if (r.status === 'proposed' || r.status === 'pending') e.pending += 1; by.set(r.rule_ref, e); }
    return { rules: [...by.values()] };
  });
  adm('GET', '/v1/admin/thresholds/:rule/history', 'models.manage', async (x) => ({ versions: await S.b5Thresholds.history(x.params.rule) }));
  adm('GET', '/v1/admin/thresholds/:rule/active', 'models.manage', async (x) => S.b5Thresholds.active(x.params.rule));
  adm('GET', '/v1/admin/ai/kill-switches', 'models.manage', async () => ({ switches: await S.b5AiKillSwitch.list(), abilities: ['all', ...DETECTORS] }));
  adm('PUT', '/v1/admin/ai/kill-switches/:cap', 'models.manage', async (x) => S.b5AiKillSwitch.set(x.principal, x.params.cap, x.body.disabled === true, x.body.reason));
}
