// Support console (PRO-B7-SUP-001..013): queue, lookup, troubleshooting, recovery requests, escalation, notes, status and own-action audit.
// Support sees a limited view only; every session view is audited with the reason typed in the box below.
import { $, h, announce, status, getToken, makeApi, shell, errorBox, withLoading } from './common.js';

shell('Support console');
const main = $('#main'); const banner = $('#banner'); const token = getToken();
if (!token) main.replaceChildren(h('div', { class: 'banner warn', role: 'alert' }, 'Sign in through the MEASUR portal; it sends you here with your token.'));
const api = token ? makeApi(token) : null;
const pre = (o) => h('pre', { 'data-json': '' }, JSON.stringify(o, null, 2));
const when = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'under a minute' : m < 120 ? `${m} min` : `${Math.round(m / 60)} h`; };
let reason = '';
const reasonBox = h('label', {}, 'Why are you opening this record? ', h('input', { 'aria-label': 'e.g. candidate phoned about a frozen camera', id: 'reason', required: true, size: 40, placeholder: 'e.g. candidate phoned about a frozen camera', oninput: (e) => { reason = e.target.value.trim(); } }));
const q = (p) => `${p}${p.includes('?') ? '&' : '?'}reason=${encodeURIComponent(reason)}`;
const guard = () => { if (reason.length < 5) { announce('Enter the reason first', 'assertive'); return false; } return true; };

const tabs = { Queue: queueTab, 'Find a session': lookupTab, Notifications: notificationsTab, 'Failed jobs': jobsTab, Integration: integrationTab, Recovery: recoveryTab, Escalations: escalationsTab, Notes: notesTab, 'My actions': auditTab };
function nav() {
  const out = h('div', { id: 'panel' });
  const bar = h('nav', { 'aria-label': 'Sections', role: 'tablist' }, Object.keys(tabs).map((name) => h('button', { class: 'secondary', role: 'tab', 'aria-selected': 'false', onclick: async (e) => { bar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', 'false')); e.currentTarget.setAttribute('aria-selected', 'true'); out.replaceChildren(h('p', {}, 'Loading')); try { out.replaceChildren(await withLoading(out, () => tabs[name]())); announce(`${name} loaded`); } catch (err) { out.replaceChildren(errorBox(err)); } } }, name)));
  main.replaceChildren(reasonBox, bar, out); bar.firstChild.click();
}

async function loadBanner() { try { const s = await api.get('/v1/support/status'); banner.replaceChildren(s.degraded ? h('div', { class: 'banner warn' }, status('Known problem: ', 'warn'), [...s.notices.map((n) => n.title), ...s.providerCircuits.map((c) => `${c.provider} ${c.state}`), ...s.providersFailingProbe.map((p) => `${p} not answering`)].join('; '), ' ', s.tellCandidates) : h('div', { class: 'banner ok' }, status('No known service problems', 'ok'))); } catch { banner.replaceChildren(); } }

async function queueTab() {
  const r = await api.get('/v1/support/queue'); if (!r.count) return h('p', {}, status('Nothing is waiting', 'ok'));
  return h('table', {}, h('caption', {}, `${r.count} item(s), most urgent first`), h('thead', {}, h('tr', {}, ['What', 'Candidate', 'Waiting', ''].map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, r.items.map((i) => h('tr', {}, h('td', {}, status(i.summary, i.priority === 1 ? 'bad' : 'warn')), h('td', {}, i.studentRef || ''), h('td', {}, when(i.waitingMs)), h('td', {}, i.sessionId ? h('button', { onclick: () => openSession(i.sessionId) }, 'Open') : '')))));
}

async function lookupTab() {
  const out = h('div', { id: 'lookup-out' }); const ref = h('input', { id: 'l-ref', 'aria-label': 'Candidate reference or session id', placeholder: 'candidate reference or session id' });
  return h('div', {}, h('form', { onsubmit: async (e) => { e.preventDefault(); const v = ref.value.trim(); if (!v) return; try { const r = await api.get(`/v1/support/lookup?${/^[0-9a-f-]{20,}$/i.test(v) ? 'sessionId' : 'studentRef'}=${encodeURIComponent(v)}`); out.replaceChildren(r.sessions.length ? h('ul', {}, r.sessions.map((s) => h('li', {}, `${s.examId} attempt ${s.attemptNo}: ${s.state} `, h('button', { type: 'button', onclick: () => openSession(s.id) }, 'Open')))) : h('p', {}, 'No session found')); } catch (err) { out.replaceChildren(errorBox(err)); } } }, ref, h('button', {}, 'Search')), out);
}

async function openSession(id) {
  if (!guard()) return; const panel = $('#panel'); panel.replaceChildren(h('p', {}, 'Loading')); const sections = [['Overview', `/v1/support/sessions/${id}`], ['Connection', `/v1/support/sessions/${id}/connectivity`], ['Devices', `/v1/support/sessions/${id}/devices`], ['Uploads', `/v1/support/sessions/${id}/uploads`], ['Portal messages', `/v1/support/sessions/${id}/integration`]];
  const body = h('div', {}); const bar = h('nav', { 'aria-label': 'Session sections' }, sections.map(([name, path]) => h('button', { class: 'secondary', onclick: async () => { body.replaceChildren(h('p', {}, 'Loading')); try { const r = await api.get(q(path)); body.replaceChildren(renderSection(name, r)); } catch (err) { body.replaceChildren(errorBox(err)); } } }, name)));
  panel.replaceChildren(h('h2', {}, `Session ${id.slice(0, 8)}`), bar, body, requestRecoveryForm(id), escalateForm(id)); bar.firstChild.click();
}
function renderSection(name, r) {
  if (name === 'Connection') return h('div', {}, status(r.healthy ? 'No connection problems found' : 'Connection problems found', r.healthy ? 'ok' : 'bad'), h('ul', {}, r.findings.map((f) => h('li', {}, status(`${f.code.replaceAll('_', ' ')}: `, f.level === 'bad' ? 'bad' : f.level === 'warn' ? 'warn' : 'ok'), f.detail, ' ', h('em', {}, f.advice)))));
  if (name === 'Devices') return h('div', {}, status(r.diagnosis.ready ? 'Ready' : 'Not ready', r.diagnosis.ready ? 'ok' : 'bad'), h('ul', {}, r.diagnosis.failed.map((f) => h('li', {}, `${f.label}: `, h('strong', {}, 'tell the candidate: '), f.tell))), pre(r.devices));
  if (name === 'Uploads') return h('ul', {}, r.items.map((i) => h('li', {}, `${i.kind} ${i.state} ${i.percent}%`, i.note ? `, ${i.note}` : '', i.action !== 'none' && i.action !== 'wait' ? ` Next: ${i.action.replaceAll('_', ' ')}` : '')));
  if (name === 'Portal messages') return h('div', {}, r.advice ? h('p', {}, status(r.advice, 'warn')) : h('p', {}, status('No delivery problems', 'ok')), pre(r.items));
  return pre(r);
}
function requestRecoveryForm(id) {
  const kind = h('select', { 'aria-label': 'Recovery type', id: 'r-kind' }, ['reconnect', 'unlock', 'device_replace', 'restart_media'].map((k) => h('option', { value: k }, k.replace('_', ' ')))); const why = h('input', { 'aria-label': 'why recovery is needed (10+ characters)', id: 'r-why', size: 40, placeholder: 'why recovery is needed (10+ characters)' });
  return h('form', { onsubmit: async (e) => { e.preventDefault(); try { await api.post(`/v1/support/sessions/${id}/recovery-requests`, { kind: kind.value, reason: why.value }); announce('Recovery requested; a supervisor will decide'); why.value = ''; } catch (err) { announce(err.message, 'assertive'); } } }, h('h3', {}, 'Ask a supervisor to approve a recovery'), kind, why, h('button', {}, 'Request'));
}
function escalateForm(id) {
  const sev = h('select', { 'aria-label': 'Severity', id: 'e-sev' }, ['low', 'medium', 'high', 'critical'].map((k) => h('option', { value: k, selected: k === 'medium' }, k))); const tk = h('input', { 'aria-label': 'ticket reference', id: 'e-tk', placeholder: 'ticket reference' }); const sum = h('input', { 'aria-label': 'what is wrong (10+ characters)', id: 'e-sum', size: 40, placeholder: 'what is wrong (10+ characters)' });
  return h('form', { onsubmit: async (e) => { e.preventDefault(); try { await api.post('/v1/support/escalations', { ticketRef: tk.value, sessionId: id, severity: sev.value, summary: sum.value }); announce('Escalated with diagnostics attached'); } catch (err) { announce(err.message, 'assertive'); } } }, h('h3', {}, 'Escalate to engineering (diagnostics are attached automatically)'), tk, sev, sum, h('button', {}, 'Escalate'));
}
async function notificationsTab() {
  const out = h('div', {}); const ref = h('input', { 'aria-label': 'candidate reference', id: 'n-ref', placeholder: 'candidate reference' });
  return h('div', {}, h('form', { onsubmit: async (e) => { e.preventDefault(); try { const r = await api.get(`/v1/support/candidates/${encodeURIComponent(ref.value.trim())}/notifications`); out.replaceChildren(r.advice ? h('p', {}, status(r.advice, 'warn')) : '', h('ul', {}, r.messages.map((m) => h('li', {}, `${m.template} by ${m.channel}: `, status(m.status, ['failed', 'dead'].includes(m.status) ? 'bad' : 'ok'), m.reason ? `, ${m.reason}` : '')))); } catch (err) { out.replaceChildren(errorBox(err)); } } }, ref, h('button', {}, 'Look up')), out);
}
async function jobsTab() { const r = await api.get('/v1/support/jobs/failures'); return h('div', {}, h('p', {}, `${r.count} failed job(s)`), r.jobs.length ? h('ul', {}, r.jobs.map((j) => h('li', {}, `${j.type}: ${j.status}, ${j.attempts}/${j.maxAttempts} attempts, ${j.cause}`))) : '', 'Support can read these but not retry them; escalate if one matters.'); }
async function integrationTab() { const r = await api.get('/v1/support/integration/overview'); return h('div', {}, r.widespread ? h('p', {}, status('Many portal messages are failing: probably a platform problem, not one candidate', 'warn')) : h('p', {}, status('No widespread portal delivery problem', 'ok')), pre(r.byCause)); }
async function recoveryTab() { const r = await api.get('/v1/support/recovery-requests'); return r.requests.length ? h('table', {}, h('thead', {}, h('tr', {}, ['Kind', 'Status', 'Requested', 'Expires'].map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, r.requests.map((x) => h('tr', {}, h('td', {}, x.kind), h('td', {}, status(x.status, x.status === 'approved' ? 'ok' : x.status === 'denied' ? 'bad' : 'warn')), h('td', {}, x.requested_at), h('td', {}, x.expires_at || ''))))) : h('p', {}, 'You have no recovery requests'); }
async function escalationsTab() { const r = await api.get('/v1/support/escalations'); return r.escalations.length ? h('ul', {}, r.escalations.map((e) => h('li', {}, `${e.ticket_ref} (${e.severity}): ${e.summary} `, status(e.status, e.status === 'resolved' ? 'ok' : 'warn')))) : h('p', {}, 'No escalations'); }
async function notesTab() {
  const out = h('div', {}); const tk = h('input', { 'aria-label': 'ticket reference', id: 'nt-tk', placeholder: 'ticket reference' }); const body = h('textarea', { 'aria-label': 'Technical facts only. No health or personal circumstances.', id: 'nt-body', rows: 3, placeholder: 'Technical facts only. No health or personal circumstances.' }); const code = h('select', { 'aria-label': 'Resolution code', id: 'nt-code' }, h('option', { value: '' }, '(no resolution code)'));
  api.get('/v1/support/notes/none').then((r) => r.codes.forEach((c) => code.append(h('option', { value: c }, c.replaceAll('_', ' '))))).catch(() => {});
  const show = async () => { try { const r = await api.get(`/v1/support/notes/${encodeURIComponent(tk.value.trim())}`); out.replaceChildren(h('ul', {}, r.notes.map((n) => h('li', {}, `${n.at} ${n.author}: ${n.body}`, n.resolution_code ? ` [${n.resolution_code}]` : '')))); } catch (err) { out.replaceChildren(errorBox(err)); } };
  return h('div', {}, h('form', { onsubmit: async (e) => { e.preventDefault(); try { await api.post('/v1/support/notes', { ticketRef: tk.value.trim(), body: body.value, resolutionCode: code.value || null }); body.value = ''; announce('Note added. Notes cannot be edited.'); await show(); } catch (err) { announce(err.message, 'assertive'); } } }, tk, body, code, h('button', {}, 'Add note')), h('button', { class: 'secondary', onclick: show }, 'Show notes for this ticket'), out);
}
async function auditTab() { const r = await api.get('/v1/support/audit'); return h('div', {}, h('p', {}, r.scope === 'own' ? 'Your recent actions' : 'All support actions'), h('ul', {}, r.actions.map((a) => h('li', {}, `${a.at} ${a.actor} ${a.action} ${a.target_type} ${a.target_id}`)))); }

if (api) { loadBanner(); nav(); }
