// MEASUR Proctoring frontend, Batch G1: registrar view. The registrar learns that a session ended, how, and whether the
// portal received the outcome. Nothing about monitoring, alerts or cases is shown here, and none is requested.
import { h, route, api, navigate, fmt, mount, poll, parseHash, qs, download, toCsv } from './g1-core.js';
import {
  pageHead, card, chip, button, banner, empty, viewState, kv, toast, toastError, stat, table, form, readable, breadcrumbs, distribution, pager,
} from './g1-ui.js';

const REGISTRAR = ['registrar', 'admin'];
const OUTCOME_KIND = { completed: 'ok', terminated: 'bad', abandoned: 'warn' };
const OUTCOME_TEXT = { completed: 'Completed', terminated: 'Ended early', abandoned: 'Not finished' };
const DELIVERY_KIND = { delivered: 'ok', pending: 'warn', failed: 'bad', not_queued: 'neutral', not_finished: 'neutral' };
const DELIVERY_TEXT = { delivered: 'Received by portal', pending: 'On its way', failed: 'Could not be delivered', not_queued: 'Not sent yet', not_finished: 'Exam not finished' };

export const outcomeChip = (o) => chip(OUTCOME_KIND[o] || 'neutral', OUTCOME_TEXT[o] || fmt.words(o));
export const deliveryChip = (d) => chip(DELIVERY_KIND[d] || 'neutral', DELIVERY_TEXT[d] || fmt.words(d));

/* ───── FE-REG-001 outcomes: finished sessions, filterable by exam and candidate ───── */
route('/registrar', {
  title: 'Outcomes', roles: REGISTRAR, code: 'FE-REG-001',
  nav: { group: 'Registrar', label: 'Outcomes', icon: 'file-text', order: 1, groupOrder: 1 },
  render(ctx) {
    const q = parseHash().query;
    const offset = Number(q.offset || 0);
    const filters = form({
      fields: [
        { name: 'examId', label: 'Exam code', type: 'text', required: false, value: q.examId || '' },
        { name: 'studentRef', label: 'Candidate reference', type: 'text', required: false, value: q.studentRef || '' },
      ],
      columns: 2, submitLabel: 'Apply',
      onSubmit: async (v) => navigate('/registrar', { query: { examId: v.examId, studentRef: v.studentRef } }),
    });
    const body = h('div', {});
    viewState(body, () => api.get(`/v1/b8/registrar/outcomes${qs({ examId: q.examId, studentRef: q.studentRef, offset, limit: 25 })}`, { signal: ctx.signal }), (d) => {
      const counts = {};
      for (const r of d.items) counts[r.outcome] = (counts[r.outcome] || 0) + 1;
      return h('div', { class: 'stack stack-5' },
        h('div', { class: 'grid grid-4' },
          stat({ label: 'On this page', value: d.items.length }),
          stat({ label: 'Completed', value: counts.completed || 0 }),
          stat({ label: 'Ended early', value: counts.terminated || 0 }),
          stat({ label: 'Not finished', value: counts.abandoned || 0 })),
        table({
          caption: 'Finished sessions', filter: { placeholder: 'Find in this page' },
          columns: [
            { key: 'studentRef', label: 'Candidate' }, { key: 'examId', label: 'Exam' }, { key: 'attempt', label: 'Attempt', numeric: true },
            { key: 'outcome', label: 'Outcome', render: (r) => outcomeChip(r.outcome), value: (r) => r.outcome },
            { key: 'endedAt', label: 'Ended', render: (r) => fmt.dateTime(r.endedAt), value: (r) => Date.parse(r.endedAt) },
            { key: 'delivery', label: 'Portal', render: (r) => deliveryChip(r.delivery), value: (r) => r.delivery },
            { key: 'open', label: '', sortable: false, render: (r) => h('a', { href: `#/registrar/outcome/${r.sessionId}` }, 'Details') },
          ],
          rows: d.items,
          toolbar: button({ label: 'Download this page', size: 'sm', icon: 'download', onClick: () => download('outcomes.csv', toCsv(d.items, [{ label: 'Candidate', value: (r) => r.studentRef }, { label: 'Exam', value: (r) => r.examId }, { label: 'Attempt', value: (r) => r.attempt }, { label: 'Outcome', value: (r) => r.outcome }, { label: 'Ended', value: (r) => r.endedAt }, { label: 'Portal', value: (r) => r.delivery }]), 'text/csv;charset=utf-8') }),
        }),
        pager({ offset, limit: 25, total: d.page.total, hasMore: d.page.hasMore, onPage: (o) => navigate('/registrar', { query: { ...q, offset: o } }) }));
    }, { signal: ctx.signal, isEmpty: (d) => !d.items.length, emptyState: { icon: 'file-text', title: 'No finished sessions yet', message: 'Outcomes appear here once candidates submit or their session ends.' } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Outcomes', lede: 'Which exams finished, how, and whether the portal has the result.' }), card({ body: filters.el }), body);
  },
});

/* ───── FE-REG-002 one outcome ───── */
route('/registrar/outcome/:sid', {
  title: 'Outcome', roles: REGISTRAR, code: 'FE-REG-002',
  sample: { path: '/registrar/outcome/$SESSION_ID' },
  render(ctx) {
    const sid = ctx.params.sid;
    const body = h('div', {});
    viewState(body, () => api.get(`/v1/b8/registrar/outcomes/${sid}`, { signal: ctx.signal }), (d) => {
      if (!d.outcome) return banner({ kind: 'info', title: 'This exam has not finished', body: 'An outcome appears after the candidate submits or the session ends.' });
      const o = d.outcome;
      return h('div', { class: 'stack stack-5' },
        h('div', { class: 'cluster' }, outcomeChip(o.outcome), deliveryChip(d.delivery.status)),
        card({ title: 'Outcome', body: kv([['Candidate', o.studentRef], ['Exam', o.examId], ['Started', fmt.dateTime(o.startedAt)], ['Ended', fmt.dateTime(o.endedAt)], ['Answers submitted', o.submission ? o.submission.answerCount : '—'], ['Receipt code', o.submission?.receiptCode || '—']]) }),
        card({ title: 'Delivery to the portal', body: kv([['Status', DELIVERY_TEXT[d.delivery.status] || fmt.words(d.delivery.status)], ['Attempts', d.delivery.attempts ?? '—'], ['Delivered', d.delivery.delivered_at ? fmt.dateTime(d.delivery.delivered_at) : '—'], ['Next try', d.delivery.next_attempt_at ? fmt.dateTime(d.delivery.next_attempt_at) : '—'], ['Last problem', d.delivery.last_error || '—']]) }),
        banner({ kind: 'info', title: 'What this page does not show', body: 'Monitoring, alerts and any integrity cases are decided by people and released separately. They are not part of an outcome.' }));
    }, { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, breadcrumbs([{ label: 'Outcomes', href: '#/registrar' }, { label: 'Details' }]), pageHead({ title: 'Outcome', lede: 'The facts the portal receives, and nothing else.' }), body);
  },
});

/* ───── FE-REG-003 look up a candidate across exams ───── */
route('/registrar/candidate', {
  title: 'Candidate lookup', roles: REGISTRAR, code: 'FE-REG-003',
  nav: { group: 'Registrar', label: 'Find a candidate', icon: 'search', order: 2 },
  render(ctx) {
    const q = parseHash().query;
    const f = form({
      fields: [{ name: 'studentRef', label: 'Candidate reference', type: 'text', required: true, value: q.studentRef || '' }],
      submitLabel: 'Show all attempts', onSubmit: async (v) => navigate('/registrar/candidate', { query: { studentRef: v.studentRef } }),
    });
    const body = h('div', {});
    if (q.studentRef) {
      viewState(body, () => api.get(`/v1/b8/registrar/outcomes${qs({ studentRef: q.studentRef, limit: 100 })}`, { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
        distribution({ items: Object.entries(d.items.reduce((m, r) => ({ ...m, [r.outcome]: (m[r.outcome] || 0) + 1 }), {})).map(([k, v]) => ({ label: OUTCOME_TEXT[k] || fmt.words(k), value: v })), label: 'Outcomes for this candidate' }),
        table({ caption: `Attempts by ${q.studentRef}`, columns: [{ key: 'examId', label: 'Exam' }, { key: 'attempt', label: 'Attempt', numeric: true }, { key: 'outcome', label: 'Outcome', render: (r) => outcomeChip(r.outcome) }, { key: 'endedAt', label: 'Ended', render: (r) => fmt.dateTime(r.endedAt) }, { key: 'delivery', label: 'Portal', render: (r) => deliveryChip(r.delivery) }, { key: 'open', label: '', sortable: false, render: (r) => h('a', { href: `#/registrar/outcome/${r.sessionId}` }, 'Details') }], rows: d.items })),
      { signal: ctx.signal, isEmpty: (d) => !d.items.length, emptyState: { icon: 'search', title: 'No finished attempts', message: 'Nothing is recorded for that reference yet.' } });
    }
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Find a candidate', lede: 'Every finished attempt for one person.' }), card({ body: f.el }), body);
  },
});
import './g1-registrar-tools.js';
