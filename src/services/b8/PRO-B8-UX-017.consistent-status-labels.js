import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

const T = (text, tone, sym) => ({ text, tone, symbol: sym });
/** One label, tone and symbol per status value, everywhere. Tone is never the only signal: every label has a word and a symbol. */
export const LABELS = {
  session: { waiting: T('Waiting', 'neutral', '…'), admitted: T('Admitted', 'ok', '✔'), active: T('In progress', 'ok', '▶'), paused: T('Paused', 'warn', '⏸'), locked: T('Locked', 'bad', '■'), disconnected: T('Disconnected', 'bad', '✖'), submitted: T('Submitted', 'ok', '✔'), closed: T('Closed', 'neutral', '•'), abandoned: T('Abandoned', 'warn', '▲'), terminated: T('Ended by staff', 'bad', '■') },
  incident: { open: T('Open', 'warn', '▲'), assigned: T('Assigned', 'neutral', '•'), under_review: T('Under review', 'neutral', '…'), awaiting_candidate: T('Waiting for candidate', 'warn', '…'), finding_recorded: T('Finding recorded', 'ok', '✔'), escalated: T('Escalated', 'bad', '▲'), closed: T('Closed', 'neutral', '•'), appealed: T('Appealed', 'warn', '▲') },
  alert: { open: T('Open', 'warn', '▲'), acknowledged: T('Acknowledged', 'neutral', '•'), dismissed: T('Dismissed', 'neutral', '•'), irrelevant: T('Not relevant', 'neutral', '•'), inconclusive: T('Inconclusive', 'neutral', '?'), investigate: T('To investigate', 'warn', '▲') },
  severity: { info: T('Information', 'neutral', 'i'), low: T('Low', 'neutral', '•'), medium: T('Medium', 'warn', '▲'), high: T('High', 'bad', '▲'), critical: T('Critical', 'bad', '✖') },
  evidence: { uploading: T('Uploading', 'neutral', '…'), sealed: T('Sealed', 'ok', '✔'), deleted: T('Deleted', 'neutral', '•'), delete_failed: T('Deletion failed', 'bad', '✖') },
  pause: { pending: T('Waiting for a decision', 'warn', '…'), approved: T('Approved', 'ok', '✔'), denied: T('Declined', 'bad', '✖') },
  identity: { pending: T('Waiting', 'neutral', '…'), passed: T('Verified', 'ok', '✔'), failed: T('Not verified', 'bad', '✖'), manual_passed: T('Verified by a person', 'ok', '✔'), appealed: T('Under appeal', 'warn', '▲') },
  job: { queued: T('Queued', 'neutral', '…'), running: T('Running', 'neutral', '▶'), succeeded: T('Done', 'ok', '✔'), failed: T('Failed', 'bad', '✖'), dead: T('Gave up', 'bad', '✖'), cancelled: T('Cancelled', 'neutral', '•'), blocked: T('Blocked', 'warn', '▲') },
  notification: { queued: T('Queued', 'neutral', '…'), sending: T('Sending', 'neutral', '…'), sent: T('Sent', 'ok', '✔'), delivered: T('Delivered', 'ok', '✔'), failed: T('Failed', 'bad', '✖'), suppressed: T('Not sent (opted out)', 'neutral', '•'), dead: T('Gave up', 'bad', '✖') },
  health: { ok: T('Working', 'ok', '✔'), degraded: T('Degraded', 'warn', '▲'), down: T('Down', 'bad', '✖'), not_configured: T('Not set up', 'neutral', '•') },
  stream: { expected: T('Expected', 'neutral', '…'), live: T('Live', 'ok', '●'), lost: T('Lost', 'bad', '✖'), ended: T('Ended', 'neutral', '•') },
};
const here = path.dirname(fileURLToPath(import.meta.url)); const MIGRATIONS = path.resolve(here, '../../../migrations');
export default defineService(
  { code: 'PRO-B8-UX-017', key: 'b8UxStatusLabels', name: 'Consistent Status Labels', status: 'ui_untested', limitations: 'The label catalogue and its completeness check against the database enumerations are tested; how labels render (colour, symbol) in each page was not seen in a browser.' },
  () => ({
    domains() { return Object.keys(LABELS); },
    label(domain, value) { const d = LABELS[domain]; if (!d) throw badRequest(`unknown status domain ${domain}`); const l = d[value]; if (!l) return { text: String(value).replace(/_/g, ' '), tone: 'neutral', symbol: '?', unknown: true, aria: `Status: ${String(value).replace(/_/g, ' ')}` }; return { ...l, aria: `Status: ${l.text}` }; },
    catalogue() { return LABELS; },
    /** Reads the CHECK (col IN (...)) enumerations in the migrations and reports any value that has no label, so a new status cannot reach a screen unlabelled. */
    completeness({ dir = MIGRATIONS } = {}) {
      const want = { 'proctoring_sessions.state': 'session', 'proctoring_incidents.status': 'incident', 'proctoring_alerts.status': 'alert', 'proctoring_evidence.state': 'evidence', 'pause_requests.status': 'pause', 'identity_checks.status': 'identity', 'b5_jobs.status': 'job', 'b5_notifications.status': 'notification', 'proctoring_service_health.status': 'health', 'proctoring_streams.state': 'stream' }; const sql = fs.readdirSync(dir).filter((n) => /\.sql$/.test(n) && !/\.down\./.test(n)).sort().map((n) => fs.readFileSync(path.join(dir, n), 'utf8')).join('\n'); const missing = []; let checked = 0;
      for (const [tc, domain] of Object.entries(want)) { const [table, col] = tc.split('.'); const block = new RegExp(`CREATE TABLE ${table} \\(([\\s\\S]*?)\\n\\);`, 'm').exec(sql)?.[1] || new RegExp(`CREATE TABLE ${table} \\(([^;]*)\\);`).exec(sql)?.[1] || ''; const m = new RegExp(`\\b${col}\\s+TEXT[^,]*?CHECK\\s*\\(\\s*${col}\\s+IN\\s*\\(([^)]*)\\)`, 'i').exec(block); if (!m) { missing.push({ domain, column: tc, value: '(enumeration not found)' }); continue; } for (const v of [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])) { checked++; if (!LABELS[domain][v]) missing.push({ domain, column: tc, value: v }); } }
      return { checked, missing, ok: missing.length === 0 };
    },
  }),
);
