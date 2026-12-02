// MEASUR Proctoring frontend, Batch G1: candidate portal entry. Home, exam entry, history, accessibility and help.
// The preparation steps, the exam itself and the after-exam pages live in g1-candidate-prepare.js, -exam.js and -after.js.
import { h, route, api, auth, navigate, href, fmt, poll, mount, loadLabels, statusLabel } from './g1-core.js';
import {
  pageHead, card, chip, statusChip, button, banner, empty, viewState, progress, kv, section, toast, toastError,
  confirmDialog, countdown, icon, stat, tabs, form,
} from './g1-ui.js';
import { schemaForm } from './g1-schema.js';
import './g1-candidate-prepare.js';
import './g1-candidate-exam.js';
import './g1-candidate-after.js';
import './g1-candidate-pair.js';

/* Where each next step leads. The server names the step; this screen decides the page. */
export function sessionHref(sessionId, state) {
  if (!sessionId) return '#/candidate';
  if (state === 'active' || state === 'paused' || state === 'disconnected') return `#/candidate/session/${sessionId}/exam`;
  if (state === 'submitted' || state === 'closed' || state === 'terminated') return `#/candidate/session/${sessionId}/done`;
  return `#/candidate/session/${sessionId}`;
}

function greeting() {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return `${part}, ${auth.studentRef() || 'candidate'}`;
}

function windowText(item) {
  const now = Date.now();
  const opens = Date.parse(item.opensAt);
  const closes = Date.parse(item.closesAt);
  if (Number.isNaN(opens)) return 'Time window not set';
  if (now < opens) return `Opens ${fmt.dateTime(opens)} (${fmt.relative(opens)})`;
  if (now <= closes) return `Open now, closes ${fmt.dateTime(closes)} (${fmt.relative(closes)})`;
  return `Closed ${fmt.dateTime(closes)}`;
}

// FE-CAN-003 exam card: what it is, when it is open, how long, how many attempts, and the one button that matters
function examCard(item) {
  const label = statusLabel('session', item.state);
  const started = !!item.sessionId;
  const go = async () => {
    if (started) { location.hash = sessionHref(item.sessionId, item.state).slice(1); return; }
    try {
      const r = await api.post(`/v1/exams/${encodeURIComponent(item.examId)}/enter`);
      navigate(`/candidate/session/${r.sessionId}`);
    } catch (e) { toastError(e); }
  };
  const action = item.next?.text || (started ? 'Open' : 'Get ready');
  return card({
    class: 'exam-card',
    title: item.title,
    subtitle: `Exam ${item.examId}`,
    actions: started ? [statusChip('session', item.state)] : [chip('provisional', 'Not started')],
    body: h('div', { class: 'stack' },
      kv([
        ['When', windowText(item)],
        ['Length', fmt.duration(item.durationMinutes * 60000)],
        ['Attempts used', `${item.attempts} of ${item.attemptLimit}`],
      ]),
      h('div', { class: 'cluster' },
        button({ label: action, variant: 'primary', size: 'lg', iconRight: 'arrow-right', onClick: go }),
        started ? button({ label: 'Details', variant: 'tertiary', onClick: () => navigate(`/candidate/session/${item.sessionId}`) }) : null)),
  });
}

// FE-CAN-001 candidate home
route('/candidate', {
  title: 'Home', roles: ['candidate'], code: 'FE-CAN-001',
  nav: { group: 'My exams', label: 'Home', icon: 'home', order: 1, groupOrder: 1 },
  render(ctx) {
    const list = h('div', {});
    const next = h('div', {});
    const wrap = h('div', { class: 'stack stack-5' },
      h('header', { class: 'page-head' }, h('div', {},
        h('p', { class: 'eyebrow' }, 'Your exams'),
        h('h1', { id: 'g1-page-title', class: 'display focus-target', tabindex: '-1' }, greeting()),
        h('p', { class: 'page-lede' }, 'Everything you need for your exams is here. We show you the single next step, so you never have to guess.'))),
      next, list);
    const load = () => api.get('/v1/b8/me/dashboard', { signal: ctx.signal });
    const view = viewState(list, load, (data) => {
      const items = data.items || [];
      const first = items.find((i) => i.state === 'active' || i.state === 'paused') || items[0];
      mount(next, first ? nextStep(first, items) : null);
      return h('div', { class: 'stack' },
        h('h2', {}, items.length === 1 ? 'Your exam' : 'Your exams'),
        h('div', { class: 'grid grid-auto' }, items.map(examCard)));
    }, { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'calendar', title: 'No exams are waiting for you', message: 'When an exam is set up for you it appears here. If you expected one, ask your examinations office.' } });
    poll(() => view.reload(), 45000, { signal: ctx.signal, immediate: false });
    return wrap;
  },
});

// FE-CAN-002 the single next step, large, at the top
function nextStep(item, all) {
  const started = !!item.sessionId;
  const active = item.state === 'active' || item.state === 'paused';
  return h('div', { class: 'next-step', role: 'region', 'aria-label': 'Your next step' },
    h('div', { class: 'stack stack-2' },
      h('p', { class: 'eyebrow' }, active ? 'In progress' : 'Your next step'),
      h('h2', {}, item.next?.text || (started ? 'Open your exam' : 'Get ready for your exam')),
      h('p', { class: 'muted' }, item.title, ' · ', windowText(item))),
    h('div', { class: 'cluster' },
      button({
        label: active ? 'Return to your exam' : started ? 'Continue' : 'Get ready',
        variant: 'primary', size: 'lg', iconRight: 'arrow-right',
        onClick: async () => {
          if (started) { location.hash = sessionHref(item.sessionId, item.state).slice(1); return; }
          try { const r = await api.post(`/v1/exams/${encodeURIComponent(item.examId)}/enter`); navigate(`/candidate/session/${r.sessionId}`); } catch (e) { toastError(e); }
        },
      }),
      all.length > 1 ? h('span', { class: 'small muted' }, `${all.length - 1} more below`) : null));
}

// FE-CAN-004 exam history: every attempt with its result state and a way back to the receipt
route('/candidate/history', {
  title: 'My attempts', roles: ['candidate'], code: 'FE-CAN-004',
  nav: { group: 'My exams', label: 'My attempts', icon: 'history', order: 2 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/me/dashboard', { signal: ctx.signal }), (data) => {
      const rows = (data.items || []).filter((i) => i.sessionId);
      return h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
        h('caption', { class: 'sr-only' }, 'Your exam attempts'),
        h('thead', {}, h('tr', {}, ['Exam', 'Status', 'Attempt', 'Opened', ''].map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', {}, rows.map((r) => h('tr', {},
          h('td', {}, h('strong', {}, r.title), h('div', { class: 'small muted' }, r.examId)),
          h('td', {}, statusChip('session', r.state)),
          h('td', { class: 'num' }, `${r.attempts} of ${r.attemptLimit}`),
          h('td', { class: 'num' }, fmt.dateTime(r.opensAt)),
          h('td', {}, h('a', { href: sessionHref(r.sessionId, r.state) }, 'Open')))))));
    }, { signal: ctx.signal, isEmpty: (d) => !(d.items || []).some((i) => i.sessionId), emptyState: { icon: 'history', title: 'No attempts yet', message: 'Your attempts appear here once you start preparing for an exam.' } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'My attempts', lede: 'Every exam you have prepared for or taken, with its current status.' }), body);
  },
});

// FE-CAN-005 accessibility: what is available, and a request that never asks you to justify yourself
route('/candidate/accessibility', {
  title: 'Accessibility', roles: ['candidate'], code: 'FE-CAN-005',
  nav: { group: 'Support', label: 'Accessibility', icon: 'accessibility', order: 10, groupOrder: 5 },
  render(ctx) {
    const options = h('div', {});
    viewState(options, () => api.get('/v1/b8/me/accessibility', { signal: ctx.signal }), (data) => h('div', { class: 'stack' },
      h('ul', { class: 'stack stack-3', style: { listStyle: 'none', padding: '0', margin: '0' } }, data.options.map((o) => h('li', { class: 'card card-pad' }, h('div', { class: 'cluster top' }, icon('accessibility', { size: 22 }), h('p', { class: 'grow' }, o.text))))),
      banner({ kind: 'info', title: 'Your privacy', body: data.privacy })));
    const dash = h('div', {});
    viewState(dash, () => api.get('/v1/b8/me/dashboard', { signal: ctx.signal }), (d) => {
      const sessions = (d.items || []).filter((i) => i.sessionId);
      if (!sessions.length) return h('p', { class: 'muted' }, 'Prepare for an exam first, then you can ask for arrangements for it here.');
      const pick = sessions[0];
      return h('div', { class: 'stack' }, h('p', { class: 'muted' }, `Request for: ${pick.title}`),
        form({
          fields: [{ name: 'detail', label: 'What do you need?', type: 'textarea', rows: 5, required: true, minLength: 10, maxLength: 1000, hint: 'Describe what would help. You do not need to explain why.' }],
          submitLabel: 'Send request', draftKey: `accessibility.${pick.sessionId}`,
          onSubmit: async (v) => { await api.post(`/v1/b8/me/sessions/${pick.sessionId}/accessibility`, { detail: v.detail }); toast('Request sent. The examinations office will contact you.'); },
        }).el);
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Accessibility', lede: 'What you can use today, and how to ask for something different.' }), options, card({ title: 'Ask for an arrangement', body: dash }));
  },
});

// FE-CAN-006 help centre for candidates: answers first, a person second
route('/candidate/help', {
  title: 'Help', roles: ['candidate'], code: 'FE-CAN-006',
  nav: { group: 'Support', label: 'Help', icon: 'life-buoy', order: 11 },
  render(ctx) {
    const faq = [
      ['My camera does not work', 'Check that no other app is using it, that the browser has permission (look for a camera icon in the address bar), and that the cable is firm. Then run the equipment check again from your exam page.'],
      ['I lost my connection during the exam', 'Stay on the page. Your answers are saved as you type. When the connection returns, the exam reconnects and your clock keeps its fair share of the time you were away.'],
      ['The timer looks wrong', 'The server keeps the official time. The clock on your screen is only a display and corrects itself every few seconds.'],
      ['I was warned by the invigilator', 'A warning is a message, not a finding. You can explain any concern if one is raised later.'],
      ['I need extra time or a different arrangement', 'Use the accessibility page before the exam, or "I have a problem" during it. Extension requests go to staff with your reason.'],
    ];
    const pageHeadNode = pageHead({ title: 'Help', lede: 'Quick answers first. If they do not solve it, you can write to a person.' });
    return h('div', { class: 'stack stack-5' }, pageHeadNode,
      h('div', { class: 'stack stack-3' }, faq.map(([q, a]) => h('details', { class: 'card card-pad' }, h('summary', { class: 'field-label' }, q), h('p', { class: 'mt-3 max-read' }, a)))),
      card({ title: 'Browser and device help', body: h('p', {}, 'Run the public ', h('a', { href: '#/browser-check' }, 'browser check'), ' to see whether your device will do, without starting an exam.') }));
  },
});
import './g1-candidate-tools.js';
import './g1-candidate-practice.js';
import './g1-candidate-guide.js';
