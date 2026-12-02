// MEASUR Proctoring frontend, Batch G1: platform operations pages. Services, events, jobs, notification templates, database health,
// sessions, API catalogue and AI controls. Each page reads from the service and shows its facts in words; actions explain what they do first.
import { opsPage } from './g1-ops-kit.js';
import { fmt } from './g1-core.js';

const G = 'Platform';

opsPage({
  path: '/admin/platform/services', title: 'Services', code: 'FE-OPS-001', group: G, icon: 'server', order: 1, groupOrder: 6,
  lede: 'Every part of the service, who owns it, and whether the parts fit together.',
  panels: [
    { title: 'Inventory', url: '/v1/admin/services', pick: (d) => d.services, hint: 'Each service has an owner and a status.' },
    { title: 'Consistency', url: '/v1/admin/services/consistency' },
    { title: 'Compatibility', url: '/v1/admin/services/compatibility' },
    { title: 'Start-up order', url: '/v1/admin/services/startup-plan' },
    { title: 'Isolated services', url: '/v1/admin/isolation', hint: 'A service is isolated after repeated failures so it cannot drag others down.' },
    { title: 'Optional parts', url: '/v1/admin/optional-dependencies' },
  ],
  actions: [
    { title: 'Refresh the inventory', note: 'Reads the code again and updates the list above.', url: '/v1/admin/services/sync', success: 'Inventory refreshed.', reload: true },
    { title: 'Let an isolated service run again', fields: [{ name: 'name', label: 'Service name', type: 'text' }], url: '/v1/admin/isolation/{name}/release', ask: { consequence: 'It starts taking requests again at once.' }, success: 'Released.', reload: true },
  ],
});

opsPage({
  path: '/admin/platform/resources', title: 'Resources and configuration', code: 'FE-OPS-002', group: G, icon: 'cpu', order: 2,
  lede: 'How much of the machine is used, and whether settings are complete.',
  panels: [
    { title: 'Resources', url: '/v1/admin/resources', every: 20000 },
    { title: 'Configuration check', url: '/v1/admin/config-check' },
    { title: 'What this build can do', url: '/v1/services/capabilities' },
  ],
});

opsPage({
  path: '/admin/platform/api', title: 'API catalogue', code: 'FE-OPS-003', group: G, icon: 'code', order: 3,
  lede: 'Every address the service answers on, who may call it, and what is old.',
  panels: [
    { tabs: [
      { title: 'Routes', url: '/v1/admin/api/routes', pick: (d) => d.items, hint: 'Filter by address to find one.' },
      { title: 'Who can call what', url: '/v1/admin/api/permissions' },
      { title: 'Retiring soon', url: '/v1/admin/api/deprecations' },
      { title: 'Broken promises', url: '/v1/admin/api/contract-violations' },
      { title: 'Unusual callers', url: '/v1/admin/api/abuse-signals' },
    ] },
  ],
});

opsPage({
  path: '/admin/platform/events', title: 'Events', code: 'FE-OPS-004', group: G, icon: 'activity', order: 4,
  lede: 'Messages the service sends to itself. Lag means something is behind.',
  panels: [
    { title: 'Who is behind', url: '/v1/admin/events/lag', every: 15000, pick: (d) => d.consumers },
    { title: 'Consumers', url: '/v1/admin/events/consumers' },
    { title: 'Numbers', url: '/v1/admin/events/metrics' },
    { title: 'Shapes of messages', url: '/v1/admin/events/schemas' },
    { title: 'Messages that failed for good', url: '/v1/admin/events/dead' },
  ],
  actions: [
    { title: 'Send what is due now', url: '/v1/admin/events/dispatch', success: 'Sent.', show: true },
    { title: 'Check for lost messages', fields: [{ name: 'sinceDays', label: 'Look back (days)', type: 'number', value: 7, min: 1, max: 60 }, { name: 'repair', label: 'Also repair what is found', type: 'checkbox', required: false }], url: '/v1/admin/events/reconcile', body: (v) => ({ sinceDays: Number(v.sinceDays), repair: !!v.repair }), show: true, success: 'Check finished.' },
    { title: 'Remove old messages', note: 'Follows the retention rules. Cannot be undone.', url: '/v1/admin/events/purge', ask: { consequence: 'Messages older than their retention period are deleted.' }, danger: true, show: true, success: 'Done.' },
    { title: 'Replay a message', fields: [{ name: 'eid', label: 'Message id', type: 'text' }, { name: 'consumer', label: 'Who should get it again', type: 'text' }, { name: 'reason', label: 'Why', type: 'text', minLength: 10 }], url: '/v1/admin/events/{eid}/replay', body: (v) => ({ consumer: v.consumer, reason: v.reason }), success: 'Replayed.' },
    { title: 'Set how sensitive a consumer may see', fields: [{ name: 'name', label: 'Consumer', type: 'text' }, { name: 'maxSensitivity', label: 'Highest sensitivity', type: 'select', options: ['public', 'internal', 'restricted'].map((v) => ({ value: v, label: fmt.words(v) })) }], method: 'PUT', url: '/v1/admin/events/consumers/{name}/clearance', body: (v) => ({ maxSensitivity: v.maxSensitivity }), success: 'Saved.' },
  ],
});

opsPage({
  path: '/admin/platform/jobs', title: 'Job queue', code: 'FE-OPS-005', group: G, icon: 'list', order: 5,
  lede: 'Background work: how much is waiting, what is stuck, and when each routine runs.',
  panels: [
    { title: 'Capacity', url: '/v1/admin/jobs/capacity', every: 15000 },
    { title: 'Stuck', url: '/v1/admin/jobs/stuck' },
    { title: 'Gave up', url: '/v1/admin/jobs/dead-letter' },
    { title: 'Routines', url: '/v1/admin/job-schedules' },
  ],
  actions: [
    { title: 'Cancel a job', fields: [{ name: 'jid', label: 'Job id', type: 'text' }, { name: 'reason', label: 'Why', type: 'text', minLength: 5 }], url: '/v1/admin/jobs/{jid}/cancel', body: (v) => ({ reason: v.reason }), ask: { consequence: 'The job will not run.' }, success: 'Cancelled.' },
    { title: 'Approve a replay', note: 'A different administrator asked for it.', fields: [{ name: 'rid', label: 'Replay request id', type: 'text' }], url: '/v1/admin/job-replays/{rid}/approve', body: () => ({}), success: 'Approved.' },
  ],
});

opsPage({
  path: '/admin/platform/notification-templates', title: 'Message templates', code: 'FE-OPS-006', group: G, icon: 'mail', order: 6,
  lede: 'The wording of every email and message, with a history of changes.',
  inputs: [{ name: 'code', label: 'Template code (for history)', type: 'text' }],
  panels: [
    { title: 'Templates', url: '/v1/admin/notification-templates', hide: ['purposes', 'locales'] },
    { title: 'History', url: '/v1/admin/notification-templates/{code}/history', needs: 'Type a template code above to see its history.' },
  ],
  actions: [
    { title: 'Publish a new version', fields: [{ name: 'code', label: 'Code', type: 'text' }, { name: 'purpose', label: 'Purpose', type: 'text' }, { name: 'locale', label: 'Language', type: 'text', value: 'en' }, { name: 'subject', label: 'Subject', type: 'text' }, { name: 'body', label: 'Message', type: 'textarea', rows: 6 }], url: '/v1/admin/notification-templates', success: 'Published.', reload: true },
  ],
});

opsPage({
  path: '/admin/platform/notifications', title: 'Send and track messages', code: 'FE-OPS-007', group: G, icon: 'send', order: 7,
  lede: 'Look up a message, cancel one that has not gone, or schedule a new one.',
  inputs: [{ name: 'nid', label: 'Message id', type: 'text' }],
  panels: [{ title: 'Message', url: '/v1/admin/notifications/{nid}', needs: 'Type a message id above.' }],
  actions: [
    { title: 'Cancel this message', url: '/v1/admin/notifications/{nid}/cancel', ask: { consequence: 'If it has not been sent yet, it never will be.' }, body: () => ({}), success: 'Cancelled.' },
  ],
});

opsPage({
  path: '/admin/platform/database', title: 'Database health', code: 'FE-OPS-008', group: G, icon: 'database', order: 8,
  lede: 'Is the database ready, fast and consistent?',
  panels: [
    { tabs: [
      { title: 'Ready?', url: '/v1/admin/db/preflight' },
      { title: 'Slow queries', url: '/v1/admin/db/slow-queries' },
      { title: 'Indexes', url: '/v1/admin/db/indexes' },
      { title: 'Differences from plan', url: '/v1/admin/db/drift' },
      { title: 'Growth', url: '/v1/admin/db/capacity/growth' },
      { title: 'Connections', url: '/v1/admin/b7/db/pool' },
      { title: 'Open transactions', url: '/v1/admin/b7/db/transactions' },
      { title: 'Broken links', url: '/v1/admin/b7/db/referential' },
      { title: 'Duplicates', url: '/v1/admin/b7/db/duplicates' },
    ] },
  ],
  actions: [
    { title: 'Look for orphans', note: 'Records that point at something that no longer exists.', url: '/v1/admin/db/orphans', body: () => ({}), show: true, success: 'Finished.' },
    { title: 'Check consistency', url: '/v1/admin/db/consistency', body: () => ({}), show: true, success: 'Finished.' },
    { title: 'Measure size now', url: '/v1/admin/db/capacity', body: () => ({}), show: true, success: 'Measured.' },
  ],
});

opsPage({
  path: '/admin/platform/sessions', title: 'Session repair', code: 'FE-OPS-009', group: G, icon: 'tool', order: 9,
  lede: 'Sessions that did not end properly, and how to close them safely.',
  inputs: [{ name: 'id', label: 'Session id', type: 'text' }],
  panels: [
    { title: 'Allowed moves between states', url: '/v1/admin/sessions/transition-rules' },
    { title: 'Not finished properly', url: '/v1/admin/b7/sessions/finalization', every: 30000 },
    { title: 'History of this session', url: '/v1/admin/sessions/{id}/history', needs: 'Type a session id above.' },
    { title: 'What staff did to it', url: '/v1/admin/sessions/{id}/interventions', needs: 'Type a session id above.' },
    { title: 'Check against the database', url: '/v1/admin/b7/db/reconcile' },
  ],
  actions: [
    { title: 'Tidy up sessions', note: 'Closes sessions stuck in an impossible state. Each change is recorded.', url: '/v1/admin/sessions/reconcile', body: () => ({}), ask: { consequence: 'Stuck sessions are moved to the state the record supports.' }, show: true, success: 'Done.' },
    { title: 'End expired sessions', url: '/v1/admin/b7/sessions/expiry-reconcile', body: () => ({}), show: true, success: 'Done.' },
    { title: 'Finish this session properly', url: '/v1/admin/b7/sessions/{id}/finalization-repair', body: () => ({}), ask: { consequence: 'Builds the missing outcome and receipt for this one session.' }, success: 'Repaired.' },
  ],
});

opsPage({
  path: '/admin/platform/ai-controls', title: 'AI controls', code: 'FE-OPS-010', group: G, icon: 'brain', order: 10,
  lede: 'Switch AI abilities off at once, approve models and deployments, and see how each performs.',
  panels: [
    { title: 'Kill switches', url: '/v1/admin/ai/kill-switches', pick: (d) => d.switches },
    { title: 'Registered models', url: '/v1/admin/models', pick: (d) => d.models },
    { title: 'Which model each job uses', url: '/v1/admin/model-pins' },
    { title: 'Health', url: '/v1/admin/b7/ai/health' },
    { title: 'Queue', url: '/v1/admin/b7/ai/queue' },
    { title: 'Errors', url: '/v1/admin/b7/ai/errors' },
    { title: 'Is it fair across groups?', url: '/v1/admin/b7/ai/fairness', hint: 'Models are checked for uneven results.' },
    { title: 'Does confidence match reality?', url: '/v1/admin/b7/ai/calibration' },
    { title: 'Cost', url: '/v1/admin/b7/ai/cost' },
    { title: 'Is it collecting more than needed?', url: '/v1/admin/b7/ai/minimisation-audit' },
  ],
  actions: [
    { title: 'Switch an AI ability off or on', fields: [{ name: 'cap', label: 'Ability', type: 'text' }, { name: 'disabled', label: 'Switch it off', type: 'checkbox', required: false }, { name: 'reason', label: 'Why', type: 'text', minLength: 5 }], method: 'PUT', url: '/v1/admin/ai/kill-switches/{cap}', body: (v) => ({ disabled: !!v.disabled, reason: v.reason }), ask: { consequence: 'Takes effect for every exam straight away.' }, danger: true, success: 'Saved.', reload: true },
    { title: 'Approve or refuse a model', fields: [{ name: 'mid', label: 'Model id', type: 'text' }, { name: 'approve', label: 'Approve it', type: 'checkbox', required: false }, { name: 'note', label: 'Why', type: 'text', minLength: 5 }], url: '/v1/admin/models/{mid}/decision', body: (v) => ({ approve: !!v.approve, note: v.note }), success: 'Recorded.' },
    { title: 'Deploy a model', fields: [{ name: 'wf', label: 'Workflow', type: 'text' }, { name: 'modelId', label: 'Model id', type: 'text' }, { name: 'reason', label: 'Why', type: 'text', minLength: 5 }], url: '/v1/admin/model-workflows/{wf}/deploy', body: (v) => ({ modelId: v.modelId, reason: v.reason }), ask: { consequence: 'New sessions use this model.' }, success: 'Deployed.' },
    { title: 'Roll a model back', fields: [{ name: 'wf', label: 'Workflow', type: 'text' }, { name: 'reason', label: 'Why', type: 'text', minLength: 5 }], url: '/v1/admin/model-workflows/{wf}/rollback', body: (v) => ({ reason: v.reason }), ask: { consequence: 'The previous model takes over.' }, danger: true, success: 'Rolled back.' },
  ],
});
