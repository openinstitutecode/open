// MEASUR Proctoring frontend, Batch G1: one candidate session as seen from the desk. Everything an invigilator does to
// a single session is on this page: look, talk to the candidate, pause or resume, take notes, tick the checklist,
// raise an incident, or hand it up.
import { h, route, api, navigate, fmt, mount, poll, parseHash, explainError } from './g1-core.js';
import {
  pageHead, card, chip, statusChip, button, banner, empty, viewState, kv, toast, toastError, confirmDialog, promptDialog,
  stat, tabs, table, form, timeline, icon, countdown, tag, breadcrumbs, readable, jsonView, modal, loadingBlock,
} from './g1-ui.js';
import { severityChip, bandChip } from './g1-desk.js';

const base = (sid) => `/v1/b8/desk/sessions/${sid}`;

route('/desk/session/:sid', {
  title: 'Session', roles: ['invigilator', 'supervisor'], code: 'FE-DSK-010',
  sample: { path: '/desk/session/$SESSION_ID' },
  render(ctx) {
    const sid = ctx.params.sid;
    const head = h('div', {});
    const body = h('div', {});
    const t = tabs({
      label: 'Session sections', persist: `desk.session.${sid}`,
      tabs: [
        { id: 'overview', label: 'Overview', render: () => overviewTab(sid, ctx) },
        { id: 'timeline', label: 'Timeline', render: () => timelineTab(sid, ctx) },
        { id: 'evidence', label: 'Evidence', render: () => evidenceTab(sid, ctx) },
        { id: 'talk', label: 'Talk to candidate', render: () => messagesTab(sid, ctx) },
        { id: 'notes', label: 'Notes and marks', render: () => notesTab(sid, ctx) },
        { id: 'checklist', label: 'Checklist', render: () => checklistTab(sid, ctx) },
        { id: 'act', label: 'Raise or hand up', render: () => actionsTab(sid, ctx) },
      ],
    });
    // the header shows the live clock and state without waiting for a tab
    viewState(head, () => api.get(`/v1/b8/desk/sessions?${'limit=100'}`, { signal: ctx.signal, quiet: true }), (list) => {
      const s = (list.items || []).find((x) => x.sessionId === sid);
      if (!s) return h('p', { class: 'muted' }, `Session ${sid}`);
      return h('div', { class: 'cluster between' },
        h('div', { class: 'cluster' }, h('h2', {}, s.studentRef), statusChip('session', s.state), bandChip(s.band), s.openAlerts ? chip('warn', `${s.openAlerts} open alerts`) : null),
        typeof s.remainingMs === 'number' ? h('div', {}, h('span', { class: 'small muted' }, 'Time left '), countdown(Date.now() + s.remainingMs, { class: 'num strong' })) : null);
    }, { signal: ctx.signal, skeletonLines: 1, isEmpty: () => false });
    return h('div', { class: 'stack stack-5' },
      breadcrumbs([{ label: 'Live board', href: '#/desk/board' }, { label: 'Session' }]),
      pageHead({ title: 'Session', lede: 'Look first, ask the candidate, and only then act.' }), head, t.el || t);
  },
});

/* Overview: is the record intact, why is it flagged, can I pause or resume */
function overviewTab(sid, ctx) {
  const wrap = h('div', { class: 'stack stack-5' });
  const integrity = h('div', {});
  viewState(integrity, () => api.get(`${base(sid)}/integrity`, { signal: ctx.signal }), (d) => card({
    title: 'Is the record intact?', actions: [chip(d.label?.tone === 'ok' ? 'ok' : 'warn', d.label?.text || fmt.words(d.state))],
    body: h('div', { class: 'stack stack-2' }, h('p', {}, d.message), kv([['Events checked', d.eventChain?.checked], ['Evidence files checked', d.evidence?.checked], ['Failed checks', (d.evidence?.failed || []).length]])),
  }), { signal: ctx.signal, skeletonLines: 2 });

  const risk = h('div', {});
  viewState(risk, () => api.get(`${base(sid)}/risk`, { signal: ctx.signal }), (d) => card({
    title: 'Why this session is flagged', subtitle: d.advisoryNotice,
    body: (d.indicators || []).length ? h('div', { class: 'stack stack-3' }, d.indicators.map((i) => h('div', { class: 'stack stack-2' },
      h('div', { class: 'cluster between' }, h('strong', {}, i.title), h('div', { class: 'cluster cluster-2' }, severityChip(i.severity), chip('info', fmt.words(i.status)))),
      h('p', { class: 'small muted' }, i.source),
      (i.observed || []).length ? h('div', {}, readable(i.observed)) : null)))
      : h('p', { class: 'muted' }, 'No indicators for this session.'),
  }), { signal: ctx.signal, skeletonLines: 2 });

  const pause = h('div', {});
  const pauseView = viewState(pause, () => api.get(`${base(sid)}/pause`, { signal: ctx.signal }), (d) => card({
    title: 'Pause and resume',
    actions: [statusChip('session', d.state)],
    body: h('div', { class: 'stack' },
      kv([['Times paused', d.pauseCount], ['Paused for', d.pausedForMs ? fmt.duration(d.pausedForMs) : '—']]),
      (d.pending || []).length
        ? h('div', { class: 'stack stack-3' }, h('h4', {}, 'The candidate asked for a pause'), d.pending.map((r) => pauseRequestRow(r, pauseView)))
        : h('p', { class: 'muted' }, d.why?.decidePause || 'No pause request is waiting.'),
      d.can?.resume ? button({ label: 'Resume the exam', variant: 'primary', icon: 'play', onClick: () => resume(sid, pauseView) }) : h('p', { class: 'small muted' }, d.why?.resume || '')),
  }), { signal: ctx.signal, skeletonLines: 2 });

  wrap.append(integrity, risk, pause);
  return wrap;
}

function pauseRequestRow(r, view) {
  const id = r.id || r.requestId;
  return h('div', { class: 'card card-pad stack stack-3' },
    h('p', {}, r.reason || 'No reason given'),
    h('div', { class: 'cluster' },
      button({ label: 'Approve the pause', variant: 'primary', size: 'sm', onClick: async () => {
        try { await api.post(`/v1/b8/desk/pause-requests/${id}`, { approve: true }); toast('Pause approved.'); view.reload(); } catch (e) { toastError(e); }
      } }),
      button({ label: 'Decline', size: 'sm', onClick: async () => {
        const note = await promptDialog({ title: 'Decline this pause?', label: 'Reason (the candidate can read this)', multiline: true, minLength: 5, confirmLabel: 'Decline' });
        if (note === null || note === undefined) return;
        try { await api.post(`/v1/b8/desk/pause-requests/${id}`, { approve: false, note }); toast('Pause declined.'); view.reload(); } catch (e) { toastError(e); }
      } })));
}

async function resume(sid, view) {
  const reason = await promptDialog({ title: 'Resume the exam?', label: 'Why is it safe to resume?', hint: 'The candidate continues from where they stopped. This is recorded.', multiline: true, minLength: 5, confirmLabel: 'Resume' });
  if (reason === null || reason === undefined) return;
  try { await api.post(`${base(sid)}/resume`, { reason }); toast('The exam resumed.'); view.reload(); } catch (e) { toastError(e); }
}

/* Timeline: what happened, in order, filterable by kind */
function timelineTab(sid, ctx) {
  const host = h('div', {});
  viewState(host, () => api.get(`${base(sid)}/timeline`, { signal: ctx.signal }), (d) => {
    const items = (d.items || []).map((i) => ({ at: i.at, title: fmt.words(i.title), meta: `${fmt.words(i.category)}${i.severity && i.severity !== 'info' ? ` · ${fmt.words(i.severity)}` : ''}`, kind: ({ high: 'bad', critical: 'bad', medium: 'warn', low: 'info' })[i.severity] || 'neutral' }));
    return table({
      caption: 'Session timeline', filter: { placeholder: 'Filter events' }, exportName: `timeline-${sid.slice(0, 8)}`, pageSize: 50,
      initialSort: { key: 'at', dir: 'desc' },
      columns: [
        { key: 'at', label: 'When', numeric: true, render: (r) => fmt.dateTime(r.at), value: (r) => r.at },
        { key: 'title', label: 'What happened' },
        { key: 'meta', label: 'Kind' },
      ],
      rows: items,
      empty: { icon: 'history', title: 'Nothing recorded yet' },
    });
  }, { signal: ctx.signal });
  return host;
}

/* Evidence: opening a file asks for a purpose first, and is logged */
function evidenceTab(sid, ctx) {
  const host = h('div', {});
  viewState(host, () => api.get(`${base(sid)}/evidence`, { signal: ctx.signal }), (d) => table({
    caption: 'Evidence for this session',
    columns: [
      { key: 'kind', label: 'Kind', render: (r) => fmt.words(r.kind || r.type || 'file') },
      { key: 'at', label: 'Recorded', render: (r) => fmt.dateTime(r.at || r.createdAt) },
      { key: 'open', label: '', sortable: false, render: (r) => button({ label: 'Open', size: 'sm', onClick: () => openEvidence(sid, r) }) },
    ],
    rows: d.items || [],
    empty: { icon: 'file', title: 'No evidence yet', message: 'Snapshots and clips appear once the session produces them.' },
  }), { signal: ctx.signal });
  return host;
}

async function openEvidence(sid, row) {
  const purpose = await promptDialog({ title: 'Why are you opening this?', label: 'Purpose', hint: 'Opening evidence is logged with your reason.', minLength: 5, confirmLabel: 'Open' });
  if (!purpose) return;
  try {
    const r = await api.post(`${base(sid)}/evidence/${row.id || row.evidenceId}/open`, { purpose });
    modal({ title: 'Evidence', body: readable(r), actions: [{ label: 'Close', variant: 'primary' }] });
  } catch (e) { toastError(e); }
}

/* Messages: pre-written templates keep wording calm and consistent */
function messagesTab(sid, ctx) {
  const wrap = h('div', { class: 'stack stack-5' });
  const send = h('div', {});
  viewState(send, () => api.get('/v1/b8/desk/message-templates', { signal: ctx.signal }), (d) => card({
    title: 'Send a message', subtitle: 'The candidate sees it on their exam screen and must acknowledge it.',
    body: form({
      fields: [
        { name: 'templateKey', label: 'Message', type: 'select', required: true, options: (d.templates || []).map((t) => ({ value: t.key, label: t.text })) },
        { name: 'addition', label: 'Add a few words (optional)', type: 'text', required: false, maxLength: 200 },
      ],
      submitLabel: 'Send to candidate',
      onSubmit: async (v) => { await api.post(`${base(sid)}/messages`, { templateKey: v.templateKey, addition: v.addition || null }); toast('Message sent.'); await loadHistory(); },
    }).el,
  }), { signal: ctx.signal, skeletonLines: 2 });
  const history = h('div', {});
  const loadHistory = () => viewState(history, () => api.get(`${base(sid)}/messages`, { signal: ctx.signal, quiet: true }), (d) => card({
    title: 'What was sent',
    body: timeline((d.items || []).map((m) => ({ at: m.at || m.createdAt, title: m.text || fmt.words(m.templateKey), meta: m.acknowledgedAt ? `Seen ${fmt.dateTime(m.acknowledgedAt)}` : 'Not yet seen' })), { empty: 'Nothing has been sent.' }),
  }), { signal: ctx.signal, skeletonLines: 2 });
  loadHistory();
  wrap.append(send, history);
  return wrap;
}

/* Notes and bookmarks */
function notesTab(sid, ctx) {
  const wrap = h('div', { class: 'grid grid-2' });
  const notes = h('div', {});
  const loadNotes = () => viewState(notes, () => api.get(`${base(sid)}/notes`, { signal: ctx.signal, quiet: true }), (d) => timeline((d.items || []).map((n) => ({ at: n.at || n.createdAt, title: n.body, meta: `${n.author || ''} · ${fmt.words(n.visibility || 'private')}` })), { empty: 'No notes yet.' }), { signal: ctx.signal, skeletonLines: 2 });
  const noteForm = form({
    fields: [
      { name: 'body', label: 'Note', type: 'textarea', rows: 4, required: true, minLength: 3, maxLength: 1000, hint: 'Say what you saw, not what you think it means.' },
      { name: 'visibility', label: 'Who can read it', type: 'select', required: true, value: 'private', options: [{ value: 'private', label: 'Only me' }, { value: 'team', label: 'Reviewers and staff on this exam' }] },
    ],
    submitLabel: 'Add note', draftKey: `desk.note.${sid}`,
    onSubmit: async (v) => { await api.post(`${base(sid)}/notes`, v); toast('Note added.'); loadNotes(); },
  });
  const marks = h('div', {});
  const loadMarks = () => viewState(marks, () => api.get(`${base(sid)}/bookmarks`, { signal: ctx.signal, quiet: true }), (d) => timeline((d.items || []).map((b) => ({ at: b.at || b.createdAt, title: b.label, meta: b.offsetMs !== null && b.offsetMs !== undefined ? `At ${fmt.duration(b.offsetMs)}` : '' })), { empty: 'No marks yet.' }), { signal: ctx.signal, skeletonLines: 2 });
  const markForm = form({
    fields: [
      { name: 'label', label: 'Mark this moment', type: 'text', required: true, minLength: 3, maxLength: 120, hint: 'A short label so a reviewer can find it later.' },
      { name: 'offsetSeconds', label: 'Seconds into the exam (optional)', type: 'number', required: false, min: 0 },
    ],
    submitLabel: 'Add mark',
    onSubmit: async (v) => { await api.post(`${base(sid)}/bookmarks`, { label: v.label, offsetMs: v.offsetSeconds ? Number(v.offsetSeconds) * 1000 : null }); toast('Marked.'); loadMarks(); },
  });
  loadNotes(); loadMarks();
  wrap.append(
    card({ title: 'Notes', body: h('div', { class: 'stack' }, noteForm.el, notes) }),
    card({ title: 'Marked moments', body: h('div', { class: 'stack' }, markForm.el, marks) }));
  return wrap;
}

/* Checklist: tick items as you do them; required items are marked */
function checklistTab(sid, ctx) {
  const host = h('div', {});
  const view = viewState(host, () => api.get(`${base(sid)}/checklist`, { signal: ctx.signal }), (d) => card({
    title: 'Before you close this session', subtitle: 'Required items are marked. Ticking is recorded with your name.',
    body: h('ul', { class: 'stack stack-3', style: { listStyle: 'none', padding: '0', margin: '0' } }, (d.items || []).map((i) => h('li', { class: 'cluster between' },
      h('label', { class: 'cluster cluster-2' },
        h('input', { type: 'checkbox', 'aria-label': i.text, checked: !!i.done, disabled: !!i.blocked, onchange: (e) => toggle(i, e.target.checked, view) }),
        h('span', {}, i.text), i.required ? chip('warn', 'Required') : null),
      i.done ? h('span', { class: 'small muted' }, `${i.by || ''} ${i.at ? fmt.relative(i.at) : ''}`) : i.blocked ? h('span', { class: 'small muted' }, i.blocked) : null))),
  }), { signal: ctx.signal });
  async function toggle(item, on, v) {
    try {
      if (on) await api.post(`${base(sid)}/checklist/${item.id}`, { note: null }); else await api.del(`${base(sid)}/checklist/${item.id}`);
      v.reload();
    } catch (e) { toastError(e); v.reload(); }
  }
  return host;
}

/* Raise an incident or hand the session up to someone with more authority */
function actionsTab(sid, ctx) {
  const incident = form({
    fields: [{ name: 'summary', label: 'What did you observe?', type: 'textarea', rows: 5, required: true, minLength: 10, maxLength: 1500, hint: 'Facts only. A reviewer will decide what they mean.' }],
    submitLabel: 'Open an incident', draftKey: `desk.incident.${sid}`,
    onSubmit: async (v) => {
      const ok = await confirmDialog({ title: 'Open an incident?', consequence: 'A reviewer is asked to look at this session. The candidate is told only if the reviewer needs their explanation.', confirmLabel: 'Open incident' });
      if (!ok) throw new Error('Cancelled');
      const r = await api.post(`${base(sid)}/incidents`, { summary: v.summary });
      toast(`Incident ${r.caseNumber || r.id || ''} opened.`);
    },
  });
  const escalate = form({
    fields: [
      { name: 'toRole', label: 'Hand up to', type: 'select', required: true, value: 'supervisor', options: [{ value: 'supervisor', label: 'My supervisor' }, { value: 'exam_officer', label: 'The exam officer' }] },
      { name: 'severity', label: 'How urgent', type: 'select', required: true, value: 'normal', options: [{ value: 'normal', label: 'Normal' }, { value: 'urgent', label: 'Urgent' }] },
      { name: 'reason', label: 'Why are you handing this up?', type: 'textarea', rows: 4, required: true, minLength: 15, maxLength: 500 },
    ],
    submitLabel: 'Hand up',
    onSubmit: async (v) => { await api.post(`${base(sid)}/escalate`, v); toast('Handed up. They will pick it up.'); },
  });
  return h('div', { class: 'grid grid-2' },
    card({ title: 'Open an incident', subtitle: 'For something a reviewer should look at', body: incident.el }),
    card({ title: 'Hand up', subtitle: 'When you need someone with more authority', body: escalate.el }));
}
