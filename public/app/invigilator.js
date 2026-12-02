// Invigilator / examination-officer console (PRO-LIVE-001, 004-007, 2CAM-010, ID-003/005, ACC-002/003/004). Every action is a call the server authorises and audits.
import { $, h, announce, status, getToken, makeApi, mmss, shell, errorBox, withLoading } from './common.js';
import { watch } from '/client/invigilator-wall.js';

shell('Invigilator console');
const main = $('#main'); const token = getToken(); const examId = new URLSearchParams(location.search).get('exam') || '';
if (!token) main.replaceChildren(h('div', { class: 'banner warn', role: 'alert' }, 'Sign in through the MEASUR portal; it sends you here with your token.'));
const api = token ? makeApi(token) : null;
let timer = null; let open = null; const watching = new Map();
const HEALTH = { healthy: ['ok', 'Healthy'], arriving: ['ok', 'Arriving'], expected: ['warn', 'Expected, no frames yet'], never_started: ['warn', 'Not started'], stalled: ['bad', 'Stalled'], lost: ['bad', 'Lost'] };
const stat = (v) => { const [k, t] = HEALTH[v] || ['warn', String(v)]; return status(t, k); };

function init() {
  const input = h('input', { id: 'exam-id', value: examId, 'aria-label': 'Examination id' });
  main.replaceChildren(h('div', { class: 'card' }, h('label', {}, 'Examination ', input), ' ', h('button', { id: 'load', onclick: () => load(input.value.trim()) }, 'Open board')), h('div', { id: 'board' }), h('div', { id: 'detail' }));
  if (examId) load(examId);
}
async function load(id) {
  if (!id) return; clearInterval(timer); const refresh = async () => { await board(id); await identityQueue(id); }; await withLoading($('#board'), refresh); timer = setInterval(refresh, 5000);
}
async function board(id) {
  const box = $('#board');
  try {
    const [d, cams, queue] = await Promise.all([api.get(`/v1/exams/${encodeURIComponent(id)}/dashboard`), api.get(`/v1/exams/${encodeURIComponent(id)}/camera-dashboard`).catch(() => ({ sessions: [] })), api.get(`/v1/exams/${encodeURIComponent(id)}/queue`).catch(() => [])]);
    const camBy = Object.fromEntries((cams.sessions || []).map((s) => [s.sessionId, s.streams]));
    const rows = d.sessions.map((s) => h('tr', { 'data-session': s.sessionId }, h('td', {}, s.studentRef), h('td', {}, status(s.status, s.status === 'active' ? 'ok' : 'warn')), h('td', {}, mmss(s.remainingMs ?? 0)), h('td', {}, String(s.riskScore ?? 0), ' ', h('span', { class: 'sr-only' }, '(review priority only, not a finding)')),
      h('td', {}, ...Object.entries(camBy[s.sessionId] || {}).map(([k, v]) => h('div', {}, `${k.replace('_', ' ')}: `, stat(v.state)))), h('td', {}, s.identity || ''), h('td', {}, h('button', { class: 'secondary', onclick: () => details(s.sessionId) }, 'Open ', s.studentRef))));
    box.replaceChildren(h('h2', {}, `Examination ${d.examId}`), h('p', { id: 'summary' }, `${d.total} candidates. By status: ${Object.entries(d.byStatus).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}. Monitoring degraded: ${d.monitoringDegraded}. With open high alerts: ${d.withOpenHighAlerts}. Least time left: ${d.minRemainingMs == null ? 'n/a' : mmss(d.minRemainingMs)}.`),
      h('table', { 'aria-label': 'Candidates' }, h('thead', {}, h('tr', {}, ...['Candidate', 'Status', 'Time left', 'Review priority', 'Streams', 'Identity', ''].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, rows)),
      h('h2', {}, 'Identity review'), h('div', { id: 'identity-queue' }),
      h('h2', {}, 'Review queue'), queue.length ? h('ul', {}, queue.map((q) => h('li', {}, `${q.studentRef || q.sessionId}: ${q.summary || q.reason || JSON.stringify(q).slice(0, 80)}`))) : h('p', {}, 'Nothing waiting for review.'));
  } catch (e) { box.replaceChildren(errorBox(e)); }
}
async function identityQueue(id) {
  const box = $('#identity-queue'); if (!box) return;
  try {
    const { items } = await api.get(`/v1/exams/${encodeURIComponent(id)}/identity-queue`);
    if (!items.length) return box.replaceChildren(h('p', {}, 'No photos waiting.'));
    box.replaceChildren(...items.map((it) => { const img = h('img', { alt: `Identity photo of candidate ${it.student_ref}`, width: 280, hidden: true }); const num = h('input', { 'aria-label': 'Student ID number printed on the card', placeholder: 'ID number on card' });
      const match = h('input', { type: 'checkbox', 'aria-label': 'Photo matches the person' }); const genuine = h('input', { type: 'checkbox', 'aria-label': 'Card looks genuine' }); const out = h('div', { role: 'status' });
      const decide = async (status, notes) => { try { await api.post(`/v1/sessions/${it.session_id}/identity/${it.check_id}/decide`, { status, notes }); out.textContent = 'Recorded.'; setTimeout(() => identityQueue(id), 600); } catch (e) { out.replaceChildren(errorBox(e)); } };
      return h('div', { class: 'card', 'data-check': it.check_id }, h('strong', {}, `Candidate ${it.student_ref}`), ' ', h('button', { class: 'secondary', onclick: async () => { try { const cred = await api.post(`/v1/evidence/${it.evidence_id}/credential`, {}); const b = await api.blob(`/v1/evidence/${it.evidence_id}?cred=${encodeURIComponent(cred.credential || cred.cred || cred.token)}&purpose=${encodeURIComponent('integrity_review: Identity check before the examination')}`); img.src = URL.createObjectURL(b); img.hidden = false; } catch (e) { out.replaceChildren(errorBox(e)); } } }, 'View photo'), h('div', {}, img),
        h('div', {}, h('label', {}, 'ID number ', num), ' ', h('label', {}, match, ' photo matches'), ' ', h('label', {}, genuine, ' card looks genuine')),
        h('button', { class: 'secondary', onclick: async () => { try { const r = await api.post(`/v1/sessions/${it.session_id}/identity/id-card`, { checkId: it.check_id, cardNumber: num.value, photoMatches: match.checked, cardLooksGenuine: genuine.checked }); out.textContent = r.passed ? 'Identity confirmed.' : 'Not confirmed: ' + (r.reason || 'see check details'); setTimeout(() => identityQueue(id), 600); } catch (e) { out.replaceChildren(errorBox(e)); } } }, 'Submit ID check'), ' ',
        h('button', { class: 'secondary', onclick: () => decide('failed', 'Reviewer could not confirm identity from the photo') }, 'Cannot confirm'), ' ', h('button', { class: 'secondary', onclick: () => api.post(`/v1/sessions/${it.session_id}/identity/live-request`, {}).then(() => { out.textContent = 'Live check requested.'; }).catch((e) => out.replaceChildren(errorBox(e))) }, 'Request live check'), out); }));
  } catch (e) { box.replaceChildren(h('p', {}, status('Identity queue unavailable to your role.', 'warn'))); }
}
async function details(sid) {
  open = sid; const box = $('#detail');
  try {
    const [s, tpl] = await Promise.all([api.get(`/v1/sessions/${sid}`), api.get('/v1/message-templates')]);
    const sel = h('select', { id: 'template', 'aria-label': 'Message template' }, tpl.templates.map((t) => h('option', { value: t.key }, t.text.slice(0, 70))));
    const feeds = h('div', { id: 'feeds', class: 'grid' }); const purpose = h('input', { id: 'purpose', 'aria-label': 'Reason for watching', placeholder: 'Reason for watching (recorded)', size: 36 });
    const watchBtn = (kind, label) => h('button', { class: 'secondary', 'data-feed': kind, onclick: async () => { if (!purpose.value.trim()) { announce('Enter a reason first; viewing is recorded.', 'assertive'); purpose.focus(); return; }
      try { const v = await watch(api, sid, kind, purpose.value.trim()); const cell = h('div', { class: 'card' }, h('strong', {}, label), v, h('button', { class: 'secondary', onclick: async () => { await v.stop?.(); cell.remove(); watching.delete(kind); } }, 'Stop')); feeds.append(cell); watching.set(kind, v); } catch (e) { feeds.append(errorBox(e)); } } }, `Watch ${label}`);
    const act = (label, path, body, id) => h('button', { id, class: 'secondary', onclick: async () => { try { await api.post(path, body()); announce(`${label} done.`); details(sid); } catch (e) { box.prepend(errorBox(e)); } } }, label);
    const reason = h('input', { id: 'reason', 'aria-label': 'Reason', placeholder: 'Reason (recorded)', size: 30 }); const note = h('input', { id: 'note', 'aria-label': 'Private note', placeholder: 'Private note', size: 30 });
    box.replaceChildren(h('div', { class: 'card', id: 'candidate-view' }, h('h2', {}, `Candidate ${s.studentRef}`),
      h('p', {}, status(s.state, s.state === 'active' ? 'ok' : 'warn'), ` · time left ${mmss(s.remainingMs ?? 0)} · review priority ${s.riskScore} (advisory) · pauses used ${s.pausesUsed}`),
      h('h3', {}, 'Identity'), h('p', {}, (s.identity?.checks || []).map((c) => `${c.method}: ${c.status}`).join('; ') || 'No checks'),
      h('h3', {}, 'Devices'), h('ul', {}, (s.devices || []).map((d) => h('li', {}, `${d.role} — ${d.label} — ${d.status}`))),
      h('h3', {}, 'Streams'), h('ul', {}, (s.streams || []).map((x) => h('li', {}, `${x.kind}: `, stat(x.health)))),
      h('h3', {}, 'Open alerts'), (s.openAlerts || []).length ? h('ul', {}, s.openAlerts.map((a) => h('li', {}, `${a.severity || ''} ${a.kind || a.type || ''} — ${a.summary || a.message || ''} `, h('button', { class: 'secondary', onclick: async () => { await api.post(`/v1/alerts/${a.id}/dispose`, { disposition: 'no_action', note: 'Reviewed in console' }); details(sid); } }, 'Mark reviewed')))) : h('p', {}, 'No open alerts.'),
      h('h3', {}, 'Recent events'), h('ul', {}, (s.recentEvents || []).slice(-8).map((e) => h('li', {}, `${e.type} (${e.severity})`)))),
      h('div', { class: 'card' }, h('h3', {}, 'Actions'), h('label', {}, 'Message ', sel), ' ', act('Send message', `/v1/sessions/${sid}/message`, () => ({ templateKey: sel.value }), 'send-message'),
        h('div', {}, reason, ' ', act('Lock session', `/v1/sessions/${sid}/lock`, () => ({ reason: reason.value }), 'lock'), ' ', act('Resume session', `/v1/sessions/${sid}/staff-resume`, () => ({ reason: reason.value }), 'resume')),
        h('div', {}, note, ' ', act('Add note', `/v1/sessions/${sid}/notes`, () => ({ body: note.value, visibility: 'private' }), 'add-note'))),
      h('div', { class: 'card' }, h('h3', {}, 'Live feeds'), h('p', {}, 'Each view needs a reason and is logged. The candidate is told about live viewing in the monitoring notice.'), purpose, ' ', watchBtn('primary_cam', 'webcam'), ' ', watchBtn('screen', 'screen'), ' ', watchBtn('secondary_cam', 'second camera'), ' ', watchBtn('mic', 'microphone'), feeds));
  } catch (e) { box.replaceChildren(errorBox(e)); }
}
if (token) init();
