// MEASUR Proctoring frontend, Batch G1: exam officer console. Risk queue, cases, identity review, arrangements, time extensions,
// exam emergencies, recovery approvals and incident governance. The officer owns fairness: every consequence needs a reason.
import { h, route, api, navigate, fmt, mount, poll, parseHash, qs } from './g1-core.js';
import {
  pageHead, card, chip, statusChip, button, banner, empty, viewState, kv, toast, toastError, confirmDialog, promptDialog,
  stat, tabs, table, form, timeline, tag, readable, breadcrumbs, livePanel, progress, modal,
} from './g1-ui.js';
import { severityChip, sessionLink } from './g1-desk.js';
import { caseLink } from './g1-review.js';
import './g1-officer-case.js';

const OFFICER = ['exam_officer', 'admin'];
const examParam = () => parseHash().query.exam || 'EX1';

function examPicker(path, label = 'Exam code') {
  const f = form({
    fields: [{ name: 'exam', label, type: 'text', required: true, value: examParam(), hint: 'For example EX1.' }],
    submitLabel: 'Show', onSubmit: async (v) => navigate(path, { query: { exam: v.exam } }),
  });
  return card({ body: f.el });
}

/* ───── FE-OFC-001 officer home ───── */
route('/officer', {
  title: 'Exam officer', roles: OFFICER, code: 'FE-OFC-001',
  nav: { group: 'Exam officer', label: 'Overview', icon: 'home', order: 1, groupOrder: 2 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, async () => {
      const [gov, queue] = await Promise.all([
        api.get('/v1/b8/admin/incident-governance', { signal: ctx.signal, quiet: true }).catch(() => null),
        api.get(`/v1/exams/${encodeURIComponent(examParam())}/queue`, { signal: ctx.signal, quiet: true }).catch(() => []),
      ]);
      return { gov, queue: Array.isArray(queue) ? queue : queue.items || [] };
    }, ({ gov, queue }) => h('div', { class: 'stack stack-5' },
      h('div', { class: 'grid grid-3' },
        stat({ label: 'Sessions worth a look', value: queue.length, tone: queue.length ? 'warn' : undefined, onClick: () => navigate('/officer/queue') }),
        stat({ label: 'Governance gaps', value: (gov?.gaps || []).length, tone: (gov?.gaps || []).length ? 'warn' : undefined, onClick: () => navigate('/officer/governance') }),
        stat({ label: 'Strong signals', value: queue.reduce((n, q) => n + (q.strongSignals || 0), 0) })),
      card({ title: 'Where to go', body: h('div', { class: 'grid grid-auto' },
        [['Risk queue', '/officer/queue', 'Sessions ordered by how much a person should look'], ['Identity checks', '/officer/identity', 'Photos and documents waiting for a person'], ['Arrangements', '/officer/accommodations', 'Extra time and other arrangements'], ['Time extension', '/officer/extension', 'Give a candidate more time'], ['Exam emergency', '/officer/emergency', 'Pause everyone in an exam'], ['Recovery approvals', '/officer/recovery', 'Unlock, reconnect or replace a device']]
          .map(([t, p, d]) => card({ title: t, body: h('p', { class: 'small muted' }, d), onClick: () => navigate(p) }))) })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Exam officer', lede: 'Fair process first. Everything here is recorded.' }), body);
  },
});

/* ───── FE-OFC-002 risk queue for one exam ───── */
route('/officer/queue', {
  title: 'Risk queue', roles: OFFICER, code: 'FE-OFC-002',
  nav: { group: 'Exam officer', label: 'Risk queue', icon: 'list', order: 2 },
  render(ctx) {
    const exam = examParam();
    const body = h('div', {});
    const view = viewState(body, () => api.get(`/v1/exams/${encodeURIComponent(exam)}/queue`, { signal: ctx.signal, quiet: true }), (rows) => table({
      caption: `Sessions in ${exam} ordered by need`, filter: { placeholder: 'Find a candidate' }, exportName: `queue-${exam}`, initialSort: { key: 'riskScore', dir: 'desc' },
      columns: [
        { key: 'studentRef', label: 'Candidate' },
        { key: 'state', label: 'State', render: (r) => statusChip('session', r.state), value: (r) => r.state },
        { key: 'riskScore', label: 'Score', numeric: true },
        { key: 'topSeverity', label: 'Top alert', render: (r) => (r.topSeverity ? severityChip(r.topSeverity) : '—'), value: (r) => r.topSeverity },
        { key: 'strongSignals', label: 'Strong signals', numeric: true },
        { key: 'weakIndicators', label: 'Weak indicators', numeric: true },
        { key: 'oldestOpenAgeMs', label: 'Oldest open', numeric: true, render: (r) => (r.oldestOpenAgeMs ? fmt.duration(r.oldestOpenAgeMs) : '—') },
        { key: 'open', label: '', sortable: false, render: (r) => h('a', { href: sessionLink(r.sessionId) }, 'Open') },
      ],
      rows: Array.isArray(rows) ? rows : rows.items || [],
      empty: { icon: 'check', title: 'Nothing needs a person', message: 'No session has alerts waiting in this exam.' },
    }), { signal: ctx.signal });
    poll(() => view.reload(), 15000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Risk queue', lede: 'Scores point to where to look. They never decide anything.' }), examPicker('/officer/queue'), body);
  },
});

/* ───── FE-OFC-003 case page: manage one incident through its life ───── */
route('/officer/incident/:iid', {
  title: 'Case management', roles: OFFICER, code: 'FE-OFC-003',
  sample: { path: '/officer/incident/$INCIDENT_ID' },
  render(ctx) {
    const iid = ctx.params.iid;
    const t = tabs({
      label: 'Case management', persist: `officer.incident.${iid}`,
      tabs: [
        { id: 'history', label: 'History', render: () => historyTab(iid, ctx) },
        { id: 'assign', label: 'Assign', render: () => assignTab(iid) },
        { id: 'explain', label: 'Ask for explanation', render: () => explainTab(iid, ctx) },
        { id: 'decision', label: 'Decision', render: () => decisionTab(iid) },
        { id: 'appeal', label: 'Appeal', render: () => appealTab(iid) },
        { id: 'escalate', label: 'Refer on', render: () => escalateTab(iid) },
      ],
    });
    return h('div', { class: 'stack stack-5' }, breadcrumbs([{ label: 'Exam officer', href: '#/officer' }, { label: 'Case' }]),
      pageHead({ title: 'Case management', lede: 'Open the reviewer’s view for the facts; use this page for the next step.', actions: [h('a', { href: caseLink(iid) }, 'Reviewer’s view'), h('a', { href: `#/desk/incident/${iid}/finding` }, 'Record a finding'), h('a', { href: `#/officer/incident/${iid}/fairness` }, 'Fairness checklist'), h('a', { href: `#/officer/incident/${iid}/decisions` }, 'Decision history'), h('a', { href: `#/officer/incident/${iid}/appeal` }, 'Appeal handling'), h('a', { href: `#/officer/incident/${iid}/actions` }, 'More actions')] }),
      t.el || t);
  },
});

function historyTab(iid, ctx) {
  const host = h('div', {});
  viewState(host, () => api.get(`/v1/incidents/${iid}/history`, { signal: ctx.signal }), (d) => card({
    title: 'Everything that happened to this case', body: timeline((d.history || []).map((e) => ({ at: e.at || e.createdAt, title: fmt.words(e.kind || e.action), meta: `${e.actor || ''} ${e.outcome ? `· ${fmt.words(e.outcome)}` : ''}`, body: e.rationale }))),
  }), { signal: ctx.signal, isEmpty: () => false });
  return host;
}

function assignTab(iid) {
  const candidatesHost = h('div', {});
  const f = form({
    fields: [{ name: 'reviewers', label: 'Reviewers to consider (user references, comma separated)', type: 'text', required: true, hint: 'We show who can take it without a conflict.' }],
    submitLabel: 'Find who can take it',
    onSubmit: async (v) => {
      const list = v.reviewers.split(',').map((s) => s.trim()).filter(Boolean);
      const r = await api.post(`/v1/b8/desk/incidents/${iid}/candidates`, { reviewers: list });
      mount(candidatesHost, card({ title: 'Possible reviewers', body: readable(r) }));
    },
  });
  const assign = form({
    fields: [{ name: 'assignee', label: 'Assign to (user reference)', type: 'text', required: true }],
    submitLabel: 'Assign case',
    onSubmit: async (v) => { await api.post(`/v1/incidents/${iid}/assign`, { assignee: v.assignee }); toast('Assigned.'); },
  });
  return h('div', { class: 'grid grid-2' }, card({ title: 'Check who is free of conflict', body: h('div', { class: 'stack' }, f.el, candidatesHost) }), card({ title: 'Assign', body: assign.el }));
}

function explainTab(iid, ctx) {
  const view = h('div', {});
  viewState(view, () => api.get(`/v1/b8/desk/incidents/${iid}/explanations`, { signal: ctx.signal, quiet: true }), (d) => card({
    title: 'What the candidate has said', subtitle: d.guidance, body: d.items?.length ? readable(d.items) : h('p', { class: 'muted' }, d.windowOffered ? 'Nothing received yet.' : 'No window has been offered yet.'),
  }), { signal: ctx.signal, skeletonLines: 2, isEmpty: () => false });
  const f = form({
    fields: [
      { name: 'hours', label: 'Hours the candidate has to reply', type: 'number', required: true, value: 72, min: 24, max: 336, hint: 'At least 24 hours. The default is 72.' },
      { name: 'question', label: 'What do you want to ask?', type: 'textarea', rows: 4, required: false, maxLength: 500 },
    ],
    submitLabel: 'Ask the candidate to explain',
    onSubmit: async (v) => { await api.post(`/v1/incidents/${iid}/request-explanation`, { hours: Number(v.hours), question: v.question || null }); toast('The candidate has been asked.'); },
  });
  return h('div', { class: 'stack stack-5' }, view, card({ title: 'Offer a chance to explain', subtitle: 'The candidate is told by email and on their home page.', body: f.el }));
}

const CONSEQUENCES = [['none', 'No consequence'], ['warning', 'Warning'], ['refer_for_review', 'Refer for review'], ['refer_to_disciplinary', 'Refer to the disciplinary authority'], ['invalidate_attempt_recommendation', 'Recommend that the attempt is invalid']];
function decisionTab(iid) {
  const f = form({
    fields: [
      { name: 'consequence', label: 'Consequence', type: 'select', required: true, value: 'none', options: CONSEQUENCES.map(([v, l]) => ({ value: v, label: l })), hint: 'Only a substantiated finding can carry a consequence.' },
      { name: 'rationale', label: 'Reasons', type: 'textarea', rows: 5, required: true, minLength: 20, maxLength: 2000 },
    ],
    submitLabel: 'Record decision', draftKey: `officer.decision.${iid}`,
    onSubmit: async (v) => {
      const ok = await confirmDialog({ title: 'Record this decision?', consequence: 'The candidate can appeal it. A different person must decide any appeal.', confirmLabel: 'Record' });
      if (!ok) throw new Error('Cancelled');
      await api.post(`/v1/incidents/${iid}/decision`, v);
      toast('Decision recorded.');
    },
  });
  return card({ title: 'Decide what follows from the finding', subtitle: 'The person who made the finding should not be the person who decides what follows.', body: f.el });
}

function appealTab(iid) {
  const f = form({
    fields: [
      { name: 'outcome', label: 'Outcome', type: 'select', required: true, options: [{ value: 'upheld', label: 'Upheld: the decision stands' }, { value: 'dismissed', label: 'Dismissed: the decision is withdrawn' }, { value: 'referred_back', label: 'Referred back for a fresh review' }] },
      { name: 'rationale', label: 'Reasons', type: 'textarea', rows: 5, required: true, minLength: 20, maxLength: 2000 },
    ],
    submitLabel: 'Record the appeal outcome',
    onSubmit: async (v) => {
      const ok = await confirmDialog({ title: 'Decide this appeal?', consequence: 'You must not have taken part in the original finding or decision. The candidate is told the outcome.', confirmLabel: 'Record outcome' });
      if (!ok) throw new Error('Cancelled');
      await api.post(`/v1/incidents/${iid}/appeal-decision`, v);
      toast('Appeal decided.');
    },
  });
  return card({ title: 'Decide an appeal', body: f.el });
}

function escalateTab(iid) {
  const f = form({
    fields: [
      { name: 'authority', label: 'Refer to', type: 'text', required: true, hint: 'The assessment or disciplinary authority, for example registrar office.' },
      { name: 'reason', label: 'Why', type: 'textarea', rows: 4, required: true, minLength: 10, maxLength: 1000 },
    ],
    submitLabel: 'Refer this case',
    onSubmit: async (v) => { await api.post(`/v1/incidents/${iid}/escalate`, v); toast('Referred. This does not decide anything.'); },
  });
  return card({ title: 'Refer to another authority', subtitle: 'Sends the case on. It does not decide it.', body: f.el });
}

/* ───── FE-OFC-004 open an incident directly ───── */
route('/officer/incident-new', {
  title: 'Open an incident', roles: OFFICER, code: 'FE-OFC-004',
  nav: { group: 'Exam officer', label: 'Open an incident', icon: 'plus', order: 3 },
  render() {
    const f = form({
      fields: [
        { name: 'sessionId', label: 'Session id', type: 'text', required: true },
        { name: 'summary', label: 'What was observed', type: 'textarea', rows: 5, required: true, minLength: 10, maxLength: 1500 },
      ],
      submitLabel: 'Open the incident',
      onSubmit: async (v) => { const r = await api.post('/v1/incidents', { sessionId: v.sessionId, summary: v.summary }); toast('Incident opened.'); if (r.id || r.incidentId) navigate(`/officer/incident/${r.id || r.incidentId}`); },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Open an incident', lede: 'State what was seen. A reviewer decides what it means.' }), card({ body: f.el }));
  },
});

/* ───── FE-OFC-005 identity review ───── */
route('/officer/identity', {
  title: 'Identity checks', roles: OFFICER, code: 'FE-OFC-005',
  nav: { group: 'Exam officer', label: 'Identity checks', icon: 'user-check', order: 4 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/admin/identity-queue', { signal: ctx.signal, quiet: true }), (d) => h('div', { class: 'stack stack-5' },
      h('div', { class: 'grid grid-4' }, Object.entries(d.counts || {}).map(([k, v]) => stat({ label: fmt.words(k), value: v, tone: v && k !== 'pending' ? 'warn' : undefined }))),
      table({
        caption: 'Identity checks waiting for a person',
        columns: [
          { key: 'studentRef', label: 'Candidate' }, { key: 'method', label: 'Method', render: (r) => fmt.words(r.method) },
          { key: 'status', label: 'Status', render: (r) => chip(r.status === 'failed' ? 'bad' : 'warn', fmt.words(r.status)) },
          { key: 'act', label: 'Decision', sortable: false, render: (r) => h('div', { class: 'cluster cluster-2' },
            button({ label: 'Passed', size: 'sm', variant: 'primary', onClick: () => decideIdentity(r, 'manual_passed', view) }),
            button({ label: 'Not a match', size: 'sm', onClick: () => decideIdentity(r, 'failed', view) }),
            r.sessionId ? h('a', { href: sessionLink(r.sessionId) }, 'Session') : null) },
        ],
        rows: d.items || [],
        empty: { icon: 'check', title: 'No checks waiting', message: 'When a person needs to look at a photo or document, it shows up here.' },
      })), { signal: ctx.signal, isEmpty: () => false });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Identity checks', lede: 'A failed check never ends an exam by itself. Offer another way first.' }), body);
  },
});

async function decideIdentity(row, status, view) {
  const notes = await promptDialog({ title: status === 'failed' ? 'Why is this not a match?' : 'Note for the record', label: 'Notes', multiline: true, minLength: status === 'failed' ? 10 : 0, required: status === 'failed', confirmLabel: 'Save' });
  if (notes === null || notes === undefined) return;
  try { await api.post(`/v1/sessions/${row.sessionId}/identity/${row.checkId || row.id}/decide`, { status, notes }); toast('Saved.'); view.reload(); } catch (e) { toastError(e); }
}

/* ───── FE-OFC-006 arrangements: see them, create one ───── */
const ACCOMMODATION_KINDS = [
  ['extra_time', 'Extra time'], ['pause_allowance', 'More pauses'], ['audio_exempt', 'No microphone needed'], ['camera_alternative_id', 'Another way to show identity'],
  ['assistive_tech', 'Assistive software'], ['vm_exception', 'Virtual machine allowed'], ['low_bandwidth_forced', 'Low bandwidth mode'], ['alternative_route', 'Different route'], ['language', 'Language'],
];
route('/officer/accommodations', {
  title: 'Arrangements', roles: OFFICER, code: 'FE-OFC-006',
  nav: { group: 'Exam officer', label: 'Arrangements', icon: 'accessibility', order: 5 },
  render(ctx) {
    const list = h('div', {});
    const view = viewState(list, () => api.get('/v1/b8/admin/accommodations', { signal: ctx.signal, quiet: true }), (d) => h('div', { class: 'stack stack-5' },
      (d.needAction?.pendingOver3Days || []).length ? banner({ kind: 'warn', title: 'Waiting more than 3 days', body: `${d.needAction.pendingOver3Days.length} requests need a decision.` }) : null,
      table({ caption: 'Arrangements', columns: [{ key: 'studentRef', label: 'Candidate' }, { key: 'kind', label: 'Arrangement', render: (r) => fmt.words(r.kind) }, { key: 'status', label: 'Status', render: (r) => chip(r.status === 'approved' ? 'ok' : 'warn', fmt.words(r.status)) }, { key: 'validTo', label: 'Until', render: (r) => (r.validTo ? fmt.date(r.validTo) : 'No end date') }], rows: d.items || [], empty: { icon: 'accessibility', title: 'No arrangements yet' } })),
    { signal: ctx.signal, isEmpty: () => false });
    const f = form({
      fields: [
        { name: 'studentRef', label: 'Candidate reference', type: 'text', required: true },
        { name: 'examId', label: 'Exam (leave empty for all)', type: 'text', required: false },
        { name: 'kind', label: 'Arrangement', type: 'select', required: true, options: ACCOMMODATION_KINDS.map(([v, l]) => ({ value: v, label: l })) },
        { name: 'extraMinutes', label: 'Extra minutes (for extra time)', type: 'number', required: false, min: 1, max: 480 },
        { name: 'reason', label: 'What is needed, in a few words', type: 'text', required: false, minLength: 5, maxLength: 200, hint: 'Do not record medical details.' },
      ],
      columns: 2, submitLabel: 'Request this arrangement',
      onSubmit: async (v) => {
        const params = {};
        if (v.extraMinutes) params.extraMinutes = Number(v.extraMinutes);
        if (v.kind === 'pause_allowance') params.extraPauses = Number(v.extraMinutes || 1);
        if (v.reason) params.reason = v.reason;
        if (v.kind === 'language') params.locale = v.reason === 'sw' ? 'sw' : 'en';
        if (v.kind === 'assistive_tech') params.software = [v.reason || 'screen reader'];
        await api.post('/v1/accommodations', { studentRef: v.studentRef, examId: v.examId || null, kind: v.kind, params });
        toast('Requested. An administrator approves it.'); view.reload();
      },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Arrangements', lede: 'Support for candidates who need it, handled privately.' }), list, card({ title: 'Request an arrangement', body: f.el }));
  },
});

/* ───── FE-OFC-007 give a candidate more time ───── */
route('/officer/extension', {
  title: 'Time extension', roles: OFFICER, code: 'FE-OFC-007',
  nav: { group: 'Exam officer', label: 'Time extension', icon: 'clock', order: 6 },
  render() {
    const f = form({
      fields: [
        { name: 'sessionId', label: 'Session id', type: 'text', required: true },
        { name: 'minutes', label: 'Extra minutes', type: 'number', required: true, min: 1, max: 240 },
        { name: 'reason', label: 'Reason', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 500 },
        { name: 'authorityRef', label: 'Who authorised it', type: 'text', required: true, hint: 'A name or reference for the record.' },
      ],
      submitLabel: 'Give the extra time',
      onSubmit: async (v) => {
        const ok = await confirmDialog({ title: `Add ${v.minutes} minutes?`, consequence: 'The candidate’s clock updates at once and they are told.', confirmLabel: 'Add time' });
        if (!ok) throw new Error('Cancelled');
        await api.post(`/v1/sessions/${v.sessionId}/extension`, { minutes: Number(v.minutes), reason: v.reason, authorityRef: v.authorityRef });
        toast('Time added.');
      },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Time extension', lede: 'Add time to one candidate’s exam, with a reason on record.' }), card({ body: f.el }));
  },
});

/* ───── FE-OFC-008 exam emergency: stop an exam for everyone, and end the stop ───── */
route('/officer/emergency', {
  title: 'Exam emergency', roles: OFFICER, code: 'FE-OFC-008',
  nav: { group: 'Exam officer', label: 'Exam emergency', icon: 'alert', order: 7 },
  render() {
    const declare = form({
      fields: [
        { name: 'examId', label: 'Exam code', type: 'text', required: true, value: examParam() },
        { name: 'reason', label: 'What has happened', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 500 },
      ],
      submitLabel: 'Pause this exam for everyone', danger: true,
      onSubmit: async (v) => {
        const ok = await confirmDialog({ title: 'Pause the whole exam?', consequence: 'Every candidate’s clock stops and they see a calm message. Use this only when it affects everyone.', confirmLabel: 'Pause everyone', danger: true, typed: v.examId });
        if (!ok) throw new Error('Cancelled');
        await api.post(`/v1/exams/${encodeURIComponent(v.examId)}/emergency`, { reason: v.reason });
        toast('The exam is paused for everyone.');
      },
    });
    const resolve = form({
      fields: [
        { name: 'examId', label: 'Exam code', type: 'text', required: true, value: examParam() },
        { name: 'note', label: 'How it was resolved', type: 'textarea', rows: 3, required: true, minLength: 10 },
      ],
      submitLabel: 'Let the exam continue',
      onSubmit: async (v) => { await api.post(`/v1/exams/${encodeURIComponent(v.examId)}/emergency/resolve`, { note: v.note }); toast('The exam continues. Time lost is credited back.'); },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Exam emergency', lede: 'For a problem that affects everyone in an exam, such as a power cut or a platform fault.' }),
      h('div', { class: 'grid grid-2' }, card({ title: 'Declare', tone: 'bad', body: declare.el }), card({ title: 'Resolve', body: resolve.el })));
  },
});

/* ───── FE-OFC-009 recovery approvals: a second person approves unlocks and device changes ───── */
route('/officer/recovery', {
  title: 'Recovery approvals', roles: ['exam_officer', 'supervisor', 'admin'], code: 'FE-OFC-009',
  nav: { group: 'Exam officer', label: 'Recovery approvals', icon: 'key', order: 8 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/recovery-requests/pending', { signal: ctx.signal, quiet: true }), (d) => h('div', { class: 'stack stack-3' }, (d.requests || []).map((r) => card({
      title: fmt.words(r.kind), subtitle: `Asked ${fmt.relative(r.requestedAt || r.createdAt || r.at)} by ${r.requestedBy || r.requester || 'support'}`,
      body: h('div', { class: 'stack stack-3' }, h('p', {}, r.reason || ''),
        h('div', { class: 'cluster' },
          button({ label: 'Approve', variant: 'primary', size: 'sm', onClick: async () => { try { await api.post(`/v1/recovery-requests/${r.id}/decision`, { approve: true }); toast('Approved. It works for 15 minutes.'); view.reload(); } catch (e) { toastError(e); } } }),
          button({ label: 'Decline', size: 'sm', onClick: async () => {
            const note = await promptDialog({ title: 'Why decline?', label: 'Reason', multiline: true, minLength: 5, confirmLabel: 'Decline' });
            if (!note) return;
            try { await api.post(`/v1/recovery-requests/${r.id}/decision`, { approve: false, note }); toast('Declined.'); view.reload(); } catch (e) { toastError(e); }
          } }),
          r.sessionId ? h('a', { href: sessionLink(r.sessionId) }, 'Session') : null)),
    }))), { signal: ctx.signal, isEmpty: (d) => !(d.requests || []).length, emptyState: { icon: 'key', title: 'No requests waiting', message: 'Support asks for approval before unlocking or replacing a device.' } });
    poll(() => view.reload(), 10000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Recovery approvals', lede: 'A second person approves, so one person can never unlock alone.' }), body);
  },
});

/* ───── FE-OFC-010 incident governance: are our own rules switched on ───── */
route('/officer/governance', {
  title: 'Governance', roles: OFFICER, code: 'FE-OFC-010',
  nav: { group: 'Exam officer', label: 'Governance', icon: 'shield', order: 9 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/incident-governance', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      (d.gaps || []).length ? banner({ kind: 'warn', title: `${d.gaps.length} rule${d.gaps.length === 1 ? ' is' : 's are'} off`, body: 'Each is explained below with what it protects.' }) : banner({ kind: 'ok', title: 'All fairness rules are on', body: 'Nothing to change.' }),
      h('div', { class: 'grid grid-2' }, (d.rules || []).map((r) => card({ title: fmt.words(r.key), actions: [chip(r.value ? 'ok' : 'warn', r.value ? 'On' : 'Off')], body: h('div', { class: 'stack stack-2' }, h('p', {}, r.protects), r.gap ? h('p', { class: 'small muted' }, r.gap) : null) })))), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Governance', lede: 'The rules that keep decisions fair, and whether they are switched on.' }), body);
  },
});

/* ───── FE-OFC-011 identity appeals ───── */
route('/officer/identity-appeals', {
  title: 'Identity appeals', roles: OFFICER, code: 'FE-OFC-011',
  nav: { group: 'Exam officer', label: 'Identity appeals', icon: 'user-check', order: 11 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/admin/identity-appeals', { signal: ctx.signal, quiet: true }), (d) => table({
      caption: 'Candidates who asked for another look',
      columns: [{ key: 'studentRef', label: 'Candidate' }, { key: 'reason', label: 'What they said' }, { key: 'status', label: 'Status', render: (r) => fmt.words(r.status) },
        { key: 'act', label: '', sortable: false, render: (r) => h('div', { class: 'cluster cluster-2' }, ['accepted', 'rejected'].map((o) => button({ label: o === 'accepted' ? 'Accept' : 'Reject', size: 'sm', variant: o === 'accepted' ? 'primary' : 'secondary', onClick: async () => { const note = await promptDialog({ title: `${o === 'accepted' ? 'Accept' : 'Reject'} this appeal?`, label: 'Reason', multiline: true, minLength: 10, confirmLabel: 'Save' }); if (!note) return; try { await api.post(`/v1/b8/admin/identity-appeals/${r.checkId || r.id}/decide`, { outcome: o, note }); toast('Saved.'); view.reload(); } catch (e) { toastError(e); } } }))) }],
      rows: d.items || [], empty: { icon: 'user-check', title: 'No appeals' },
    }), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Identity appeals', lede: 'When a candidate disagrees with an identity check, a person looks again.' }), body);
  },
});
import './g1-officer-tools.js';
import './g1-training-roles.js';
