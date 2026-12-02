// Reviewer workspace (PRO-B8-REV-001 to REV-012). All rules live on the server; this page only asks and shows.
import { mountConsole } from './ui8.js';
const f = (name, label, o = {}) => ({ name, label, kind: 'text', ...o });
const iid = f('iid', 'Case id', { in: 'path', required: true });
mountConsole({ title: 'Reviewer workspace', intro: 'Cases are shown without candidate names. Everything you open is logged.', sections: [
  { label: 'My queue', path: '/v1/b8/review/queue', live: true, perm: 'review.workspace', fields: [f('status', 'Status', { kind: 'select', options: ['open', 'assigned', 'under_review', 'awaiting_candidate', 'escalated', 'appealed'] }), f('classification', 'Kind', { kind: 'select', options: ['technical', 'integrity_concern'] })] },
  { label: 'Open a case', path: '/v1/b8/review/cases/:iid', fields: [iid], help: 'The whole case file, metadata only.' },
  { label: 'Is the evidence complete?', path: '/v1/b8/review/cases/:iid/completeness', fields: [iid] },
  { label: 'Check for a conflict', path: '/v1/b8/review/cases/:iid/conflicts', fields: [iid], help: 'Shows relationships the record already contains.' },
  { label: 'Declare conflict status', method: 'POST', path: '/v1/b8/review/cases/:iid/conflicts', fields: [iid, f('hasConflict', 'I have a conflict', { kind: 'checkbox' }), f('detail', 'Details', { kind: 'textarea' })], button: 'Declare' },
  { label: 'Appeal workspace', path: '/v1/b8/review/cases/:iid/appeal', fields: [iid], help: 'Earlier decision makers appear as Reviewer A, B…' },
  { label: 'Decision history', path: '/v1/b8/review/cases/:iid/decisions', fields: [iid] },
  { label: 'Compare two versions', path: '/v1/b8/review/cases/:iid/decisions/compare', fields: [iid, f('a', 'Version A', { required: true }), f('b', 'Version B', { required: true })] },
  { label: 'Compare two cases', path: '/v1/b8/review/compare', fields: [f('a', 'First case id', { required: true }), f('b', 'Second case id', { required: true })] },
  { label: 'Similar closed cases', path: '/v1/b8/review/cases/:iid/similar', fields: [iid] },
  { label: 'Fairness checklist', path: '/v1/b8/review/cases/:iid/fairness', fields: [iid] },
  { label: 'Sign off fairness', method: 'POST', path: '/v1/b8/review/cases/:iid/fairness/sign-off', fields: [iid], button: 'Sign off' },
  { label: 'Who viewed the evidence', path: '/v1/b8/review/cases/:iid/access-audit', fields: [iid, f('actor', 'Person'), f('action', 'Action')] },
  { label: 'Compliance report', path: '/v1/b8/review/compliance', fields: [f('from', 'From (date)'), f('to', 'To (date)')] },
  { label: 'Export a case', method: 'POST', path: '/v1/b8/review/exports', fields: [f('incidentId', 'Case id', { required: true }), f('purpose', 'Purpose', { kind: 'textarea', required: true }), f('format', 'Format', { kind: 'select', options: ['json', 'csv'], required: true }), f('identified', 'Include the candidate reference', { kind: 'checkbox' })], button: 'Create export' },
  { label: 'My exports', path: '/v1/b8/review/exports' },
  { label: 'Download an export', path: '/v1/b8/review/exports/:id', fields: [f('id', 'Export id', { in: 'path', required: true })] },
  { label: 'Ready to close?', path: '/v1/b8/review/cases/:iid/closure', fields: [iid] },
  { label: 'Close a case', method: 'POST', path: '/v1/b8/review/cases/:iid/close', danger: true, perm: 'incident.govern', fields: [iid, f('summary', 'Closing summary', { kind: 'textarea', required: true })], button: 'Close case' },
] });
