// MEASUR Proctoring frontend, Batch G1: integration, media, evidence and quality pages. The school portal link, sign-in provider, camera and
// screen streaming, evidence files, on-call and runbooks, service levels, tests and speed checks.
import { opsPage } from './g1-ops-kit.js';
import { fmt } from './g1-core.js';

const sel = (values) => values.map((v) => ({ value: v, label: fmt.words(v) }));

opsPage({
  path: '/admin/integration/portal', title: 'Portal link', code: 'FE-INT-001', group: 'Integration', icon: 'link', order: 1, groupOrder: 8,
  lede: 'How the school portal and this service agree on exams, people and results.',
  inputs: [{ name: 'examId', label: 'Exam code', type: 'text' }, { name: 'incidentId', label: 'Case id (for release readiness)', type: 'text' }],
  panels: [
    { title: 'Agreed message shapes', url: '/v1/admin/b7/integration/contracts' },
    { title: 'Failed messages', url: '/v1/admin/b7/integration/failures' },
    { title: 'Is this case ready to release to the portal?', url: '/v1/admin/b7/integration/incidents/{incidentId}/readiness', needs: 'Type a case id above.' },
    { title: 'Support escalation patterns', url: '/v1/admin/b7/support/audit-patterns' },
  ],
  actions: [
    { title: 'Check the agreed shapes', url: '/v1/admin/b7/integration/contracts/verify', body: () => ({}), show: true, success: 'Checked.' },
    { title: 'Send finished outcomes the portal missed', url: '/v1/admin/b7/integration/outcomes/backfill', body: () => ({}), ask: { consequence: 'Outcomes not yet delivered are sent now.' }, show: true, success: 'Done.' },
    { title: 'Release a case outcome to the portal', url: '/v1/admin/b7/integration/incidents/{incidentId}/release', body: () => ({}), ask: { consequence: 'The portal receives the final outcome of this case. This cannot be taken back.' }, danger: true, success: 'Released.' },
  ],
});

opsPage({
  path: '/admin/integration/sign-in', title: 'Sign-in provider', code: 'FE-INT-002', group: 'Integration', icon: 'user-check', order: 2,
  lede: 'Check that the identity provider is set up the way we need.',
  panels: [],
  note: { title: 'Paste the provider’s metadata to check it', body: 'Nothing is saved. You only see whether it is usable and what is wrong.' },
  actions: [
    { title: 'Check provider metadata', fields: [{ name: 'metadata', label: 'Metadata (JSON)', type: 'textarea', rows: 8 }], url: '/v1/admin/b7/oidc/validate-metadata', body: (v) => { try { return { metadata: JSON.parse(v.metadata) }; } catch { throw new Error('That is not valid JSON.'); } }, show: true, success: 'Checked.' },
    { title: 'Look at the provider’s signing keys', url: '/v1/admin/b7/oidc/observe-keys', body: () => ({}), show: true, success: 'Done.' },
    { title: 'Check claims in a token', fields: [{ name: 'claims', label: 'Claims (JSON)', type: 'textarea', rows: 5 }], url: '/v1/admin/b7/auth/validate-claims', body: (v) => { try { return { claims: JSON.parse(v.claims) }; } catch { throw new Error('That is not valid JSON.'); } }, show: true, success: 'Checked.' },
  ],
});

opsPage({
  path: '/admin/integration/media', title: 'Camera and screen streaming', code: 'FE-INT-003', group: 'Integration', icon: 'camera', order: 3,
  lede: 'Is video reaching us, how good is it, and who owns each stream.',
  inputs: [{ name: 'id', label: 'Session id', type: 'text' }],
  panels: [
    { title: 'Quality of this session', url: '/v1/admin/b7/media/sessions/{id}/quality', needs: 'Type a session id above.' },
    { title: 'Who owns each stream', url: '/v1/admin/b7/media/sessions/{id}/ownership', needs: 'Type a session id above.' },
    { title: 'Clocks', url: '/v1/admin/b7/media/sessions/{id}/clock', needs: 'Type a session id above.' },
    { title: 'Two devices fighting for one stream', url: '/v1/admin/b7/media/conflicts' },
    { title: 'Phone pairing numbers', url: '/v1/admin/b7/media/pairing/stats' },
    { title: 'Pairing audit', url: '/v1/admin/b7/media/pairing/{id}/audit', needs: 'Type a session id above.' },
    { title: 'Browsers seen', url: '/v1/admin/b7/media/browsers' },
    { title: 'Network checks', url: '/v1/admin/b7/media/ice-history' },
  ],
  actions: [
    { title: 'Tidy abandoned streams', url: '/v1/admin/b6/media/cleanup', body: () => ({}), show: true, success: 'Tidied.' },
    { title: 'Test the network path', url: '/v1/admin/b7/media/ice-check', body: () => ({}), show: true, success: 'Checked.' },
    { title: 'Check live view works', url: '/v1/admin/b7/media/live-view-check', body: () => ({}), show: true, success: 'Checked.' },
  ],
});

opsPage({
  path: '/admin/integration/evidence', title: 'Evidence files', code: 'FE-INT-004', group: 'Integration', icon: 'archive', order: 4,
  lede: 'Files from exams: where they are, whether they uploaded, and where they came from.',
  inputs: [{ name: 'id', label: 'Evidence id', type: 'text' }],
  panels: [
    { title: 'Count by state', url: '/v1/admin/b7/evidence/census' },
    { title: 'Stuck uploads', url: '/v1/admin/b7/evidence/uploads/stale' },
    { title: 'Uploads report', url: '/v1/admin/b7/uploads/report' },
    { title: 'Where files are stored', url: '/v1/admin/b7/evidence/storage-providers' },
    { title: 'Derived copies still to make', url: '/v1/admin/b7/evidence/derivatives/outstanding' },
    { title: 'Upload plan', url: '/v1/admin/b7/evidence/{id}/upload-plan', needs: 'Type an evidence id above.' },
    { title: 'Life of this file', url: '/v1/admin/b7/evidence/{id}/lifecycle', needs: 'Type an evidence id above.' },
    { title: 'Where this file came from', url: '/v1/admin/b7/evidence/{id}/provenance', needs: 'Type an evidence id above.' },
  ],
  actions: [
    { title: 'Repair an upload', url: '/v1/admin/b7/evidence/{id}/upload-repair', body: () => ({}), ask: { consequence: 'Tries again to finish the upload for this file.' }, success: 'Repair started.' },
    { title: 'Scan a file for harmful content', url: '/v1/admin/b7/evidence/{id}/scan', body: () => ({}), show: true, success: 'Scanned.' },
    { title: 'Restore a file from backup', url: '/v1/admin/b7/evidence/{id}/restore', body: () => ({}), ask: { consequence: 'Brings the file back from the latest backup.' }, success: 'Restored.' },
  ],
});

opsPage({
  path: '/admin/integration/on-call', title: 'On call and runbooks', code: 'FE-INT-005', group: 'Integration', icon: 'users', order: 5,
  lede: 'Who to wake up, how long before the next person is asked, and what to do for each kind of problem.',
  inputs: [{ name: 'code', label: 'Runbook code', type: 'text' }],
  panels: [
    { title: 'Who is on call', url: '/v1/admin/b7/oncall' },
    { title: 'Escalation timings', url: '/v1/admin/b7/escalation/policy' },
    { title: 'Runbooks', url: '/v1/admin/b7/runbooks', pick: (d) => d },
    { title: 'This runbook', url: '/v1/admin/b7/runbooks/{code}', needs: 'Type a runbook code above.' },
    { title: 'Dependencies and what breaks', url: '/v1/admin/b7/dependencies' },
  ],
  actions: [
    { title: 'Put someone on call', fields: [{ name: 'unit', label: 'For which part', type: 'text' }, { name: 'userRef', label: 'Who', type: 'text' }, { name: 'until', label: 'Until', type: 'datetime-local' }], url: '/v1/admin/b7/oncall', body: (v) => ({ unit: v.unit, userRef: v.userRef, until: new Date(v.until).toISOString() }), success: 'Saved.', reload: true },
    { title: 'Mark a runbook as reviewed', url: '/v1/admin/b7/runbooks/{code}/reviewed', body: () => ({}), success: 'Recorded.', reload: true },
    { title: 'Start following a runbook', url: '/v1/admin/b7/runbooks/{code}/runs', body: () => ({}), show: true, success: 'Started.' },
    { title: 'Check who needs paging now', url: '/v1/admin/b7/escalation/tick', body: () => ({}), show: true, success: 'Done.' },
  ],
});

opsPage({
  path: '/admin/integration/service-levels', title: 'Service levels', code: 'FE-INT-006', group: 'Integration', icon: 'activity', order: 6,
  lede: 'What we promise, and how close we are.',
  panels: [
    { title: 'Promises (objectives)', url: '/v1/admin/b7/slos', pick: (d) => d.objectives },
    { title: 'Measurements', url: '/v1/admin/b7/slis' },
    { title: 'Raw numbers', url: '/v1/admin/b7/metrics' },
    { title: 'Latency', url: '/v1/admin/b6/latency' },
    { title: 'Shedding load', url: '/v1/admin/b6/load-shedding' },
    { title: 'Message delivery', url: '/v1/admin/b7/notifications/report' },
    { title: 'Message providers', url: '/v1/admin/b7/notifications/providers' },
    { title: 'Message costs', url: '/v1/admin/b6/notification-costs' },
  ],
  actions: [
    { title: 'Change a promise', fields: [{ name: 'sli', label: 'Measure', type: 'text' }, { name: 'target', label: 'Target (0 to 1)', type: 'number', step: 0.001, min: 0, max: 1 }, { name: 'windowDays', label: 'Over how many days', type: 'number', value: 30 }], method: 'PUT', url: '/v1/admin/b7/slos/{sli}', body: (v) => ({ target: Number(v.target), windowDays: Number(v.windowDays) }), success: 'Saved.', reload: true },
    { title: 'Test a message provider', fields: [{ name: 'channel', label: 'Channel', type: 'select', options: sel(['email', 'sms']) }], url: '/v1/admin/b7/notifications/providers/probe', body: (v) => ({ channel: v.channel }), show: true, success: 'Probe finished.' },
    { title: 'Set a monthly message budget', fields: [{ name: 'channel', label: 'Channel', type: 'select', options: sel(['email', 'sms']) }, { name: 'monthlyLimit', label: 'Monthly limit', type: 'number', min: 0 }, { name: 'currency', label: 'Currency', type: 'text', value: 'KES' }], method: 'PUT', url: '/v1/admin/b6/notification-budgets/{channel}', body: (v) => ({ monthlyLimit: Number(v.monthlyLimit), currency: v.currency }), success: 'Saved.' },
  ],
});

opsPage({
  path: '/admin/integration/quality', title: 'Quality checks', code: 'FE-INT-007', group: 'Integration', icon: 'check', order: 7,
  lede: 'Automatic checks that the service still does what it should.',
  panels: [
    { title: 'Permissions compared with last time', url: '/v1/admin/b7/qa/authz-baseline' },
    { title: 'Session life cycle', url: '/v1/admin/b7/qa/lifecycle' },
    { title: 'Database changes', url: '/v1/admin/b7/qa/migrations' },
    { title: 'Earlier test runs', url: '/v1/admin/b7/qa/test-runs' },
    { title: 'Regressions', url: '/v1/admin/b7/qa/regression' },
    { title: 'Acceptance checks', url: '/v1/admin/b7/qa/acceptance' },
    { title: 'Submissions', url: '/v1/admin/b6/qa/verify/submissions' },
    { title: 'Retention', url: '/v1/admin/b6/qa/verify/retention' },
    { title: 'Cases', url: '/v1/admin/b6/qa/verify/incidents' },
    { title: 'Appeals', url: '/v1/admin/b6/qa/verify/appeals' },
    { title: 'Reviewers disagreeing', url: '/v1/admin/b6/reviewer-disagreement' },
    { title: 'Past submissions of results', url: '/v1/admin/b6/qa/verify/submissions' },
    { title: 'Authorisation regression', url: '/v1/b8/ops/authz-regression' },
  ],
  actions: [
    { title: 'Record the permissions baseline', url: '/v1/admin/b7/qa/authz-baseline', body: () => ({}), show: true, success: 'Recorded.' },
    { title: 'Check accessibility of the pages', url: '/v1/admin/b6/qa/accessibility', body: () => ({}), show: true, success: 'Checked.' },
    { title: 'Check how the service handles two things at once', url: '/v1/admin/b7/qa/concurrency', body: () => ({}), show: true, success: 'Checked.' },
    { title: 'Try an unsafe input', fields: [{ name: 'text', label: 'Text to test', type: 'textarea', rows: 3 }], url: '/v1/admin/b6/qa/unsafe-input-check', body: (v) => ({ text: v.text }), show: true, success: 'Tested.' },
    { title: 'Make sense of a test run', fields: [{ name: 'output', label: 'Paste the test output', type: 'textarea', rows: 8 }], url: '/v1/admin/b6/qa/classify-failures', body: (v) => ({ output: v.output }), show: true, success: 'Done.' },
  ],
});

opsPage({
  path: '/admin/integration/performance', title: 'Speed checks', code: 'FE-INT-008', group: 'Integration', icon: 'activity', order: 8,
  lede: 'How the service behaves under load. Run these outside exam hours.',
  panels: [
    { title: 'Last report', url: '/v1/admin/b6/perf/report' },
    { title: 'Benchmarks', url: '/v1/admin/b7/perf/benchmarks' },
    { title: 'Capacity records', url: '/v1/admin/b6/capacity-records' },
    { title: 'Measured resources', url: '/v1/admin/b6/resources' },
    { title: 'Query time limits', url: '/v1/admin/b6/query-timeouts' },
  ],
  note: { title: 'Not during an exam', body: 'These tests put real load on the service. Run them when nobody is sitting an exam.' },
  actions: [
    { title: 'Run a benchmark', url: '/v1/admin/b7/perf/benchmarks', body: () => ({}), ask: { consequence: 'Adds load for a short time.' }, show: true, success: 'Finished.' },
    { title: 'Test how the service copes when pushed', url: '/v1/admin/b7/perf/backpressure', body: () => ({}), ask: { consequence: 'Sends a burst of requests.' }, danger: true, show: true, success: 'Finished.' },
    { title: 'Test many callers at once', url: '/v1/admin/b7/perf/api-concurrency', body: () => ({}), ask: { consequence: 'Sends many requests at once.' }, danger: true, show: true, success: 'Finished.' },
    { title: 'Check TLS certificates', fields: [{ name: 'host', label: 'Host (blank for the local file)', type: 'text', required: false }], url: '/v1/admin/b6/tls/check', body: (v) => (v.host ? { host: v.host } : {}), show: true, success: 'Checked.' },
  ],
});

opsPage({
  path: '/admin/integration/operations-tools', title: 'Operations tools', code: 'FE-INT-009', group: 'Integration', icon: 'tool', order: 9,
  lede: 'Backups, restores, duplicates, orphans and model pins, for the person on call.',
  panels: [
    { title: 'Duplicate sessions', url: '/v1/b8/ops/session-duplicates' },
    { title: 'Evidence with no owner', url: '/v1/b8/ops/orphans' },
    { title: 'Which model each job uses', url: '/v1/b8/ops/model-pins' },
  ],
  actions: [
    { title: 'Check a backup restores', url: '/v1/b8/ops/backup-verify', body: () => ({}), show: true, success: 'Verified.' },
    { title: 'Practise a restore', url: '/v1/b8/ops/restore-drill', body: () => ({}), ask: { consequence: 'Restores to a scratch copy. Live data is not touched.' }, show: true, success: 'Drill finished.' },
    { title: 'Sweep up stuck sessions', url: '/v1/b8/ops/cleanup-sweep', body: () => ({}), ask: { consequence: 'Closes sessions that cannot continue.' }, show: true, success: 'Swept.' },
    { title: 'Quarantine orphaned evidence', url: '/v1/b8/ops/orphans/quarantine', body: () => ({}), ask: { consequence: 'Moves evidence with no session into quarantine for a decision.' }, show: true, success: 'Done.' },
    { title: 'Tidy one session', fields: [{ name: 'sid', label: 'Session id', type: 'text' }], url: '/v1/b8/ops/sessions/{sid}/cleanup', body: () => ({}), success: 'Tidied.' },
  ],
});
