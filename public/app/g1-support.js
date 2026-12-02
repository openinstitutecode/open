// MEASUR Proctoring frontend, Batch G1: support console. Find a candidate's session, see only what is needed to help,
// run diagnostics, ask for recovery, hand a problem to engineering, and keep resolution notes. Support never sees
// identity images, answers, alerts or findings; the server scrubs them and this screen never asks.
import { h, route, api, navigate, fmt, mount, poll, parseHash, qs } from './g1-core.js';
import {
  pageHead, card, chip, statusChip, button, banner, empty, viewState, kv, toast, toastError, confirmDialog, promptDialog,
  stat, tabs, table, form, timeline, tag, readable, breadcrumbs, livePanel, distribution,
} from './g1-ui.js';

const SUPPORT = ['support', 'admin'];
const supportSession = (sid) => `#/support/session/${sid}`;
const KIND_TEXT = { heartbeat_lost: 'Lost connection', upload_failed: 'Upload failed', stream_lost: 'Camera or screen lost', waiting_long: 'Waiting a long time' };

/* ───── FE-SUP-001 support queue: oldest and most urgent first ───── */
route('/support', {
  title: 'Support', roles: SUPPORT, code: 'FE-SUP-001',
  nav: { group: 'Support', label: 'Queue', icon: 'life-buoy', order: 1, groupOrder: 1, badge: () => api.get('/v1/support/queue', { quiet: true }).then((d) => d.count || 0) },
  render(ctx) {
    const notice = h('div', {});
    viewState(notice, () => api.get('/v1/support/status', { signal: ctx.signal, quiet: true }), (d) => (d.degraded
      ? banner({ kind: 'warn', title: 'There is a service problem right now', body: h('div', {}, (d.notices || []).map((n) => h('p', {}, n.text || n.message || JSON.stringify(n)))) })
      : null), { signal: ctx.signal, isEmpty: () => false, skeletonLines: 1 });
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/support/queue', { signal: ctx.signal, quiet: true }), (d) => h('div', { class: 'stack stack-5' },
      h('div', { class: 'cluster' }, Object.entries(d.byKind || {}).map(([k, v]) => h('span', { class: 'cluster cluster-2' }, tag(KIND_TEXT[k] || fmt.words(k)), h('strong', { class: 'num' }, String(v))))),
      table({
        caption: 'People who need help', filter: { placeholder: 'Find someone' }, initialSort: { key: 'priority', dir: 'asc' },
        columns: [
          { key: 'priority', label: 'Priority', numeric: true },
          { key: 'studentRef', label: 'Candidate' },
          { key: 'examId', label: 'Exam' },
          { key: 'kind', label: 'Problem', render: (r) => KIND_TEXT[r.kind] || fmt.words(r.kind), value: (r) => r.kind },
          { key: 'summary', label: 'What we see' },
          { key: 'waitingMs', label: 'Waiting', numeric: true, render: (r) => fmt.duration(r.waitingMs || 0) },
          { key: 'open', label: '', sortable: false, render: (r) => h('a', { href: supportSession(r.sessionId) }, 'Help') },
        ],
        rows: d.items || [],
        empty: { icon: 'check', title: 'Nobody needs help', message: 'When a candidate has a technical problem, they appear here.' },
      })), { signal: ctx.signal, isEmpty: () => false });
    poll(() => view.reload(), 10000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Support queue', lede: 'Technical problems first. Be kind: people are often anxious.' }), notice, body);
  },
});

/* ───── FE-SUP-002 find a session by candidate, exam or session id ───── */
route('/support/lookup', {
  title: 'Find a session', roles: SUPPORT, code: 'FE-SUP-002',
  nav: { group: 'Support', label: 'Find a session', icon: 'search', order: 2 },
  render(ctx) {
    const q = parseHash().query;
    const f = form({
      fields: [
        { name: 'studentRef', label: 'Candidate reference', type: 'text', required: false, value: q.studentRef || '' },
        { name: 'examId', label: 'Exam code', type: 'text', required: false, value: q.examId || '' },
        { name: 'sessionId', label: 'Session id', type: 'text', required: false, value: q.sessionId || '' },
      ],
      columns: 2, submitLabel: 'Search',
      onSubmit: async (v) => { navigate('/support/lookup', { query: { studentRef: v.studentRef, examId: v.examId, sessionId: v.sessionId } }); },
    });
    const results = h('div', {});
    if (q.studentRef || q.examId || q.sessionId) {
      viewState(results, () => api.get(`/v1/support/lookup${qs({ studentRef: q.studentRef, examId: q.examId, sessionId: q.sessionId })}`, { signal: ctx.signal }), (d) => table({
        caption: 'Matching sessions',
        columns: [
          { key: 'studentRef', label: 'Candidate' }, { key: 'examId', label: 'Exam' }, { key: 'attemptNo', label: 'Attempt', numeric: true },
          { key: 'state', label: 'State', render: (r) => statusChip('session', r.state), value: (r) => r.state },
          { key: 'lastHeartbeatAt', label: 'Last heard', render: (r) => (r.lastHeartbeatAt ? fmt.relative(r.lastHeartbeatAt) : '—') },
          { key: 'open', label: '', sortable: false, render: (r) => h('a', { href: supportSession(r.id) }, 'Open') },
        ],
        rows: d.sessions || [],
        empty: { icon: 'search', title: 'No sessions match', message: 'Check the spelling, or try fewer fields.' },
      }), { signal: ctx.signal, isEmpty: () => false });
    }
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Find a session', lede: 'Fill in any one field.' }), card({ body: f.el }), results);
  },
});

/* ───── FE-SUP-003 one session, as support is allowed to see it ───── */
route('/support/session/:sid', {
  title: 'Help with a session', roles: SUPPORT, code: 'FE-SUP-003',
  sample: { path: '/support/session/$SESSION_ID' },
  render(ctx) {
    const sid = ctx.params.sid;
    const reasonKey = `support.reason.${sid}`;
    const reason = { value: sessionStorage.getItem(reasonKey) || '' };
    const gate = h('div', {});
    const content = h('div', {});
    const showContent = () => {
      mount(gate, h('p', { class: 'small muted' }, `Reason on record: ${reason.value}`));
      const t = tabs({
        label: 'Support sections', persist: `support.session.${sid}`,
        tabs: [
          { id: 'now', label: 'What is happening', render: () => nowTab(sid, reason, ctx) },
          { id: 'conn', label: 'Connection', render: () => diagTab(sid, 'connectivity', reason, ctx) },
          { id: 'dev', label: 'Devices', render: () => diagTab(sid, 'devices', reason, ctx) },
          { id: 'up', label: 'Uploads', render: () => diagTab(sid, 'uploads', reason, ctx) },
          { id: 'int', label: 'Portal link', render: () => diagTab(sid, 'integration', reason, ctx) },
          { id: 'recover', label: 'Recovery', render: () => recoveryTab(sid, ctx) },
          { id: 'notes', label: 'Hand up and notes', render: () => handUpTab(sid, ctx) },
        ],
      });
      mount(content, t.el || t);
    };
    if (reason.value) showContent();
    else {
      mount(gate, card({ title: 'Why are you looking at this?', subtitle: 'Every view is recorded with your reason.', body: form({
        fields: [{ name: 'reason', label: 'Reason', type: 'text', required: true, minLength: 5, maxLength: 200, hint: 'For example: candidate phoned about a frozen camera.' }],
        submitLabel: 'Continue', onSubmit: async (v) => { reason.value = v.reason; sessionStorage.setItem(reasonKey, v.reason); showContent(); },
      }).el }));
    }
    return h('div', { class: 'stack stack-5' }, breadcrumbs([{ label: 'Support', href: '#/support' }, { label: 'Session' }]), pageHead({ title: 'Help with a session', lede: 'You see what you need to help. Nothing about answers, alerts or identity.' }), gate, content);
  },
});

function nowTab(sid, reason, ctx) {
  const host = h('div', {});
  viewState(host, async () => {
    const [view, detail] = await Promise.all([
      api.get(`/v1/sessions/${sid}/support-view`, { signal: ctx.signal }),
      api.get(`/v1/support/sessions/${sid}${qs({ reason: reason.value })}`, { signal: ctx.signal, quiet: true }).catch(() => null),
    ]);
    return { view, detail };
  }, ({ view, detail }) => h('div', { class: 'stack stack-5' },
    h('div', { class: 'grid grid-3' },
      stat({ label: 'State', value: fmt.words(view.state) }),
      stat({ label: 'Last heard', value: view.lastHeartbeatAgoMs === null ? 'Never' : `${Math.round(view.lastHeartbeatAgoMs / 1000)} s ago`, tone: view.lastHeartbeatAgoMs > 30000 ? 'warn' : undefined }),
      stat({ label: 'Interruptions', value: (view.interruptions || []).length })),
    card({ title: 'Camera, microphone and screen', body: table({ caption: 'Streams', columns: [{ key: 'kind', label: 'Stream', render: (r) => fmt.words(r.kind) }, { key: 'health', label: 'Health', render: (r) => chip(r.health === 'healthy' ? 'ok' : r.health === 'never_started' ? 'neutral' : 'warn', fmt.words(r.health)) }, { key: 'lastFrameAgoMs', label: 'Last data', render: (r) => (r.lastFrameAgoMs === null ? '—' : `${Math.round(r.lastFrameAgoMs / 1000)} s ago`) }], rows: view.streams || [], empty: { title: 'No streams reported' } }) }),
    card({ title: 'Recent technical events', body: timeline((view.recentTechnicalEvents || []).map((e) => ({ at: e.at, title: fmt.words(e.type) })), { empty: 'Nothing technical has happened.' }) }),
    card({ title: 'Their device', body: kv([['Browser', view.device?.userAgent]]) }),
    detail ? card({ title: 'Session details', body: readable(detail) }) : null), { signal: ctx.signal });
  return host;
}

function diagTab(sid, what, reason, ctx) {
  const host = h('div', {});
  viewState(host, () => api.get(`/v1/support/sessions/${sid}/${what}${qs({ reason: reason.value })}`, { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
    d.advice || d.guidance || d.nextStep ? banner({ kind: 'info', title: 'What to tell the candidate', body: d.advice || d.guidance || d.nextStep }) : null,
    card({ title: 'What we found', body: readable(d) })), { signal: ctx.signal });
  return host;
}

const RECOVERY_KINDS = [['reconnect', 'Let them reconnect'], ['unlock', 'Unlock their exam'], ['device_replace', 'Switch to another device'], ['restart_media', 'Restart camera and microphone']];
function recoveryTab(sid, ctx) {
  const mine = h('div', {});
  const loadMine = () => viewState(mine, () => api.get(`/v1/support/recovery-requests${qs({ sessionId: sid })}`, { signal: ctx.signal, quiet: true }), (d) => card({
    title: 'Requests for this session', body: table({ caption: 'Recovery requests', columns: [{ key: 'kind', label: 'Kind', render: (r) => fmt.words(r.kind) }, { key: 'status', label: 'Status', render: (r) => chip(r.status === 'approved' ? 'ok' : r.status === 'denied' ? 'bad' : 'warn', fmt.words(r.status)) }, { key: 'reason', label: 'Reason' }], rows: d.requests || [], empty: { title: 'None yet' } }),
  }), { signal: ctx.signal, isEmpty: () => false, skeletonLines: 2 });
  loadMine();
  const f = form({
    fields: [
      { name: 'kind', label: 'What do they need?', type: 'select', required: true, options: RECOVERY_KINDS.map(([v, l]) => ({ value: v, label: l })) },
      { name: 'reason', label: 'Why', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 500, hint: 'A second person will approve this, so make it easy for them.' },
    ],
    submitLabel: 'Ask for approval',
    onSubmit: async (v) => { await api.post(`/v1/support/sessions/${sid}/recovery-requests`, v); toast('Asked. You will see the answer here.'); loadMine(); },
  });
  const credit = form({
    fields: [
      { name: 'interruptionId', label: 'Interruption id', type: 'text', required: true },
      { name: 'creditMinutes', label: 'Minutes to give back', type: 'number', required: true, min: 1, max: 60 },
      { name: 'reason', label: 'Why', type: 'text', required: true, minLength: 10, maxLength: 300 },
    ],
    submitLabel: 'Give the time back',
    onSubmit: async (v) => { await api.post(`/v1/sessions/${sid}/time-credit`, { interruptionId: v.interruptionId, creditMs: Number(v.creditMinutes) * 60000, reason: v.reason }); toast('Time credited.'); },
  });
  return h('div', { class: 'stack stack-5' }, mine,
    h('div', { class: 'grid grid-2' }, card({ title: 'Ask for a recovery', body: f.el }), card({ title: 'Credit lost time', subtitle: 'After a technical interruption, so nobody loses time they did not cause', body: credit.el })));
}

function handUpTab(sid, ctx) {
  const ticket = form({
    fields: [{ name: 'summary', label: 'What is wrong, in a sentence', type: 'text', required: true, minLength: 5, maxLength: 200 }],
    submitLabel: 'Open a ticket',
    onSubmit: async (v) => { const r = await api.post(`/v1/sessions/${sid}/support-ticket`, { summary: v.summary }); toast(`Ticket ${r.ref || r.id || ''} opened.`.replace('  ', ' ')); },
  });
  const eng = form({
    fields: [
      { name: 'ticketRef', label: 'Ticket reference', type: 'text', required: true },
      { name: 'severity', label: 'How serious', type: 'select', required: true, value: 'medium', options: [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }, { value: 'critical', label: 'Critical' }] },
      { name: 'summary', label: 'What engineering should know', type: 'textarea', rows: 4, required: true, minLength: 10, maxLength: 1000 },
    ],
    submitLabel: 'Hand to engineering',
    onSubmit: async (v) => { await api.post('/v1/support/escalations', { ticketRef: v.ticketRef, sessionId: sid, severity: v.severity, summary: v.summary }); toast('Handed to engineering.'); },
  });
  return h('div', { class: 'grid grid-2' }, card({ title: 'Open a ticket', body: ticket.el }), card({ title: 'Hand to engineering', body: eng.el }));
}

/* ───── FE-SUP-004 resolution notes ───── */
route('/support/notes', {
  title: 'Resolution notes', roles: SUPPORT, code: 'FE-SUP-004',
  nav: { group: 'Support', label: 'Notes', icon: 'file-text', order: 3 },
  render(ctx) {
    const q = parseHash().query;
    const listHost = h('div', {});
    const load = (ref) => viewState(listHost, () => api.get(`/v1/support/notes/${encodeURIComponent(ref)}`, { signal: ctx.signal }), (d) => card({
      title: `Notes for ${ref}`, body: timeline((d.notes || []).map((n) => ({ at: n.at || n.createdAt, title: n.body, meta: `${n.author || ''} ${n.resolutionCode ? `· ${fmt.words(n.resolutionCode)}` : ''}` })), { empty: 'No notes yet.' }),
    }), { signal: ctx.signal, isEmpty: () => false });
    if (q.ticket) load(q.ticket);
    const find = form({ fields: [{ name: 'ticket', label: 'Ticket reference', type: 'text', required: true, value: q.ticket || '' }], submitLabel: 'Show notes', onSubmit: async (v) => navigate('/support/notes', { query: { ticket: v.ticket } }) });
    const add = h('div', {});
    viewState(add, () => api.get(`/v1/support/notes/${encodeURIComponent(q.ticket || 'none')}`, { signal: ctx.signal, quiet: true }).catch(() => ({ codes: [] })), (d) => form({
      fields: [
        { name: 'ticketRef', label: 'Ticket reference', type: 'text', required: true, value: q.ticket || '' },
        { name: 'resolutionCode', label: 'How was it resolved', type: 'select', required: false, options: (d.codes || []).map((c) => ({ value: c.code || c, label: fmt.words(c.code || c) })) },
        { name: 'body', label: 'Note', type: 'textarea', rows: 4, required: true, minLength: 5, maxLength: 1000 },
      ],
      submitLabel: 'Add note', draftKey: 'support.note',
      onSubmit: async (v) => { await api.post('/v1/support/notes', { ticketRef: v.ticketRef, body: v.body, resolutionCode: v.resolutionCode || null }); toast('Note added.'); if (v.ticketRef) navigate('/support/notes', { query: { ticket: v.ticketRef } }); },
    }).el, { signal: ctx.signal, isEmpty: () => false, skeletonLines: 2 });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Resolution notes', lede: 'What you did, so the next person does not start from nothing.' }), card({ body: find.el }), listHost, card({ title: 'Add a note', body: add }));
  },
});

/* ───── FE-SUP-005 engineering escalations I raised ───── */
route('/support/escalations', {
  title: 'With engineering', roles: SUPPORT, code: 'FE-SUP-005',
  nav: { group: 'Support', label: 'With engineering', icon: 'arrow-up', order: 4 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/support/escalations', { signal: ctx.signal }), (d) => table({
      caption: 'Problems handed to engineering',
      columns: [{ key: 'ticketRef', label: 'Ticket' }, { key: 'severity', label: 'Severity', render: (r) => chip(['high', 'critical'].includes(r.severity) ? 'bad' : 'warn', fmt.words(r.severity)) }, { key: 'status', label: 'Status', render: (r) => fmt.words(r.status) }, { key: 'summary', label: 'Summary' }, { key: 'createdAt', label: 'Raised', render: (r) => fmt.relative(r.createdAt || r.at) }],
      rows: d.escalations || [],
    }), { signal: ctx.signal, isEmpty: (d) => !(d.escalations || []).length, emptyState: { icon: 'arrow-up', title: 'Nothing with engineering', message: 'Hand a session up from its page when you cannot fix it.' } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'With engineering', lede: 'Problems you handed on, and where they stand.' }), body);
  },
});

/* ───── FE-SUP-006 systems: jobs, portal link, notifications ───── */
route('/support/systems', {
  title: 'Systems', roles: SUPPORT, code: 'FE-SUP-006',
  nav: { group: 'Support', label: 'Systems', icon: 'server', order: 5 },
  render(ctx) {
    const overview = h('div', {});
    viewState(overview, () => api.get('/v1/support/integration/overview', { signal: ctx.signal, quiet: true }), (d) => card({ title: 'Portal link', body: readable(d) }), { signal: ctx.signal, skeletonLines: 2 });
    const jobs = h('div', {});
    viewState(jobs, () => api.get('/v1/support/jobs/failures', { signal: ctx.signal, quiet: true }), (d) => card({ title: 'Background jobs that failed', body: readable(d) }), { signal: ctx.signal, skeletonLines: 2 });
    const health = h('div', {});
    viewState(health, () => api.get('/v1/b8/admin/dependencies', { signal: ctx.signal, quiet: true }), (d) => card({
      title: 'Services we depend on', body: table({ caption: 'Dependencies', columns: [{ key: 'dependency', label: 'Service', render: (r) => fmt.words(r.dependency) }, { key: 'status', label: 'Status', render: (r) => chip(r.status === 'ok' ? 'ok' : r.status === 'not_configured' ? 'neutral' : 'warn', r.label?.text || fmt.words(r.status)) }, { key: 'ifDown', label: 'If it is down' }], rows: d.items || [] }),
    }), { signal: ctx.signal, skeletonLines: 3 });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Systems', lede: 'When many people have the same problem, look here first.' }), overview, jobs, health);
  },
});

/* ───── FE-SUP-007 my audit trail ───── */
route('/support/audit', {
  title: 'My audit trail', roles: SUPPORT, code: 'FE-SUP-007',
  nav: { group: 'Support', label: 'My audit trail', icon: 'history', order: 6 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/support/audit', { signal: ctx.signal }), (d) => table({
      caption: 'What you looked at', filter: { placeholder: 'Filter' }, exportName: 'support-audit', pageSize: 30,
      columns: [{ key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) }, { key: 'action', label: 'What', render: (r) => fmt.words(r.action) }, { key: 'targetType', label: 'Kind' }, { key: 'targetId', label: 'Which', render: (r) => String(r.targetId || '').slice(0, 12) }, { key: 'reason', label: 'Your reason', render: (r) => r.reason || r.details?.reason || '—' }],
      rows: d.items || d.entries || (Array.isArray(d) ? d : []),
    }), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'My audit trail', lede: 'Every session you opened and the reason you gave.' }), body);
  },
});
import './g1-support-tools.js';
import './g1-training-roles.js';
