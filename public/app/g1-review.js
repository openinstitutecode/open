// MEASUR Proctoring frontend, Batch G1: reviewer workspace. A queue of cases, and one case page that gathers the facts,
// the conflict-of-interest declaration, the fairness checks, decisions, appeal, access audit, export and closure.
// Reviewers decide; indicators only advise. Candidate identity is shown only as the server permits.
import { h, route, api, navigate, fmt, mount, poll, parseHash, qs } from './g1-core.js';
import {
  pageHead, card, chip, statusChip, button, banner, empty, viewState, kv, toast, toastError, confirmDialog, promptDialog, progress,
  stat, tabs, table, form, timeline, tag, readable, breadcrumbs, livePanel, distribution, jsonView,
} from './g1-ui.js';

const REVIEW = ['reviewer', 'exam_officer', 'admin'];
const caseUrl = (iid) => `/v1/b8/review/cases/${iid}`;
export const caseLink = (iid) => `#/review/case/${iid}`;

const CASE_KIND = { under_review: 'info', open: 'info', finding_recorded: 'warn', closed: 'ok', appealed: 'warn' };

/* ───── FE-REV-001 my queue: ordered by due date, overdue marked in words ───── */
route('/review', {
  title: 'My cases', roles: REVIEW, code: 'FE-REV-001',
  nav: { group: 'Review', label: 'My cases', icon: 'inbox', order: 1, groupOrder: 2 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/review/queue', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      d.excluded && Object.values(d.excluded).some(Boolean)
        ? banner({ kind: 'info', title: 'Some cases are not shown to you', body: 'We leave out cases where you declared a conflict, opened the case, or watched the session, so the review stays independent.' })
        : null,
      table({
        caption: 'Cases assigned to you', filter: { placeholder: 'Find a case' }, exportName: 'cases',
        initialSort: { key: 'dueAt', dir: 'asc' },
        columns: [
          { key: 'caseNo', label: 'Case' },
          { key: 'status', label: 'Status', render: (r) => chip(CASE_KIND[r.status] || 'neutral', fmt.words(r.status)), value: (r) => r.status },
          { key: 'classification', label: 'Kind', render: (r) => fmt.words(r.classification) },
          { key: 'examId', label: 'Exam' },
          { key: 'dueAt', label: 'Due', render: (r) => h('span', {}, fmt.date(r.dueAt), ' ', r.overdue ? chip('bad', 'Overdue') : h('span', { class: 'small muted' }, `(${fmt.relative(r.dueAt)})`)), value: (r) => Date.parse(r.dueAt) },
          { key: 'waitingOnCandidate', label: 'Waiting on', render: (r) => (r.waitingOnCandidate ? chip('info', 'Candidate') : h('span', { class: 'faint' }, '—')) },
          { key: 'open', label: '', sortable: false, render: (r) => h('a', { href: caseLink(r.id) }, 'Open') },
        ],
        rows: d.items || [],
        onRowClick: (r) => navigate(`/review/case/${r.id}`),
        rowKey: (r) => r.id,
      })), { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'inbox', title: 'No cases for you', message: 'When a case is assigned to you it shows here with its due date.' } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'My cases', lede: 'Cases waiting for your judgement, soonest due first.' }), body);
  },
});

/* ───── FE-REV-002 case workspace ───── */
route('/review/case/:iid', {
  title: 'Case', roles: REVIEW, code: 'FE-REV-002',
  sample: { path: '/review/case/$INCIDENT_ID' },
  render(ctx) {
    const iid = ctx.params.iid;
    const head = h('div', {});
    const t = tabs({
      label: 'Case sections', persist: `review.case.${iid}`,
      tabs: [
        { id: 'summary', label: 'Summary', render: () => summaryTab(iid, ctx) },
        { id: 'material', label: 'Evidence and events', render: () => materialTab(iid, ctx) },
        { id: 'conflict', label: 'Conflicts', render: () => conflictTab(iid, ctx) },
        { id: 'fair', label: 'Fairness checks', render: () => fairnessTab(iid, ctx) },
        { id: 'decide', label: 'Decisions', render: () => decisionsTab(iid, ctx) },
        { id: 'appeal', label: 'Appeal', render: () => appealTab(iid, ctx) },
        { id: 'audit', label: 'Who looked', render: () => auditTab(iid, ctx) },
        { id: 'close', label: 'Close and export', render: () => closeTab(iid, ctx) },
      ],
    });
    viewState(head, () => api.get(caseUrl(iid), { signal: ctx.signal }), (c) => {
      const s = c.summary || {};
      return h('div', { class: 'stack stack-2' },
        h('div', { class: 'cluster' }, h('h2', {}, s.caseNo || 'Case'), chip(CASE_KIND[s.status] || 'neutral', fmt.words(s.status)), chip('neutral', fmt.words(s.classification))),
        s.summaryText ? h('p', { class: 'max-read' }, s.summaryText) : null,
        h('p', { class: 'small muted' }, `Candidate ${s.candidate || ''} · opened ${fmt.dateTime(s.openedAt)}`));
    }, { signal: ctx.signal, skeletonLines: 2, isEmpty: () => false });
    return h('div', { class: 'stack stack-5' }, breadcrumbs([{ label: 'My cases', href: '#/review' }, { label: 'Case' }]), pageHead({ title: 'Case review', lede: 'Read everything before you decide. You can always come back.' }), head, t.el || t);
  },
});

function summaryTab(iid, ctx) {
  const wrap = h('div', { class: 'stack stack-5' });
  const body = h('div', {});
  viewState(body, async () => {
    const [c, comp] = await Promise.all([api.get(caseUrl(iid), { signal: ctx.signal }), api.get(`${caseUrl(iid)}/completeness`, { signal: ctx.signal })]);
    return { c, comp };
  }, ({ c, comp }) => h('div', { class: 'stack stack-5' },
    card({ title: 'How complete is the file?', subtitle: 'A finding should rest on a full record', body: h('div', { class: 'stack' },
      progress({ value: comp.score, max: 100, label: `${Math.round(comp.score)}% complete`, tone: comp.complete ? undefined : 'warn' }),
      (comp.blockers || []).length ? h('ul', { class: 'stack stack-2' }, comp.blockers.map((b) => h('li', {}, h('strong', {}, fmt.words(b.code)), ': ', b.detail))) : h('p', {}, 'Nothing is missing.')) }),
    card({ title: 'The case', body: readable(c.summary) })), { signal: ctx.signal });
  wrap.append(body);
  return wrap;
}

function materialTab(iid, ctx) {
  const host = h('div', {});
  viewState(host, () => api.get(caseUrl(iid), { signal: ctx.signal }), (c) => h('div', { class: 'stack stack-5' },
    ['events', 'alerts', 'evidence', 'explanation', 'history'].filter((k) => c[k] !== undefined).map((k) => card({ title: fmt.words(k), body: Array.isArray(c[k]) && !c[k].length ? h('p', { class: 'muted' }, 'Nothing here.') : readable(c[k]) }))), { signal: ctx.signal });
  return host;
}

function conflictTab(iid, ctx) {
  const wrap = h('div', { class: 'stack stack-5' });
  const detect = h('div', {});
  viewState(detect, () => api.get(`${caseUrl(iid)}/conflicts`, { signal: ctx.signal, quiet: true }), (d) => card({ title: 'What the system found', body: readable(d) }), { signal: ctx.signal, skeletonLines: 2 });
  const f = form({
    fields: [
      { name: 'hasConflict', label: 'Do you have a conflict of interest with this case?', type: 'select', required: true, options: [{ value: 'no', label: 'No conflict' }, { value: 'yes', label: 'Yes, I have a conflict' }] },
      { name: 'detail', label: 'Detail', type: 'textarea', rows: 3, required: false, maxLength: 500, hint: 'If you have one, say briefly what it is. You will be taken off the case.' },
    ],
    submitLabel: 'Record my declaration',
    onSubmit: async (v) => {
      await api.post(`${caseUrl(iid)}/conflicts`, { hasConflict: v.hasConflict === 'yes', detail: v.detail || null });
      toast(v.hasConflict === 'yes' ? 'Recorded. The case will move to someone else.' : 'Recorded.');
    },
  });
  wrap.append(detect, card({ title: 'Your declaration', subtitle: 'Required before you record a finding', body: f.el }));
  return wrap;
}

const STATE_KIND = { pass: 'ok', fail: 'bad', pending: 'warn' };
function fairnessTab(iid, ctx) {
  const host = h('div', {});
  const view = viewState(host, async () => {
    const [f, s] = await Promise.all([api.get(`${caseUrl(iid)}/fairness`, { signal: ctx.signal }), api.get(`${caseUrl(iid)}/fairness/sign-offs`, { signal: ctx.signal, quiet: true }).catch(() => null)]);
    return { f, s };
  }, ({ f, s }) => h('div', { class: 'stack stack-5' },
    card({ title: 'Was the process fair?', subtitle: 'Each check says what it found, in words', body: h('ul', { class: 'stack stack-3', style: { listStyle: 'none', padding: '0', margin: '0' } }, (f.items || []).map((i) => h('li', { class: 'cluster top' }, chip(STATE_KIND[i.state] || 'neutral', fmt.words(i.state)), h('div', {}, h('strong', {}, fmt.words(i.code)), h('div', { class: 'small muted' }, i.detail))))) }),
    card({ title: 'Sign off', body: h('div', { class: 'stack' },
      s ? readable(s) : null,
      button({ label: 'I have checked these', variant: 'primary', onClick: async () => {
        const ok = await confirmDialog({ title: 'Sign off on fairness?', consequence: 'Your name is recorded against this case as having checked each point above.', confirmLabel: 'Sign off' });
        if (!ok) return;
        try { await api.post(`${caseUrl(iid)}/fairness/sign-off`, {}); toast('Signed off.'); view.reload(); } catch (e) { toastError(e); }
      } })) })), { signal: ctx.signal });
  return host;
}

function decisionsTab(iid, ctx) {
  const wrap = h('div', { class: 'stack stack-5' });
  const hist = h('div', {});
  viewState(hist, () => api.get(`${caseUrl(iid)}/decisions`, { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
    card({ title: 'Current decision', body: d.current ? readable(d.current) : h('p', { class: 'muted' }, 'No decision yet.') }),
    d.versions.length ? card({ title: 'How it changed', body: timeline(d.versions.map((v) => ({ at: v.at, title: fmt.words(v.finding || v.decision || 'version'), meta: v.by || '' }))) }) : null,
    (d.unexplainedChanges || []).length ? banner({ kind: 'warn', title: 'Changes without a reason', body: 'Every change needs a reason. Please add one.' }) : null), { signal: ctx.signal });
  const sim = h('div', {});
  viewState(sim, () => api.get(`${caseUrl(iid)}/similar`, { signal: ctx.signal, quiet: true }), (d) => card({ title: 'Similar past cases', subtitle: 'So like cases are treated alike', body: d.similar.length ? readable(d.similar) : h('p', { class: 'muted' }, 'No similar cases found.') }), { signal: ctx.signal, skeletonLines: 2 });
  const link = card({ title: 'Record a finding', body: h('div', { class: 'stack' }, h('p', {}, 'The finding form checks the file is ready and the candidate has had a chance to explain.'), h('a', { class: 'btn btn-primary', href: `#/desk/incident/${iid}/finding` }, 'Go to the finding form')) });
  wrap.append(hist, sim, link);
  return wrap;
}

function appealTab(iid, ctx) {
  const host = h('div', {});
  viewState(host, () => api.get(`${caseUrl(iid)}/appeal`, { signal: ctx.signal, quiet: true }).catch((e) => (e.status === 409 ? { none: true } : Promise.reject(e))), (d) => (d.none
    ? empty({ icon: 'file', title: 'No appeal', message: 'The candidate has not appealed this case.' })
    : card({ title: 'The candidate’s appeal', body: readable(d) })), { signal: ctx.signal, isEmpty: () => false });
  return host;
}

function auditTab(iid, ctx) {
  const host = h('div', {});
  viewState(host, async () => {
    const [views, audit] = await Promise.all([api.get(`${caseUrl(iid)}/views`, { signal: ctx.signal }), api.get(`${caseUrl(iid)}/access-audit`, { signal: ctx.signal })]);
    return { views, audit };
  }, ({ views, audit }) => h('div', { class: 'stack stack-5' },
    card({ title: 'Who has looked at this case', body: table({ caption: 'Case views', columns: [{ key: 'viewer', label: 'Who' }, { key: 'section', label: 'Section', render: (r) => fmt.words(r.section) }, { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) }], rows: Array.isArray(views) ? views : views.items || [], pageSize: 15 }) }),
    card({ title: 'Evidence access', body: h('div', { class: 'stack' }, kv([['Evidence items', audit.evidenceItems], ['Flagged share', `${Math.round((audit.flaggedShare || 0) * 100)}%`]]), (audit.items || []).length ? readable(audit.items) : h('p', { class: 'muted' }, 'No evidence has been opened yet.')) })), { signal: ctx.signal });
  return host;
}

function closeTab(iid, ctx) {
  const wrap = h('div', { class: 'stack stack-5' });
  const ready = h('div', {});
  viewState(ready, () => api.get(`${caseUrl(iid)}/closure`, { signal: ctx.signal }), (d) => card({
    title: d.ready ? 'This case can be closed' : 'Not ready to close', tone: d.ready ? undefined : 'warn',
    body: d.ready ? h('p', {}, 'Everything required is in place.') : h('ul', { class: 'stack stack-2' }, d.blockers.map((b) => h('li', {}, h('strong', {}, fmt.words(b.code)), ': ', b.detail))),
  }), { signal: ctx.signal, skeletonLines: 2 });
  const closeForm = form({
    fields: [{ name: 'summary', label: 'Closing summary', type: 'textarea', rows: 5, required: true, minLength: 20, maxLength: 2000, hint: 'What was decided and why, in plain words.' }],
    submitLabel: 'Close the case', danger: true,
    onSubmit: async (v) => {
      const ok = await confirmDialog({ title: 'Close this case?', consequence: 'The outcome is released and the appeal period starts. Reopening later is recorded.', confirmLabel: 'Close case', danger: true });
      if (!ok) throw new Error('Cancelled');
      await api.post(`${caseUrl(iid)}/close`, { summary: v.summary });
      toast('Case closed.');
    },
  });
  const exportForm = form({
    fields: [
      { name: 'purpose', label: 'Why are you exporting this?', type: 'text', required: true, minLength: 5, maxLength: 200 },
      { name: 'format', label: 'Format', type: 'select', required: true, value: 'json', options: [{ value: 'json', label: 'JSON' }, { value: 'csv', label: 'CSV' }] },
      { name: 'identified', label: 'Include the candidate’s identity', type: 'checkbox', required: false, hint: 'Leave off unless you need it. It is logged either way.' },
    ],
    submitLabel: 'Create export',
    onSubmit: async (v) => { const r = await api.post('/v1/b8/review/exports', { incidentId: iid, purpose: v.purpose, format: v.format, identified: !!v.identified }); toast('Export created. See Exports.'); return r; },
  });
  wrap.append(ready, card({ title: 'Close', body: closeForm.el }), card({ title: 'Export a report', body: exportForm.el }));
  return wrap;
}

/* ───── FE-REV-010 exports I created ───── */
route('/review/exports', {
  title: 'My exports', roles: REVIEW, code: 'FE-REV-010',
  nav: { group: 'Review', label: 'My exports', icon: 'download', order: 3 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/review/exports', { signal: ctx.signal }), (d) => table({
      caption: 'Reports you exported',
      columns: [
        { key: 'id', label: 'Export', render: (r) => String(r.id).slice(0, 8) },
        { key: 'purpose', label: 'Purpose' },
        { key: 'format', label: 'Format', render: (r) => String(r.format || '').toUpperCase() },
        { key: 'createdAt', label: 'Created', render: (r) => fmt.dateTime(r.createdAt || r.at) },
        { key: 'get', label: '', sortable: false, render: (r) => button({ label: 'Open', size: 'sm', onClick: async () => { try { const x = await api.get(`/v1/b8/review/exports/${r.id}`); const { download } = await import('./g1-core.js'); download(`export-${String(r.id).slice(0, 8)}.json`, JSON.stringify(x, null, 2), 'application/json'); } catch (e) { toastError(e); } } }) },
      ],
      rows: d.items || [],
    }), { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'download', title: 'No exports yet', message: 'Create one from a case. Every export is logged.' } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'My exports', lede: 'Reports you made, with the reason you gave.' }), body);
  },
});

/* ───── FE-REV-011 compare two cases side by side, to keep decisions consistent ───── */
route('/review/compare', {
  title: 'Compare cases', roles: REVIEW, code: 'FE-REV-011',
  nav: { group: 'Review', label: 'Compare cases', icon: 'columns', order: 4 },
  render(ctx) {
    const q = parseHash().query;
    const picker = form({
      fields: [
        { name: 'a', label: 'First case (id)', type: 'text', required: true, value: q.a || '' },
        { name: 'b', label: 'Second case (id)', type: 'text', required: true, value: q.b || '' },
      ],
      submitLabel: 'Compare', columns: 2, onSubmit: async (v) => navigate('/review/compare', { query: { a: v.a, b: v.b } }),
    });
    const body = h('div', {});
    if (q.a && q.b) viewState(body, () => api.get(`/v1/b8/review/compare${qs({ a: q.a, b: q.b })}`, { signal: ctx.signal }), (d) => card({ title: 'Side by side', body: readable(d) }), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Compare cases', lede: 'Check that similar cases got similar outcomes.' }), card({ body: picker.el }), body);
  },
});

/* ───── FE-REV-012 compliance: how fair and on time we are ───── */
route('/review/compliance', {
  title: 'Compliance', roles: REVIEW, code: 'FE-REV-012',
  nav: { group: 'Review', label: 'Compliance', icon: 'shield', order: 5 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/review/compliance', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      h('p', { class: 'muted' }, `From ${fmt.date(d.period?.from)} to ${fmt.date(d.period?.to)}`),
      h('div', { class: 'grid grid-3' }, (d.metrics || []).map((m) => stat({ label: fmt.words(m.key), value: m.value === null ? '—' : String(m.value), hint: m.definition })))), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Compliance', lede: 'Timeliness and fairness measures for the last three months.' }), body);
  },
});

/* ───── FE-REV-013 my conflict declarations ───── */
route('/review/conflicts', {
  title: 'My declarations', roles: REVIEW, code: 'FE-REV-013',
  nav: { group: 'Review', label: 'My declarations', icon: 'file-text', order: 6 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/review/conflicts/mine', { signal: ctx.signal }), (d) => table({
      caption: 'Conflicts you declared',
      columns: [{ key: 'incidentId', label: 'Case', render: (r) => h('a', { href: caseLink(r.incidentId) }, String(r.incidentId).slice(0, 8)) }, { key: 'detail', label: 'Detail' }, { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) }],
      rows: Array.isArray(d) ? d : d.items || [],
    }), { signal: ctx.signal, isEmpty: (d) => !(Array.isArray(d) ? d : d.items || []).length, emptyState: { icon: 'file-text', title: 'No declarations', message: 'If you ever have a conflict with a case, declare it from the case page.' } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'My declarations', lede: 'Conflicts you declared, kept for the record.' }), body);
  },
});
import './g1-review-extra.js';
import './g1-training-roles.js';
