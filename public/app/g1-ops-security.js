// MEASUR Proctoring frontend, Batch G1: security and resilience pages. Break-glass access, quarantined evidence, secrets and service
// credentials, scans, risks, recovery objectives and drills, notices, flags, build and release gates, TLS and datasets.
import { opsPage } from './g1-ops-kit.js';
import { fmt } from './g1-core.js';

const G = 'Security';
const sel = (values) => values.map((v) => ({ value: v, label: fmt.words(v) }));

opsPage({
  path: '/admin/security/break-glass', title: 'Emergency access', code: 'FE-SEC-001', group: G, icon: 'alert', order: 1, groupOrder: 7,
  lede: 'Temporary access to something you would not normally see. Always with a reason, always approved by someone else, always on record.',
  panels: [{ title: 'Requests and grants', url: '/v1/admin/b6/break-glass', pick: (d) => d.grants }],
  actions: [
    { title: 'Ask for emergency access', fields: [{ name: 'scope', label: 'What do you need', type: 'text' }, { name: 'reason', label: 'Why it cannot wait', type: 'textarea', rows: 3, minLength: 20 }, { name: 'minutes', label: 'How long (minutes)', type: 'number', value: 30, min: 5, max: 240 }], url: '/v1/admin/b6/break-glass', body: (v) => ({ scope: v.scope, reason: v.reason, minutes: Number(v.minutes) }), success: 'Asked. Someone else must approve.', reload: true },
    { title: 'Decide a request', note: 'You cannot decide your own.', fields: [{ name: 'id', label: 'Request id', type: 'text' }, { name: 'approve', label: 'Approve', type: 'checkbox', required: false }, { name: 'note', label: 'Why', type: 'text', minLength: 5 }], url: '/v1/admin/b6/break-glass/{id}/decision', body: (v) => ({ approve: !!v.approve, note: v.note }), success: 'Recorded.', reload: true },
    { title: 'End access early', fields: [{ name: 'id', label: 'Grant id', type: 'text' }], url: '/v1/admin/b6/break-glass/{id}/end', body: () => ({}), success: 'Access ended.', reload: true },
  ],
});

opsPage({
  path: '/admin/security/quarantine', title: 'Quarantined evidence', code: 'FE-SEC-002', group: G, icon: 'archive', order: 2,
  lede: 'Files held back because something looked wrong. Release or remove each one deliberately.',
  panels: [
    { title: 'In quarantine', url: '/v1/admin/b6/quarantine', pick: (d) => d.items },
    { title: 'Possible misuse of evidence', url: '/v1/admin/b6/evidence-abuse' },
    { title: 'Who opened streams', url: '/v1/admin/b7/media/stream-access', hint: 'Looking at live video is logged too.' },
    { title: 'Unusual stream access', url: '/v1/admin/b7/media/stream-access/anomalies' },
  ],
  actions: [
    { title: 'Decide on a file', fields: [{ name: 'evidenceId', label: 'Evidence id', type: 'text' }, { name: 'decision', label: 'Decision', type: 'select', options: sel(['release', 'delete']) }, { name: 'note', label: 'Why', type: 'text', minLength: 10 }], url: '/v1/admin/b6/quarantine/{evidenceId}/decision', body: (v) => ({ decision: v.decision, note: v.note }), ask: { consequence: 'Release returns it to normal use. Delete removes it for good.' }, success: 'Recorded.', reload: true },
    { title: 'Look for misuse now', url: '/v1/admin/b6/evidence-abuse/scan', body: () => ({}), show: true, success: 'Scan finished.' },
    { title: 'Review a misuse finding', fields: [{ name: 'id', label: 'Finding id', type: 'text' }, { name: 'dismiss', label: 'Nothing wrong, dismiss it', type: 'checkbox', required: false }], url: '/v1/admin/b6/evidence-abuse/{id}/review', body: (v) => ({ dismiss: !!v.dismiss }), success: 'Recorded.' },
  ],
});

opsPage({
  path: '/admin/security/secrets', title: 'Secrets and credentials', code: 'FE-SEC-003', group: G, icon: 'key', order: 3,
  lede: 'Keys that let the service prove who it is. Rotate them in three steps: stage, activate, retire.',
  panels: [
    { title: 'Rotations', url: '/v1/admin/b6/secret-rotations', pick: (d) => d.rotations },
    { title: 'Service credentials', url: '/v1/admin/b6/service-credentials' },
    { title: 'Where secrets are kept', url: '/v1/admin/b6/secrets/report' },
    { title: 'Evidence key rotations', url: '/v1/admin/b6/evidence-keys/rotations' },
    { title: 'Backup access log', url: '/v1/admin/b6/backup-access/log' },
    { title: 'Sign-in anomalies', url: '/v1/admin/b6/auth-anomalies' },
    { title: 'Probing signals', url: '/v1/admin/b6/enumeration-signals' },
  ],
  note: { title: 'Some actions ask you to confirm it is you', body: 'Rotating a secret or ending someone’s sign-in asks for a recent second step. If asked, complete it and try again.' },
  actions: [
    { title: 'Stage a new secret', fields: [{ name: 'name', label: 'Which secret', type: 'text' }, { name: 'secret', label: 'New value', type: 'password' }], url: '/v1/admin/b6/secret-rotations/{name}/stage', body: (v) => ({ secret: v.secret }), success: 'Staged. It is not in use yet.', reload: true },
    { title: 'Activate a staged secret', fields: [{ name: 'name', label: 'Which secret', type: 'text' }, { name: 'fingerprint', label: 'Fingerprint', type: 'text' }, { name: 'overlapMinutes', label: 'Old one works for (minutes)', type: 'number', value: 60 }], url: '/v1/admin/b6/secret-rotations/{name}/activate', body: (v) => ({ fingerprint: v.fingerprint, overlapMinutes: Number(v.overlapMinutes) }), ask: { consequence: 'The new secret becomes the main one.' }, success: 'Activated.', reload: true },
    { title: 'Retire the old secret', fields: [{ name: 'name', label: 'Which secret', type: 'text' }, { name: 'fingerprint', label: 'Fingerprint', type: 'text' }], url: '/v1/admin/b6/secret-rotations/{name}/retire', body: (v) => ({ fingerprint: v.fingerprint }), danger: true, ask: { consequence: 'Anything still using it stops working.' }, success: 'Retired.', reload: true },
    { title: 'Sign someone out everywhere', fields: [{ name: 'userRef', label: 'Who', type: 'text' }, { name: 'reason', label: 'Why', type: 'text', minLength: 10 }], url: '/v1/admin/b6/force-logout', body: (v) => ({ userRef: v.userRef, reason: v.reason }), danger: true, ask: { consequence: 'Every device they are signed in on is signed out now.' }, success: 'Signed out.' },
    { title: 'Revoke a service credential', fields: [{ name: 'jti', label: 'Credential id', type: 'text' }, { name: 'reason', label: 'Why', type: 'text', minLength: 5 }], url: '/v1/admin/b6/service-credentials/{jti}/revoke', body: (v) => ({ reason: v.reason }), danger: true, success: 'Revoked.', reload: true },
    { title: 'Rotate evidence keys', url: '/v1/admin/b6/evidence-keys/rotate', body: () => ({}), ask: { consequence: 'New evidence is sealed with a new key. Old evidence stays readable.' }, show: true, success: 'Rotated.' },
  ],
});

opsPage({
  path: '/admin/security/scans', title: 'Security scans', code: 'FE-SEC-004', group: G, icon: 'search', order: 4,
  lede: 'Automatic checks for leaked secrets, unsafe pages, open routes and risky dependencies.',
  panels: [
    { title: 'Dependency findings', url: '/v1/admin/b6/dependency-findings' },
    { title: 'Injection scan', url: '/v1/admin/b7/security/injection-scan' },
    { title: 'Access control', url: '/v1/admin/b7/security/access-control' },
    { title: 'Keys', url: '/v1/admin/b7/security/keys' },
    { title: 'Upload safety', url: '/v1/admin/b7/security/upload-test' },
    { title: 'Request size limits', url: '/v1/admin/b7/security/body-limits' },
    { title: 'Security events', url: '/v1/admin/b7/security/events' },
    { title: 'Object-level checks', url: '/v1/admin/b7/auth/object-level' },
    { title: 'Institution separation', url: '/v1/admin/b7/auth/institution-isolation' },
    { title: 'Exam scope', url: '/v1/admin/b7/auth/exam-scope' },
    { title: 'Cross-site protection', url: '/v1/admin/b7/auth/csrf' },
    { title: 'Environments', url: '/v1/admin/b6/environments/check' },
  ],
  actions: [
    { title: 'Scan for secrets in code', url: '/v1/admin/b6/scans/secrets', body: () => ({}), show: true, success: 'Scan finished.' },
    { title: 'Scan pages for script injection', url: '/v1/admin/b6/scans/xss', body: () => ({}), show: true, success: 'Scan finished.' },
    { title: 'Scan the browser code for secrets', url: '/v1/admin/b6/scans/client-secrets', body: () => ({}), show: true, success: 'Scan finished.' },
    { title: 'Check every route has a permission', url: '/v1/admin/b6/scans/route-permissions', body: () => ({}), show: true, success: 'Check finished.' },
    { title: 'Check test data is kept apart', url: '/v1/admin/b6/scans/test-data', body: () => ({}), show: true, success: 'Check finished.' },
    { title: 'Scan dependencies', url: '/v1/admin/b6/dependency-scan', body: () => ({}), show: true, success: 'Scan finished.' },
    { title: 'Decide on a finding', fields: [{ name: 'id', label: 'Finding id', type: 'text' }, { name: 'status', label: 'Decision', type: 'select', options: sel(['fix', 'accepted', 'not_affected']) }, { name: 'note', label: 'Why', type: 'text', minLength: 10 }], url: '/v1/admin/b6/dependency-findings/{id}/triage', body: (v) => ({ status: v.status, note: v.note }), success: 'Recorded.', reload: true },
  ],
});

opsPage({
  path: '/admin/security/risks', title: 'Risk register', code: 'FE-SEC-005', group: G, icon: 'flag', order: 5,
  lede: 'Known risks, who owns each, and which reviews are overdue.',
  panels: [{ title: 'Risks', url: '/v1/admin/b6/risks', pick: (d) => d, every: 60000 }],
  actions: [
    { title: 'Add a risk', fields: [{ name: 'title', label: 'What could go wrong', type: 'text', minLength: 5 }, { name: 'likelihood', label: 'How likely', type: 'select', options: sel(['low', 'medium', 'high']) }, { name: 'impact', label: 'How bad', type: 'select', options: sel(['low', 'medium', 'high']) }, { name: 'owner', label: 'Owner', type: 'text' }, { name: 'mitigation', label: 'What reduces it', type: 'textarea', rows: 3, required: false }], url: '/v1/admin/b6/risks', success: 'Added.', reload: true },
  ],
});

opsPage({
  path: '/admin/security/recovery', title: 'Recovery plan and drills', code: 'FE-SEC-006', group: G, icon: 'life-buoy', order: 6,
  lede: 'How quickly we promise to be back, and practice runs that prove it.',
  panels: [
    { title: 'Promises', url: '/v1/admin/b6/objectives' },
    { title: 'Practice runs', url: '/v1/admin/b6/recovery/drills' },
    { title: 'Disaster plan', url: '/v1/admin/b7/dr-runbook' },
  ],
  actions: [
    { title: 'Set the data-loss promise (RPO)', fields: [{ name: 'minutes', label: 'Minutes of data we may lose', type: 'number', min: 1 }], method: 'PUT', url: '/v1/admin/b6/objectives/rpo', body: (v) => ({ minutes: Number(v.minutes) }), success: 'Saved.', reload: true },
    { title: 'Set the time-to-recover promise (RTO)', fields: [{ name: 'minutes', label: 'Minutes to be back', type: 'number', min: 1 }], method: 'PUT', url: '/v1/admin/b6/objectives/rto', body: (v) => ({ minutes: Number(v.minutes) }), success: 'Saved.', reload: true },
    { title: 'Run a drill', fields: [{ name: 'scenario', label: 'Scenario', type: 'select', options: sel(['database_restore', 'region_loss', 'key_loss', 'ransomware']) }], url: '/v1/admin/b6/recovery/drills/run', body: (v) => ({ scenario: v.scenario }), show: true, success: 'Drill finished.', reload: true },
  ],
});

opsPage({
  path: '/admin/security/notices', title: 'Notices and maintenance', code: 'FE-SEC-007', group: G, icon: 'bell', order: 7,
  lede: 'What candidates and staff are told about outages and planned work.',
  panels: [
    { title: 'Notices', url: '/v1/admin/b6/notices', pick: (d) => d.notices },
    { title: 'Planned work', url: '/v1/admin/b6/maintenance' },
    { title: 'What people see now', url: '/v1/status' },
  ],
  actions: [
    { title: 'Write a notice', fields: [{ name: 'title', label: 'Title', type: 'text', minLength: 5 }, { name: 'body', label: 'What to tell people', type: 'textarea', rows: 4, minLength: 10 }, { name: 'severity', label: 'How serious', type: 'select', options: sel(['info', 'warning', 'outage']) }], url: '/v1/admin/b6/notices', success: 'Saved as a draft.', reload: true },
    { title: 'Publish a notice', fields: [{ name: 'id', label: 'Notice id', type: 'text' }], url: '/v1/admin/b6/notices/{id}/publish', body: () => ({}), ask: { consequence: 'Everyone can see it straight away.' }, success: 'Published.', reload: true },
    { title: 'Withdraw a notice', fields: [{ name: 'id', label: 'Notice id', type: 'text' }], url: '/v1/admin/b6/notices/{id}/withdraw', body: () => ({}), success: 'Withdrawn.', reload: true },
    { title: 'Mark planned work as done', fields: [{ name: 'id', label: 'Maintenance id', type: 'text' }, { name: 'note', label: 'Note', type: 'text', required: false }], url: '/v1/admin/b6/maintenance/{id}/complete', body: (v) => ({ note: v.note || '' }), success: 'Completed.', reload: true },
  ],
});

opsPage({
  path: '/admin/security/releases', title: 'Build and release gates', code: 'FE-SEC-008', group: G, icon: 'git-branch', order: 8,
  lede: 'Is this build the one we meant to ship, did the checks pass, and can it go out?',
  panels: [
    { title: 'Can we release?', url: '/v1/admin/b6/ci/can-release' },
    { title: 'Running and recorded', url: '/v1/admin/b7/releases' },
    { title: 'Rollback plan', url: '/v1/admin/b7/releases/rollback-plan' },
    { title: 'Database changes waiting', url: '/v1/admin/b6/migrations/plan' },
    { title: 'Database change history', url: '/v1/admin/b6/migrations/history' },
    { title: 'Switches', url: '/v1/admin/b6/flags', pick: (d) => d.flags },
  ],
  actions: [
    { title: 'Run the release checks', url: '/v1/admin/b6/ci/run', body: () => ({}), show: true, success: 'Checks finished.' },
    { title: 'Run the smoke test', fields: [{ name: 'baseUrl', label: 'Address to test', type: 'url' }], url: '/v1/admin/b6/smoke-test', body: (v) => ({ baseUrl: v.baseUrl }), show: true, success: 'Smoke test finished.' },
    { title: 'Switch a feature off at once', fields: [{ name: 'name', label: 'Feature switch', type: 'text' }, { name: 'reason', label: 'Why', type: 'text', minLength: 5 }], url: '/v1/admin/b6/flags/{name}/kill', body: (v) => ({ reason: v.reason }), danger: true, ask: { consequence: 'The feature is off for everyone now.' }, success: 'Switched off.', reload: true },
    { title: 'Mark a release as rolled back', fields: [{ name: 'version', label: 'Version', type: 'text' }], url: '/v1/admin/b7/releases/{version}/rolled-back', body: () => ({}), success: 'Recorded.', reload: true },
  ],
});

opsPage({
  path: '/admin/security/datasets', title: 'Training data', code: 'FE-SEC-009', group: G, icon: 'database', order: 9,
  lede: 'Who may use data for training or testing models, and every time they did.',
  inputs: [{ name: 'id', label: 'Dataset id (for the access log)', type: 'text' }],
  panels: [
    { title: 'Datasets', url: '/v1/admin/b6/datasets' },
    { title: 'Who opened it', url: '/v1/admin/b6/datasets/{id}/access-log', needs: 'Type a dataset id above.' },
    { title: 'Where models drift', url: '/v1/admin/b6/ai/monitoring' },
    { title: 'Inference use', url: '/v1/admin/b6/ai/inference' },
  ],
  actions: [
    { title: 'Register a dataset', fields: [{ name: 'name', label: 'Name', type: 'text' }, { name: 'purpose', label: 'What it is for', type: 'text', minLength: 10 }, { name: 'source', label: 'Where it came from', type: 'text' }], url: '/v1/admin/b6/datasets', success: 'Registered.', reload: true },
    { title: 'Give someone access', fields: [{ name: 'id', label: 'Dataset id', type: 'text' }, { name: 'grantee', label: 'Who', type: 'text' }, { name: 'days', label: 'For how many days', type: 'number', value: 30, min: 1, max: 365 }], url: '/v1/admin/b6/datasets/{id}/grants', body: (v) => ({ grantee: v.grantee, days: Number(v.days) }), success: 'Granted.', reload: true },
    { title: 'Take access away', fields: [{ name: 'gid', label: 'Grant id', type: 'text' }], url: '/v1/admin/b6/dataset-grants/{gid}/revoke', body: () => ({}), danger: true, success: 'Revoked.' },
  ],
});
