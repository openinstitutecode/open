// MEASUR Proctoring frontend, Batch G1: the desk as a team. Escalations, handover, candidate emergencies, resume requests,
// workload, exam oversight, intervention history, and recording a finding after reading the candidate's explanation.
import { h, route, api, navigate, fmt, mount, poll, parseHash, qs } from './g1-core.js';
import {
  pageHead, card, chip, statusChip, button, banner, empty, viewState, kv, toast, toastError, confirmDialog, promptDialog,
  stat, table, form, timeline, tag, livePanel, readable, distribution, barChart,
} from './g1-ui.js';
import { sessionLink, severityChip } from './g1-desk.js';

const DESK = ['invigilator', 'supervisor'];
const LEADS = ['supervisor', 'exam_officer'];

/* ───── FE-DSK-020 escalations inbox: take it, then resolve it, in that order ───── */
route('/desk/escalations', {
  title: 'Escalations', roles: [...LEADS], code: 'FE-DSK-020',
  nav: { group: 'Oversight', label: 'Escalations', icon: 'arrow-up', order: 1, groupOrder: 3, badge: () => api.get('/v1/b8/desk/escalations', { quiet: true }).then((d) => (d.items || []).filter((e) => e.status === 'open').length) },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/desk/escalations', { signal: ctx.signal, quiet: true }), (d) => h('div', { class: 'stack stack-3' }, d.items.map((e) => card({
      title: `${e.studentRef || 'Session'}: ${fmt.words(e.severity || 'normal')}`,
      subtitle: `Raised ${fmt.relative(e.createdAt || e.at)} by ${e.raisedBy || e.from || 'an invigilator'}`,
      actions: [chip(e.status === 'open' ? 'warn' : 'info', fmt.words(e.status))],
      body: h('div', { class: 'stack stack-3' },
        h('p', {}, e.reason),
        h('div', { class: 'cluster' },
          e.sessionId ? h('a', { href: sessionLink(e.sessionId) }, 'Open session') : null,
          e.status === 'open' ? button({ label: 'Take this one', variant: 'primary', size: 'sm', onClick: () => take(e, view) }) : null,
          e.status === 'taken' ? button({ label: 'Resolve', variant: 'primary', size: 'sm', onClick: () => resolveEsc(e, view) }) : null)),
    }))), { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'check', title: 'Nothing handed up', message: 'When an invigilator hands a session up to you, it appears here.' } });
    poll(() => view.reload(), 10000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Escalations', lede: 'Take one so nobody else works on it, then say what was done.' }), body);
  },
});

async function take(e, view) {
  try { await api.post(`/v1/b8/desk/escalations/${e.id}/take`, {}); toast('It is yours.'); view.reload(); } catch (err) { toastError(err); }
}

async function resolveEsc(e, view) {
  const resolution = await promptDialog({ title: 'How was this resolved?', label: 'What was done', hint: 'At least 10 characters. The invigilator can read this.', multiline: true, minLength: 10, confirmLabel: 'Resolve' });
  if (!resolution) return;
  try { await api.post(`/v1/b8/desk/escalations/${e.id}/resolve`, { resolution }); toast('Resolved.'); view.reload(); } catch (err) { toastError(err); }
}

/* ───── FE-DSK-021 handover: pass your open work to the next person, with what they need to know ───── */
route('/desk/handover', {
  title: 'Handover', roles: DESK, code: 'FE-DSK-021',
  nav: { group: 'Oversight', label: 'Hand over my shift', icon: 'repeat', order: 2 },
  render() {
    const f = form({
      fields: [
        { name: 'from', label: 'From (your user reference)', type: 'text', required: true },
        { name: 'to', label: 'To (their user reference)', type: 'text', required: true },
        { name: 'examId', label: 'Exam (optional)', type: 'text', required: false },
        { name: 'note', label: 'What does the next person need to know?', type: 'textarea', rows: 5, required: true, minLength: 10, hint: 'Open alerts, anyone who needs extra help, anything you promised a candidate.' },
      ],
      submitLabel: 'Hand over', draftKey: 'desk.handover',
      onSubmit: async (v) => {
        const ok = await confirmDialog({ title: 'Hand over now?', consequence: 'Your open alerts and pause requests move to them. You will stop seeing these sessions.', confirmLabel: 'Hand over' });
        if (!ok) throw new Error('Cancelled');
        const r = await api.post('/v1/b8/desk/handover', { from: v.from, to: v.to, examId: v.examId || null, note: v.note });
        toast(`Handed over ${r.moved ?? ''} sessions.`.replace('  ', ' '));
      },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Hand over my shift', lede: 'Nothing is dropped between people. Say what is in progress.' }), card({ body: f.el }));
  },
});

/* ───── FE-DSK-022 candidate emergencies: welfare first, exam second ───── */
route('/desk/emergencies', {
  title: 'Candidate emergencies', roles: DESK, code: 'FE-DSK-022',
  nav: { group: 'Live desk', label: 'Emergencies', icon: 'alert', order: 9 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/desk/candidate-emergencies', { signal: ctx.signal, quiet: true }), (d) => h('div', { class: 'stack stack-3' }, d.items.map((e) => card({
      title: e.studentRef || 'Candidate', subtitle: fmt.relative(e.createdAt || e.at), tone: 'bad',
      actions: [chip('bad', fmt.words(e.status || 'open'))],
      body: h('div', { class: 'stack stack-3' }, h('p', {}, e.detail || e.reason || fmt.words(e.kind || 'Emergency')),
        h('div', { class: 'cluster' },
          button({ label: 'I have seen this', size: 'sm', onClick: async () => { try { await api.post(`/v1/b8/desk/candidate-emergencies/${e.id}/acknowledge`, {}); toast('Acknowledged.'); view.reload(); } catch (err) { toastError(err); } } }),
          button({ label: 'Close', variant: 'primary', size: 'sm', onClick: async () => {
            const note = await promptDialog({ title: 'Close this emergency?', label: 'What happened', multiline: true, minLength: 5, confirmLabel: 'Close' });
            if (!note) return;
            try { await api.post(`/v1/b8/desk/candidate-emergencies/${e.id}/close`, { note }); toast('Closed.'); view.reload(); } catch (err) { toastError(err); }
          } }))),
    }))), { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'heart', title: 'No emergencies', message: 'If a candidate needs urgent help, it shows here first.' } });
    poll(() => view.reload(), 6000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Candidate emergencies', lede: 'A candidate asked for urgent help. Check on them before anything else.' }), body);
  },
});

/* ───── FE-DSK-023 resume requests ───── */
route('/desk/resume-requests', {
  title: 'Resume requests', roles: DESK, code: 'FE-DSK-023',
  nav: { group: 'Live desk', label: 'Resume requests', icon: 'play', order: 10 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/desk/resume-requests', { signal: ctx.signal, quiet: true }), (d) => table({
      caption: 'Candidates asking to continue',
      columns: [
        { key: 'studentRef', label: 'Candidate' },
        { key: 'reason', label: 'Why they stopped' },
        { key: 'createdAt', label: 'Asked', render: (r) => fmt.relative(r.createdAt || r.at) },
        { key: 'act', label: '', sortable: false, render: (r) => button({ label: 'Mark handled', size: 'sm', variant: 'primary', onClick: async () => {
          const note = await promptDialog({ title: 'How was this handled?', label: 'Note', multiline: true, minLength: 5, confirmLabel: 'Save' });
          if (!note) return;
          try { await api.post(`/v1/b8/desk/resume-requests/${r.id}/handled`, { note }); toast('Marked as handled.'); view.reload(); } catch (e) { toastError(e); }
        } }) },
      ],
      rows: d.items || [],
    }), { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'play', title: 'No one is waiting to resume' } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Resume requests', lede: 'After a technical problem, candidates ask to carry on. Their clock keeps fair time.' }), body);
  },
});

/* ───── FE-DSK-024 workload: is anyone carrying too much ───── */
route('/desk/workload', {
  title: 'Workload', roles: ['supervisor'], code: 'FE-DSK-024',
  nav: { group: 'Oversight', label: 'Workload', icon: 'bar-chart', order: 3 },
  render(ctx) {
    const panel = livePanel({
      title: 'Who is carrying what', everyMs: 20000, signal: ctx.signal,
      load: () => api.get('/v1/b8/desk/workload', { signal: ctx.signal, quiet: true }),
      render: (d) => h('div', { class: 'stack stack-5' },
        (d.advice || []).length ? banner({ kind: 'warn', title: 'Suggestion', body: h('ul', {}, d.advice.map((a) => h('li', {}, a))) }) : null,
        barChart({ data: (d.invigilators || []).map((i) => ({ label: i.invigilator, value: i.sessions })), label: 'Sessions per invigilator', unit: ' sessions' }),
        table({
          caption: 'Invigilator workload',
          columns: [
            { key: 'invigilator', label: 'Invigilator' },
            { key: 'sessions', label: 'Sessions', numeric: true },
            { key: 'openAlerts', label: 'Open alerts', numeric: true },
            { key: 'attentionSessions', label: 'Need attention', numeric: true },
            { key: 'alertsHandled24h', label: 'Handled in 24 h', numeric: true },
            { key: 'avgResponseSec', label: 'Avg response (s)', numeric: true },
            { key: 'overloaded', label: 'Load', render: (r) => chip(r.overloaded ? 'warn' : 'ok', r.overloaded ? 'Heavy' : 'Fine'), value: (r) => (r.overloaded ? 1 : 0) },
          ],
          rows: d.invigilators || [],
        })),
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Workload', lede: `Average ${'per person is shown below'}. Move sessions before anyone is overwhelmed.` }), panel);
  },
});

/* ───── FE-DSK-025 exam oversight ───── */
route('/desk/oversight', {
  title: 'Exam oversight', roles: ['supervisor'], code: 'FE-DSK-025',
  nav: { group: 'Oversight', label: 'Exam oversight', icon: 'eye', order: 4 },
  render(ctx) {
    const examId = parseHash().query.exam || 'EX1';
    const picker = form({
      fields: [{ name: 'exam', label: 'Exam code', type: 'text', required: true, value: examId }],
      submitLabel: 'Show exam', onSubmit: async (v) => navigate('/desk/oversight', { query: { exam: v.exam } }),
    });
    const body = h('div', {});
    viewState(body, () => api.get(`/v1/b8/desk/exams/${encodeURIComponent(examId)}/oversight`, { signal: ctx.signal }), (d) => {
      if (!d.found) return empty({ icon: 'search', title: 'No such exam', message: 'Check the exam code and try again.' });
      return h('div', { class: 'stack stack-5' },
        d.needsAction ? banner({ kind: 'warn', title: 'This exam needs action', body: 'Look at unassigned sessions and unattended alerts below.' }) : banner({ kind: 'ok', title: 'This exam is covered', body: 'Every live session has someone watching.' }),
        h('div', { class: 'grid grid-4' },
          stat({ label: 'Live sessions', value: d.liveSessions }), stat({ label: 'Watched', value: d.coverage.assigned }),
          stat({ label: 'Nobody watching', value: d.coverage.unassigned.length, tone: d.coverage.unassigned.length ? 'bad' : undefined }),
          stat({ label: 'Handovers lately', value: d.recentHandovers })),
        d.coverage.unassigned.length ? card({ title: 'Sessions nobody is watching', body: h('ul', {}, d.coverage.unassigned.map((s) => h('li', {}, h('a', { href: sessionLink(s.sessionId || s) }, s.studentRef || String(s))))) }) : null,
        (d.unattendedSeriousAlerts || []).length ? card({ title: 'Serious alerts nobody has looked at', body: readable(d.unattendedSeriousAlerts) }) : null);
    }, { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Exam oversight', lede: 'Whether every live session has someone looking after it.' }), card({ body: picker.el }), body);
  },
});

/* ───── FE-DSK-026 intervention history: what staff did, and when ───── */
route('/desk/interventions', {
  title: 'Interventions', roles: ['supervisor'], code: 'FE-DSK-026',
  nav: { group: 'Oversight', label: 'Interventions', icon: 'history', order: 5 },
  render(ctx) {
    const q = parseHash().query;
    const body = h('div', {});
    const pick = form({ fields: [{ name: 'actor', label: 'Staff member (user reference)', type: 'text', required: false, value: q.actor || '' }, { name: 'sessionId', label: 'Session id', type: 'text', required: false, value: q.sessionId || '' }], columns: 2, submitLabel: 'Show', onSubmit: async (v) => navigate('/desk/interventions', { query: { actor: v.actor, sessionId: v.sessionId } }) });
    if (!q.actor && !q.sessionId) return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Interventions', lede: 'Choose a staff member or a session to see what was done.' }), card({ body: pick.el }));
    viewState(body, () => api.get(`/v1/b8/desk/interventions${qs({ sessionId: q.sessionId, actor: q.actor, limit: 100 })}`, { signal: ctx.signal }), (d) => table({
      caption: 'Everything staff did to live sessions', filter: { placeholder: 'Filter by person or action' }, exportName: 'interventions', pageSize: 50,
      columns: [
        { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) },
        { key: 'actor', label: 'Who' },
        { key: 'action', label: 'What', render: (r) => fmt.words(r.action) },
        { key: 'sessionId', label: 'Session', render: (r) => (r.sessionId ? h('a', { href: sessionLink(r.sessionId) }, String(r.sessionId).slice(0, 8)) : '—') },
        { key: 'detail', label: 'Detail', render: (r) => (r.detail ? JSON.stringify(r.detail).slice(0, 120) : '—') },
      ],
      rows: d.items || [],
      empty: { icon: 'history', title: 'No interventions yet' },
    }), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Interventions', lede: 'A record of every action taken on a live session.' }), card({ body: pick.el }), body);
  },
});

/* ───── FE-DSK-027 record a finding: only after reading the explanation, and with the server's own check ───── */
route('/desk/incident/:iid/finding', {
  title: 'Record a finding', roles: ['exam_officer', 'supervisor'], code: 'FE-DSK-027',
  sample: { path: '/desk/incident/$INCIDENT_ID/finding' },
  render(ctx) {
    const iid = ctx.params.iid;
    const expl = h('div', {});
    viewState(expl, () => api.get(`/v1/b8/desk/incidents/${iid}/explanations`, { signal: ctx.signal }), (d) => card({
      title: 'What the candidate said', body: readable(d),
    }), { signal: ctx.signal, skeletonLines: 3 });
    const formHost = h('div', {});
    viewState(formHost, () => api.get('/v1/b8/desk/finding-options', { signal: ctx.signal }), (o) => {
      const check = h('div', { 'aria-live': 'polite' });
      const f = form({
        fields: [
          { name: 'finding', label: 'Finding', type: 'select', required: true, options: o.options.map((x) => ({ value: x.value, label: x.label })) },
          { name: 'rationale', label: 'Reasons for the finding', type: 'textarea', rows: 6, required: true, minLength: 20, maxLength: 3000, hint: 'Refer to the evidence and to what the candidate said.' },
        ],
        submitLabel: 'Record finding', draftKey: `finding.${iid}`,
        onSubmit: async (v) => {
          const ok = await confirmDialog({ title: 'Record this finding?', consequence: 'The candidate is told. The finding can be appealed, and changing it later is recorded.', confirmLabel: 'Record' });
          if (!ok) throw new Error('Cancelled');
          await api.post(`/v1/b8/desk/incidents/${iid}/finding`, { finding: v.finding, rationale: v.rationale });
          toast('Finding recorded.');
        },
      });
      const chk = button({ label: 'Check that I can record this', onClick: async () => {
        try { const r = await api.get(`/v1/b8/desk/incidents/${iid}/finding-check${qs({ finding: f.values().finding })}`); mount(check, banner({ kind: r.ok === false ? 'warn' : 'ok', title: r.ok === false ? 'Not yet' : 'You can record this', body: readable(r) })); } catch (e) { toastError(e); }
      } });
      return card({ title: 'Your finding', body: h('div', { class: 'stack' }, f.el, chk, check) });
    }, { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Record a finding', lede: 'A person decides, after reading the evidence and the candidate’s own words.' }), expl, formHost);
  },
});

/* ───── FE-DSK-028 candidate questions: candidates ask for help during an exam; answer in plain words ───── */
route('/desk/help-requests', {
  title: 'Candidate questions', roles: DESK, code: 'FE-DSK-028',
  nav: { group: 'Live desk', label: 'Candidate questions', icon: 'message', order: 11, badge: () => api.get('/v1/b8/desk/support-requests', { quiet: true }).then((d) => (d.items || []).length) },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/desk/support-requests', { signal: ctx.signal, quiet: true }), (d) => h('div', { class: 'stack stack-3' }, d.items.map((r) => card({
      title: r.studentRef || 'Candidate', subtitle: `${fmt.words(r.kind || 'question')} · ${fmt.relative(r.at || r.createdAt)}`,
      actions: [chip('warn', 'Waiting for an answer')],
      body: h('div', { class: 'stack stack-3' }, h('p', {}, r.detail || r.text || ''),
        form({
          fields: [{ name: 'answer', label: 'Your answer', type: 'textarea', rows: 3, required: true, minLength: 5, maxLength: 500, hint: 'Short and calm. The candidate sees it on their exam screen.' }],
          submitLabel: 'Send answer',
          onSubmit: async (v) => { await api.post(`/v1/b8/desk/support-requests/${r.id}/answer`, { answer: v.answer }); toast('Answer sent.'); view.reload(); },
        }).el,
        r.sessionId ? h('a', { href: sessionLink(r.sessionId) }, 'Open session') : null),
    }))), { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'message', title: 'No questions waiting', message: 'When a candidate asks for help during an exam, it appears here.' } });
    poll(() => view.reload(), 6000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Candidate questions', lede: 'Answer quickly. A calm reply often solves the whole problem.' }), body);
  },
});
