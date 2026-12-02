// MEASUR Proctoring frontend, Batch G1: invigilator and supervisor desk. Live board, sessions, roster, waiting room,
// alerts, interruptions and connection health. Every action tells the person what it will do; nothing is a verdict.
import { h, route, api, navigate, href, fmt, mount, poll, auth, explainError, parseHash, qs } from './g1-core.js';
import {
  pageHead, card, chip, statusChip, button, banner, empty, viewState, progress, kv, section, toast, toastError, confirmDialog, promptDialog,
  stat, tabs, table, form, livePanel, filterBar, segmented, icon, countdown, sparkline, distribution, tag, dot, freshness, modal,
} from './g1-ui.js';
import './g1-desk-session.js';
import './g1-desk-team.js';

const BAND_KIND = { critical: 'bad', attention: 'warn', normal: 'ok' };
const BAND_TEXT = { critical: 'Needs you now', attention: 'Worth a look', normal: 'Going well' };
const SEVERITY_KIND = { critical: 'bad', high: 'bad', medium: 'warn', low: 'info', info: 'neutral' };

const connLabel = (c) => { if (c && typeof c === 'object' && c.tone === 'ok') return ''; const t = c && typeof c === 'object' ? c.text : c; return t && !['ok', 'good'].includes(String(t).toLowerCase()) ? String(t).toLowerCase() : ''; };
const connTone = (c) => (c && typeof c === 'object' && c.tone === 'bad' ? 'bad' : 'warn');
export const sessionLink = (sid) => `#/desk/session/${sid}`;

export function bandChip(band) {
  return chip(BAND_KIND[band] || 'neutral', BAND_TEXT[band] || fmt.words(band));
}

export function severityChip(level) {
  return chip(SEVERITY_KIND[level] || 'neutral', fmt.words(level || 'info'));
}

/* A student tile on the board: who, state, time left, why it is flagged. One click opens the session. */
export function sessionTile(s) {
  const remaining = typeof s.remainingMs === 'number' ? fmt.duration(s.remainingMs) : '—';
  return h('a', { class: ['session-tile', `tile-${s.band || 'normal'}`], href: sessionLink(s.sessionId), 'aria-label': `${s.studentRef}, ${BAND_TEXT[s.band] || ''}` },
    h('div', { class: 'cluster between' },
      h('strong', { class: 'tile-ref' }, s.studentRef),
      bandChip(s.band)),
    h('div', { class: 'cluster cluster-2' }, statusChip('session', s.state), connLabel(s.connection) ? chip(connTone(s.connection), `Connection ${connLabel(s.connection)}`) : null),
    h('div', { class: 'small muted' }, `Time left ${remaining}`),
    (s.why || []).length ? h('div', { class: 'small' }, s.why.join(', ')) : null,
    s.openAlerts ? h('div', { class: 'small' }, `${s.openAlerts} open ${s.openAlerts === 1 ? 'alert' : 'alerts'}`) : null);
}

/* ───── FE-DSK-001 desk home: what needs you, in order ───── */
route('/desk', {
  title: 'Desk', roles: ['invigilator', 'supervisor'], code: 'FE-DSK-001',
  nav: { group: 'Live desk', label: 'Overview', icon: 'home', order: 1, groupOrder: 1 },
  render(ctx) {
    const wrap = h('div', { class: 'stack stack-5' });
    const body = h('div', { class: 'stack stack-5' });
    viewState(body, () => api.get('/v1/b8/desk/dashboard', { signal: ctx.signal }), (d) => {
      const alertsHost = h('div', {});
      return h('div', { class: 'stack stack-5' },
        h('div', { class: 'grid grid-4' },
          stat({ label: 'Sessions you watch', value: d.sessions }),
          stat({ label: 'Open alerts', value: d.openAlerts, tone: d.openAlerts ? 'warn' : undefined, onClick: () => navigate('/desk/alerts') }),
          stat({ label: 'Pause requests waiting', value: d.pendingPauseRequests, tone: d.pendingPauseRequests ? 'warn' : undefined }),
          stat({ label: 'Lost connection', value: d.heartbeatLost, tone: d.heartbeatLost ? 'bad' : undefined })),
        d.attention?.length
          ? card({ title: 'Look at these first', subtitle: 'Ordered by how much each one needs a person', body: h('div', { class: 'grid grid-auto' }, d.attention.map(sessionTile)) })
          : banner({ kind: 'ok', title: 'Nothing needs you right now', body: 'We will show anything that does, here and on the board.' }),
        card({ title: 'Sessions by state', body: distribution({ items: Object.entries(d.byState || {}).map(([k, v]) => ({ label: fmt.words(k), value: v })), label: 'Sessions by state' }) }),
        alertsHost);
    }, { signal: ctx.signal });
    wrap.append(
      pageHead({ title: 'Your desk', lede: 'Sessions you are watching, and the few things that need a person.', actions: [button({ label: 'Open live board', variant: 'primary', icon: 'grid', onClick: () => navigate('/desk/board') })] }),
      body);
    return wrap;
  },
});

/* ───── FE-DSK-002 live board: grouped by how much attention each session needs ───── */
route('/desk/board', {
  title: 'Live board', roles: ['invigilator', 'supervisor'], code: 'FE-DSK-002',
  nav: { group: 'Live desk', label: 'Live board', icon: 'grid', order: 2 },
  render(ctx) {
    const exam = h('div', {});
    const panel = livePanel({
      title: 'Sessions right now', everyMs: 10000, signal: ctx.signal,
      load: () => api.get('/v1/b8/desk/board', { signal: ctx.signal, quiet: true }),
      render: (res) => {
        const data = res.data || res;
        const groups = data.groups || {};
        const counts = data.counts || {};
        if (!counts.total) return empty({ icon: 'users', title: 'No live sessions', message: 'When candidates start, they appear here without you needing to refresh.' });
        return h('div', { class: 'stack stack-5' },
          h('div', { class: 'cluster' }, ['critical', 'attention', 'normal'].map((b) => h('span', { class: 'cluster cluster-2' }, bandChip(b), h('strong', { class: 'num' }, String(counts[b] || 0))))),
          ['critical', 'attention', 'normal'].map((b) => (groups[b] || []).length
            ? h('section', { class: 'stack stack-3' }, h('h3', {}, BAND_TEXT[b]), h('div', { class: 'grid grid-auto' }, groups[b].map(sessionTile)))
            : null));
      },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Live board', lede: 'Updates every 10 seconds. Colour is never the only signal: each tile also says it in words.' }), exam, panel);
  },
});

/* ───── FE-DSK-003 my sessions: sortable list with filters ───── */
route('/desk/sessions', {
  title: 'Sessions', roles: ['invigilator', 'supervisor'], code: 'FE-DSK-003',
  nav: { group: 'Live desk', label: 'Sessions', icon: 'list', order: 3 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/desk/sessions', { signal: ctx.signal }), (d) => table({
      caption: 'Sessions you can see',
      filter: { placeholder: 'Find a candidate or exam' },
      exportName: 'sessions',
      initialSort: { key: 'attention', dir: 'desc' },
      columns: [
        { key: 'studentRef', label: 'Candidate' },
        { key: 'examId', label: 'Exam' },
        { key: 'state', label: 'State', render: (r) => statusChip('session', r.state), value: (r) => r.state },
        { key: 'band', label: 'Attention', render: (r) => bandChip(r.band), value: (r) => r.band },
        { key: 'attention', label: 'Score', numeric: true },
        { key: 'openAlerts', label: 'Open alerts', numeric: true },
        { key: 'remainingMs', label: 'Time left', numeric: true, render: (r) => (typeof r.remainingMs === 'number' ? fmt.duration(r.remainingMs) : '—') },
        { key: 'open', label: '', sortable: false, render: (r) => h('a', { href: sessionLink(r.sessionId) }, 'Open') },
      ],
      rows: d.items || [],
      empty: { icon: 'users', title: 'No sessions', message: d.empty?.message || 'Nothing is assigned to you right now.' },
      onRowClick: (r) => navigate(`/desk/session/${r.sessionId}`),
      rowKey: (r) => r.sessionId,
    }), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Sessions', lede: 'Everything assigned to you, newest need first.' }), body);
  },
});

/* ───── FE-DSK-004 roster for an exam: who has started, who has not ───── */
route('/desk/roster', {
  title: 'Roster', roles: ['invigilator', 'supervisor'], code: 'FE-DSK-004',
  nav: { group: 'Live desk', label: 'Roster', icon: 'users', order: 4 },
  render(ctx) {
    const examId = parseHash().query.exam || 'EX1';
    const examBox = form({
      fields: [{ name: 'exam', label: 'Exam code', type: 'text', required: true, value: examId, hint: 'Type an exam code, for example EX1.' }],
      submitLabel: 'Show roster',
      onSubmit: async (v) => { navigate('/desk/roster', { query: { exam: v.exam } }); },
    });
    const body = h('div', {});
    viewState(body, () => api.get(`/v1/b8/desk/exams/${encodeURIComponent(examId)}/roster`, { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      h('div', { class: 'cluster' }, Object.entries(d.tally || {}).map(([k, v]) => h('span', { class: 'cluster cluster-2' }, statusChip('session', k), h('strong', { class: 'num' }, String(v))))),
      table({
        caption: `Roster for ${d.title || examId}`,
        filter: { placeholder: 'Find a candidate' }, exportName: `roster-${examId}`,
        columns: [
          { key: 'studentRef', label: 'Candidate' },
          { key: 'enrolment', label: 'Enrolment', render: (r) => chip(r.enrolment === 'enrolled' ? 'ok' : 'warn', fmt.words(r.enrolment)) },
          { key: 'status', label: 'Status', render: (r) => statusChip('session', r.status), value: (r) => r.status },
          { key: 'attempts', label: 'Attempts', numeric: true },
          { key: 'extraMinutes', label: 'Extra time (min)', numeric: true },
          { key: 'accommodationApplies', label: 'Arrangement', render: (r) => (r.accommodationApplies ? chip('info', 'Has arrangement') : h('span', { class: 'faint' }, '—')), value: (r) => (r.accommodationApplies ? 'yes' : 'no') },
          { key: 'open', label: '', sortable: false, render: (r) => (r.sessionId ? h('a', { href: sessionLink(r.sessionId) }, 'Open') : null) },
        ],
        rows: d.items || [],
      })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Roster', lede: 'Who is enrolled, who has started, and who has an arrangement.' }), card({ body: examBox.el }), body);
  },
});

/* ───── FE-DSK-005 waiting room: admit, hold or refuse with a reason the candidate can read ───── */
route('/desk/waiting', {
  title: 'Waiting room', roles: ['invigilator', 'supervisor'], code: 'FE-DSK-005',
  nav: { group: 'Live desk', label: 'Waiting room', icon: 'clock', order: 5 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/desk/waiting', { signal: ctx.signal }), (d) => table({
      caption: 'Candidates waiting to start',
      columns: [
        { key: 'studentRef', label: 'Candidate' },
        { key: 'examId', label: 'Exam' },
        { key: 'ready', label: 'Ready', render: (r) => chip(r.ready ? 'ok' : 'warn', r.ready ? 'Ready' : 'Not ready yet') },
        { key: 'waitingMs', label: 'Waiting', render: (r) => fmt.duration(r.waitingMs || 0) },
        { key: 'act', label: 'Decision', sortable: false, render: (r) => h('div', { class: 'cluster cluster-2' },
          ['admit', 'hold', 'refuse'].map((a) => button({ label: fmt.words(a), size: 'sm', variant: a === 'admit' ? 'primary' : a === 'refuse' ? 'danger' : 'secondary', onClick: () => decide(r, a, view) }))) },
      ],
      rows: d.items || [],
      empty: { icon: 'clock', title: 'Nobody is waiting', message: 'Candidates who finish their checks show up here.' },
    }), { signal: ctx.signal });
    poll(() => view.reload(), 8000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Waiting room', lede: 'Let people in once they are ready. Holding or refusing needs a reason the candidate will see.' }), body);
  },
});

async function decide(row, action, view) {
  const text = {
    admit: ['Let this candidate in?', 'They start their exam now.'],
    hold: ['Hold this candidate?', 'They stay in the waiting room and see your reason.'],
    refuse: ['Refuse entry?', 'Their attempt ends. They see your reason and can contact the examinations office.'],
  }[action];
  const reason = await promptDialog({ title: text[0], label: 'Reason (the candidate can read this)', hint: text[1], multiline: true, minLength: 5, confirmLabel: fmt.words(action) });
  if (reason === null || reason === undefined) return;
  try {
    await api.post(`/v1/b8/desk/sessions/${row.sessionId}/waiting`, { action, reason });
    toast(action === 'admit' ? `${row.studentRef} was let in.` : `Done: ${fmt.words(action)}.`);
    view.reload();
  } catch (e) { toastError(e); }
}

/* ───── FE-DSK-006 alerts queue: each alert says what was seen, how sure, and that a person decides ───── */
route('/desk/alerts', {
  title: 'Alerts', roles: ['invigilator', 'supervisor'], code: 'FE-DSK-006',
  nav: { group: 'Live desk', label: 'Alerts', icon: 'bell', order: 6, badge: () => api.get('/v1/b8/desk/alerts', { quiet: true }).then((d) => (d.items || []).length) },
  render(ctx) {
    const state = { severity: parseHash().query.severity || '' };
    const host = h('div', {});
    const load = () => api.get(`/v1/b8/desk/alerts${qs({ severity: state.severity })}`, { signal: ctx.signal, quiet: true });
    const view = viewState(host, load, (d) => {
      const items = (d.items || []).filter((a) => !state.severity || a.severity === state.severity);
      if (!items.length) return empty({ icon: 'check', title: 'No open alerts', message: 'Indicators are advice for a person to look at. None are waiting.' });
      return h('div', { class: 'stack stack-3' }, items.map((a) => alertCard(a, view)));
    }, { signal: ctx.signal });
    poll(() => view.reload(), 8000, { signal: ctx.signal, immediate: false });
    const filter = segmented({
      label: 'Severity', value: state.severity,
      options: [{ value: '', label: 'All' }, { value: 'critical', label: 'Critical' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }],
      onChange: (v) => { state.severity = v; view.reload(); },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Alerts', lede: 'These are indicators, not findings. You decide what each one means.' }), filter, host);
  },
});

const DISPOSITIONS = [
  ['acknowledged', 'I have seen it', 'secondary'],
  ['investigate', 'Look into it', 'primary'],
  ['dismissed', 'Nothing here', 'tertiary'],
  ['irrelevant', 'Not relevant', 'tertiary'],
  ['inconclusive', 'Cannot tell', 'tertiary'],
];

function alertCard(a, view) {
  return card({
    title: a.title,
    subtitle: `${a.studentRef} · ${fmt.relative(a.at)}`,
    actions: [severityChip(a.severity), a.advisory ? chip('info', 'Advice only') : null],
    body: h('div', { class: 'stack stack-3' },
      h('p', { class: 'small muted' }, `Confidence ${Math.round((a.confidence || 0) * 100)}%. Open the session to see what was observed.`),
      h('div', { class: 'cluster cluster-2' },
        DISPOSITIONS.map(([d, label, variant]) => button({ label, size: 'sm', variant, onClick: () => dispose(a, d, view) })),
        h('a', { href: sessionLink(a.sessionId) }, 'Open session'))),
  });
}

async function dispose(a, disposition, view) {
  const strong = ['high', 'critical'].includes(a.severity) && ['dismissed', 'irrelevant', 'inconclusive'].includes(disposition);
  let note = null;
  if (strong || disposition === 'investigate') {
    note = await promptDialog({ title: strong ? 'Why is this fine to close?' : 'What will you look into?', label: 'Your note', hint: strong ? `${fmt.words(a.severity)} alerts need at least 20 characters.` : 'Optional, but helps the next person.', multiline: true, required: strong, minLength: strong ? 20 : 0, confirmLabel: 'Save' });
    if (note === null || note === undefined) return;
  }
  try { await api.post(`/v1/b8/desk/alerts/${a.id}`, { disposition, note }); toast('Alert updated.'); view.reload(); } catch (e) { toastError(e); }
}

/* ───── FE-DSK-007 technical interruptions ───── */
route('/desk/interruptions', {
  title: 'Interruptions', roles: ['invigilator', 'supervisor'], code: 'FE-DSK-007',
  nav: { group: 'Live desk', label: 'Interruptions', icon: 'wifi-off', order: 7 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/desk/interruptions', { signal: ctx.signal, quiet: true }), (d) => h('div', { class: 'stack stack-5' },
      h('div', { class: 'cluster' }, Object.entries(d.byKind || {}).map(([k, v]) => h('span', { class: 'cluster cluster-2' }, tag(fmt.words(k)), h('strong', { class: 'num' }, String(v))))),
      table({
        caption: 'Open technical interruptions',
        columns: [
          { key: 'studentRef', label: 'Candidate' },
          { key: 'kind', label: 'What happened', render: (r) => fmt.words(r.kind) },
          { key: 'since', label: 'Since', render: (r) => fmt.relative(r.since || r.at) },
          { key: 'open', label: '', sortable: false, render: (r) => (r.sessionId ? h('a', { href: sessionLink(r.sessionId) }, 'Open') : null) },
        ],
        rows: d.items || [],
        empty: { icon: 'wifi', title: 'No interruptions', message: 'Dropped cameras, lost connections and similar problems appear here.' },
      })), { signal: ctx.signal, isEmpty: () => false });
    poll(() => view.reload(), 10000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Interruptions', lede: 'Technical problems are not misconduct. Help the candidate first.' }), body);
  },
});

/* ───── FE-DSK-008 connection health: who is struggling to stay connected ───── */
route('/desk/connections', {
  title: 'Connections', roles: ['invigilator', 'supervisor'], code: 'FE-DSK-008',
  nav: { group: 'Live desk', label: 'Connections', icon: 'wifi', order: 8 },
  render(ctx) {
    const GRADE = { good: 'ok', fair: 'warn', poor: 'bad', unknown: 'neutral' };
    const panel = livePanel({
      title: 'Connection health', everyMs: 10000, signal: ctx.signal,
      load: () => api.get('/v1/b8/desk/connections', { signal: ctx.signal, quiet: true }),
      render: (d) => h('div', { class: 'stack stack-5' },
        h('div', { class: 'grid grid-4' },
          stat({ label: 'Good', value: d.summary.good }), stat({ label: 'Fair', value: d.summary.fair, tone: d.summary.fair ? 'warn' : undefined }),
          stat({ label: 'Poor', value: d.summary.poor, tone: d.summary.poor ? 'bad' : undefined }),
          stat({ label: 'Median delay', value: d.summary.medianRttMs === null ? '—' : `${d.summary.medianRttMs} ms` })),
        table({
          caption: 'Connection by candidate',
          columns: [
            { key: 'studentRef', label: 'Candidate' },
            { key: 'grade', label: 'Quality', render: (r) => chip(GRADE[r.grade] || 'neutral', fmt.words(r.grade)), value: (r) => r.grade },
            { key: 'heartbeatAgeMs', label: 'Last heard', numeric: true, render: (r) => `${Math.round((r.heartbeatAgeMs || 0) / 1000)} s ago` },
            { key: 'rttMs', label: 'Delay (ms)', numeric: true },
            { key: 'lossPct', label: 'Loss (%)', numeric: true },
            { key: 'lostStreams', label: 'Lost streams', render: (r) => (r.lostStreams || []).map(fmt.words).join(', ') || '—' },
            { key: 'open', label: '', sortable: false, render: (r) => h('a', { href: sessionLink(r.sessionId) }, 'Open') },
          ],
          rows: d.items || [],
        })),
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Connections', lede: 'A poor connection is a reason to help, not a reason to doubt.' }), panel);
  },
});
import './g1-desk-wall.js';
import './g1-desk-shift.js';
import './g1-desk-training.js';
