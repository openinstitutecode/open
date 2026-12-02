// MEASUR Proctoring frontend, Batch G5: the risk register (FE-SEC-005) and notices with planned maintenance (FE-SEC-007).
// Both replace generated pages whose forms could not succeed: the risk form sent "low" and "medium" where the service wants a
// number from 1 to 5 and never asked for a category or an owner; the notice form offered "warning", which the service does not
// know. Planned maintenance could not be scheduled from the generated page at all.
import { route, auth } from './g1-core.js';
import { pageHead, card, tabs, table, kv, drawer, timeline } from './g1-ui.js';
import {
  h,
  api,
  fmt,
  B6,
  ADMIN,
  button,
  banner,
  chip,
  toast,
  toastError,
  when,
  whenBoth,
  refCell,
  personCell,
  perform,
  dialogForm,
  confirmThen,
  withLoading,
  announce,
  poll,
  statusPill,
  figures,
  rowActions,
  whatThisIs,
} from './g5-kit.js';

/** A host that loads with a skeleton and retry, refreshes quietly, and tells a screen reader once when it first has content. */
function panelHost(ctx, spec) {
  const host = h('div', { class: 'g5-panel' });
  let announced = false;
  const view = withLoading(host, () => spec.load(), (d, helpers) => spec.render(d, helpers), {
    signal: ctx.signal,
    isEmpty: spec.isEmpty,
    emptyState: spec.emptyState,
    skeletonLines: spec.lines || 3,
    onData: () => {
      if (announced) return;
      announced = true;
      announce(`${typeof ctx.def?.title === 'string' ? ctx.def.title : 'This list'} loaded`);
    },
  });
  if (spec.every) poll(() => view.reload(), spec.every, { signal: ctx.signal, immediate: false });
  host.reload = () => view.reload();
  return host;
}


/* ═════════════════════════ risk register ═════════════════════════ */
const CATEGORIES = [
  { value: 'technical', label: 'Technical' },
  { value: 'operational', label: 'Operational' },
  { value: 'security', label: 'Security' },
  { value: 'privacy', label: 'Privacy' },
  { value: 'compliance', label: 'Compliance' },
];
const LIKELIHOOD = ['Rare', 'Unlikely', 'Possible', 'Likely', 'Almost certain'];
const IMPACT = ['Minor', 'Moderate', 'Serious', 'Major', 'Severe'];
const scaleOptions = (words) => words.map((w, i) => ({ value: String(i + 1), label: `${i + 1}. ${w}` }));

const RISK_STATUS = [
  { value: 'open', label: 'Open', hint: 'Known, and nobody is working on it yet.' },
  { value: 'mitigating', label: 'Being reduced', hint: 'Work is under way to lower it.' },
  { value: 'accepted', label: 'Accepted', hint: 'Knowingly lived with. Someone other than the owner must accept it, and never a critical risk.' },
  { value: 'closed', label: 'Closed', hint: 'No longer a risk. You must record what closed it.' },
];
const levelOf = (score) => (score >= 15 ? 'critical' : score >= 10 ? 'high' : score >= 5 ? 'medium' : 'low');
const LEVEL_WORDS = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };
const levelTone = { critical: 'bad', high: 'bad', medium: 'warn', low: 'ok' };

function levelPill(score) {
  const lv = levelOf(score);
  return chip(levelTone[lv], `${LEVEL_WORDS[lv]} · ${score}`);
}

/** A 5 by 5 grid of how many open risks sit at each likelihood and impact. Cells carry the count in words for screen readers. */
function heatGrid(rows) {
  const count = (l, i) => rows.filter((r) => r.likelihood === l && r.impact === i).length;
  const cell = (l, i) => {
    const n = count(l, i);
    const lv = levelOf(l * i);
    return h('td', { class: ['g5-heat', `g5-heat-${lv}`, n ? 'g5-heat-has' : ''], title: `Likelihood ${l}, impact ${i}`, 'aria-label': `Likelihood ${LIKELIHOOD[l - 1]}, impact ${IMPACT[i - 1]}: ${n} ${n === 1 ? 'risk' : 'risks'}` }, n ? String(n) : '');
  };
  const body = [5, 4, 3, 2, 1].map((l) => h('tr', {}, h('th', { scope: 'row' }, `${l}. ${LIKELIHOOD[l - 1]}`), [1, 2, 3, 4, 5].map((i) => cell(l, i))));
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      { class: 'g5-heat-table' },
      h('caption', {}, 'Open risks by likelihood (rows) and impact (columns)'),
      h('thead', {}, h('tr', {}, h('td', {}), [1, 2, 3, 4, 5].map((i) => h('th', { scope: 'col' }, `${i}. ${IMPACT[i - 1]}`)))),
      h('tbody', {}, body),
    ),
  );
}

function addRisk(reload) {
  return dialogForm({
    title: 'Add a risk',
    description: 'Write down something that could go wrong, how likely and how bad it would be, and who owns it.',
    submitLabel: 'Add it to the register',
    size: 'lg',
    columns: 2,
    initial: { owner: auth.userRef() || '', reviewDays: 90, likelihood: '3', impact: '3' },
    fields: [
      { name: 'title', label: 'What could go wrong', type: 'text', required: true, minLength: 5, maxLength: 160, span: 2 },
      { name: 'category', label: 'What kind of risk', type: 'select', required: true, options: CATEGORIES },
      { name: 'owner', label: 'Who owns it', type: 'text', required: true, maxLength: 80, hint: 'The person who answers for it.' },
      { name: 'likelihood', label: 'How likely', type: 'select', required: true, options: scaleOptions(LIKELIHOOD) },
      { name: 'impact', label: 'How bad if it happens', type: 'select', required: true, options: scaleOptions(IMPACT) },
      { name: 'mitigation', label: 'What reduces it', type: 'textarea', rows: 3, required: false, maxLength: 400, span: 2, hint: 'What is already done, or what you plan to do.' },
      { name: 'reviewDays', label: 'Review again in (days)', type: 'number', min: 7, max: 365, required: true, hint: 'Between 7 and 365.' },
    ],
    onSubmit: async (v) => {
      const out = await api.post(`${B6}/risks`, { title: v.title, category: v.category, likelihood: Number(v.likelihood), impact: Number(v.impact), owner: v.owner, mitigation: v.mitigation || null, reviewDays: Number(v.reviewDays) });
      toast(`Added. Score ${out.score}, ${LEVEL_WORDS[out.level] || out.level}.`);
      await reload();
    },
  });
}

function editRisk(risk, reload) {
  const mine = risk.owner === auth.userRef();
  return dialogForm({
    title: 'Update this risk',
    description: risk.title,
    submitLabel: 'Save the change',
    size: 'lg',
    initial: { status: risk.status, likelihood: String(risk.likelihood), impact: String(risk.impact), mitigation: risk.mitigation || '' },
    fields: [
      { name: 'status', label: 'Where it stands', type: 'radio', required: true, options: RISK_STATUS.map((s) => ({ ...s, disabled: s.value === 'accepted' && mine })) },
      { name: 'likelihood', label: 'How likely', type: 'select', required: true, options: scaleOptions(LIKELIHOOD) },
      { name: 'impact', label: 'How bad if it happens', type: 'select', required: true, options: scaleOptions(IMPACT) },
      { name: 'mitigation', label: 'What reduces it', type: 'textarea', rows: 3, required: false, maxLength: 400 },
    ],
    onSubmit: async (v) => {
      const score = Number(v.likelihood) * Number(v.impact);
      if (v.status === 'accepted' && score >= 15) throw new Error('A critical risk cannot be accepted. Lower it first, or keep it open and escalate it.');
      if (v.status === 'closed' && !(v.mitigation || risk.mitigation)) throw new Error('Say what closed this risk before you close it.');
      const body = { status: v.status, likelihood: Number(v.likelihood), impact: Number(v.impact) };
      if (v.mitigation) body.mitigation = v.mitigation;
      const out = await api.patch(`${B6}/risks/${risk.id}`, body);
      toast(`Saved. Score ${out.score}, ${LEVEL_WORDS[out.level] || out.level}.`);
      await reload();
    },
  });
}

function describeChange(change) {
  const c = typeof change === 'string' ? safeParse(change) : change || {};
  const parts = [];
  if (c.created) parts.push(`Opened with a score of ${c.score ?? '—'}`);
  if (c.status) parts.push(`Status set to ${fmt.words(c.status).toLowerCase()}`);
  if (c.likelihood !== undefined && !c.created) parts.push(`Likelihood ${c.likelihood}`);
  if (c.impact !== undefined && !c.created) parts.push(`Impact ${c.impact}`);
  if (c.mitigation) parts.push('Mitigation updated');
  return parts.length ? parts.join('. ') : 'Changed';
}
function safeParse(s) {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

async function showRiskHistory(risk) {
  let rows;
  try {
    rows = (await api.get(`${B6}/risks/${risk.id}/history`, { quiet: true })).history || [];
  } catch (e) {
    toastError(e);
    return;
  }
  drawer({
    title: 'History of this risk',
    description: risk.title,
    body: rows.length
      ? timeline(rows.map((r) => ({ at: r.at, title: describeChange(r.change), body: h('span', {}, 'By ', personCell(r.actor)) })))
      : h('p', { class: 'muted' }, 'Nothing is recorded yet.'),
  });
}

function riskTable(rows, reload, { emptyCopy }) {
  return table({
    caption: 'Risk register',
    pageSize: 15,
    exportName: 'risk-register',
    filter: rows.length > 8 ? { placeholder: 'Filter by title or owner', keys: ['title', 'owner', 'category', 'mitigation'] } : null,
    initialSort: { key: 'score', dir: 'desc' },
    empty: emptyCopy,
    rows,
    columns: [
      { key: 'title', label: 'Risk', sort: true, render: (r) => h('div', {}, h('strong', {}, r.title), h('p', { class: 'small muted' }, `${(CATEGORIES.find((c) => c.value === r.category) || { label: r.category }).label}. ${r.mitigation ? r.mitigation : 'Nothing recorded to reduce it.'}`)) },
      { key: 'score', label: 'Score', sort: true, render: (r) => levelPill(r.score) },
      { key: 'status', label: 'Where it stands', sort: true, render: (r) => statusPill(r.status, (RISK_STATUS.find((s) => s.value === r.status) || { label: r.status }).label) },
      { key: 'owner', label: 'Owner', sort: true, render: (r) => h('span', {}, r.owner, r.owner === auth.userRef() ? h('span', { class: 'faint' }, ' (you)') : null) },
      { key: 'review_due_at', label: 'Review due', sort: true, render: (r) => (r.overdueReview ? h('span', {}, statusPill('overdue', 'Overdue'), h('p', { class: 'small muted' }, fmt.relative(r.review_due_at))) : whenBoth(r.review_due_at)) },
      { key: 'id', label: 'Actions', render: (r) => rowActions(button({ label: 'Update', size: 'sm', variant: 'primary', onClick: () => editRisk(r, reload) }), button({ label: 'History', size: 'sm', onClick: () => showRiskHistory(r) })) },
    ],
  });
}

route('/admin/security/risks', {
  replaces: true,
  title: 'Risk register',
  roles: ADMIN,
  code: 'FE-SEC-005',
  nav: { group: 'Security', label: 'Risk register', icon: 'flag', order: 5, groupOrder: 7 },
  render(ctx) {
    const hosts = [];
    const reloadAll = () => Promise.all(hosts.map((x) => x.reload()));
    const open = panelHost(ctx, {
      every: 60000,
      load: () => api.get(`${B6}/risks`, { signal: ctx.signal, quiet: true }),
      render: (d) => {
        const rows = d.risks || [];
        const s = d.summary || {};
        const lv = s.byLevel || {};
        return h(
          'div',
          { class: 'stack stack-5' },
          figures([
            { label: 'Open risks', value: s.open ?? rows.length },
            { label: 'Critical', value: lv.critical || 0, tone: lv.critical ? 'bad' : '' },
            { label: 'High', value: lv.high || 0, tone: lv.high ? 'warn' : '' },
            { label: 'Reviews overdue', value: (s.overdueReviews || []).length, tone: (s.overdueReviews || []).length ? 'warn' : '' },
            { label: 'Accepted', value: s.accepted || 0 },
          ]),
          rows.length ? card({ title: 'Where the open risks sit', body: heatGrid(rows) }) : null,
          riskTable(rows, reloadAll, { emptyCopy: { title: 'No open risks', message: 'Add the things that could go wrong, so they have an owner and a review date.' } }),
        );
      },
    });
    hosts.push(open);
    const closedHost = () => {
      const x = panelHost(ctx, { load: () => api.get(`${B6}/risks?status=closed`, { signal: ctx.signal, quiet: true }), render: (d) => riskTable(d.risks || [], reloadAll, { emptyCopy: { title: 'No closed risks', message: 'A risk you close, with what closed it, appears here.' } }) });
      hosts.push(x);
      return x;
    };
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Risk register', lede: 'What could still go wrong after everything else is done, who owns each risk, and when it was last looked at.', actions: [button({ label: 'Add a risk', variant: 'primary', icon: 'plus', onClick: () => addRisk(reloadAll) })] }),
      whatThisIs('Score is likelihood times impact. From 15 a risk is critical and cannot be accepted. From 10 it is high. A risk’s owner cannot accept it themselves.'),
      tabs({ label: 'Risks', tabs: [{ id: 'open', label: 'Open', render: () => open }, { id: 'closed', label: 'Closed', render: closedHost }] }),
    );
  },
});

/* ═════════════════════════ notices and maintenance ═════════════════════════ */
const SEVERITY = [
  { value: 'info', label: 'For information', hint: 'Something people should know. Nothing is wrong.' },
  { value: 'degraded', label: 'Some things are slow or limited', hint: 'The service works, with limits.' },
  { value: 'outage', label: 'The service is down', hint: 'Candidates and staff cannot rely on it.' },
  { value: 'resolved', label: 'It is fixed', hint: 'Use this to close out an earlier notice.' },
];
const severityWords = (v) => (SEVERITY.find((s) => s.value === v) || { label: fmt.words(v) }).label;
const NOTICE_STATE = { draft: 'Draft, not shown', published: 'Showing to everyone', withdrawn: 'Withdrawn' };

const EFFECTS = [
  { value: 'read_only', label: 'Everything is read-only' },
  { value: 'no_new_sessions', label: 'No new exam sessions can start' },
  { value: 'live_monitoring_unavailable', label: 'Live monitoring is unavailable' },
  { value: 'uploads_paused', label: 'Evidence uploads are paused' },
  { value: 'notifications_delayed', label: 'Notifications are delayed' },
  { value: 'full_outage', label: 'The whole service is down' },
];
const effectWords = (v) => (EFFECTS.find((e) => e.value === v) || { label: fmt.words(v) }).label;

const toIso = (local) => (local ? new Date(local).toISOString() : null);

function writeNotice(reload) {
  return dialogForm({
    title: 'Write a notice',
    description: 'It is saved as a draft. A different administrator has to publish it, because a notice speaks for the whole institution.',
    submitLabel: 'Save the draft',
    size: 'lg',
    fields: [
      { name: 'severity', label: 'How serious is it', type: 'radio', required: true, options: SEVERITY },
      { name: 'title', label: 'Headline', type: 'text', required: true, maxLength: 120 },
      { name: 'body', label: 'What to tell people', type: 'textarea', rows: 5, required: true, minLength: 10, maxLength: 1000, hint: 'Plain words. Names, emails and phone numbers are removed automatically before it is saved.' },
      { name: 'startsAt', label: 'Shows from (optional)', type: 'datetime-local', required: false },
      { name: 'endsAt', label: 'Stops showing at (optional)', type: 'datetime-local', required: false },
    ],
    onSubmit: async (v) => {
      if (v.startsAt && v.endsAt && Date.parse(v.endsAt) <= Date.parse(v.startsAt)) throw new Error('The end time must be after the start time.');
      const out = await api.post(`${B6}/notices`, { severity: v.severity, title: v.title, body: v.body, startsAt: toIso(v.startsAt), endsAt: toIso(v.endsAt) });
      if (out.bodyAfterRedaction && out.bodyAfterRedaction !== v.body) toast('Saved. Some personal details were removed from the text.', { kind: 'warn' });
      else toast('Saved as a draft.');
      await reload();
    },
  });
}

function publishNotice(n, reload) {
  return confirmThen(
    { title: 'Publish this notice?', consequence: `“${n.title}” will show to everyone straight away, on the status page and inside the portal.`, confirmLabel: 'Publish it' },
    () => perform('publish_notice', () => api.post(`${B6}/notices/${n.id}/publish`, {}), { success: 'Published.', reload }),
  );
}

function withdrawNotice(n, reload) {
  return confirmThen(
    { title: 'Withdraw this notice?', consequence: 'It stops showing at once. Write a new notice if people need to be told it was withdrawn.', confirmLabel: 'Withdraw it', danger: true },
    () => perform('withdraw_notice', () => api.post(`${B6}/notices/${n.id}/withdraw`, {}), { success: 'Withdrawn.', reload }),
  );
}

function noticesTable(rows, reload) {
  const me = auth.userRef();
  return table({
    caption: 'Notices',
    pageSize: 10,
    initialSort: { key: 'created_at', dir: 'desc' },
    empty: { title: 'No notices', message: 'Write one when people need to be told about an outage or a change.' },
    rows,
    columns: [
      { key: 'title', label: 'Notice', sort: true, render: (r) => h('div', {}, h('strong', {}, r.title), h('p', { class: 'small muted g5-clamp' }, r.body)) },
      { key: 'severity', label: 'Seriousness', sort: true, render: (r) => statusPill(r.severity === 'info' ? 'info' : r.severity === 'resolved' ? 'resolved' : r.severity, severityWords(r.severity)) },
      { key: 'status', label: 'State', sort: true, render: (r) => statusPill(r.status, NOTICE_STATE[r.status]) },
      { key: 'created_at', label: 'Written', sort: true, render: (r) => h('div', {}, whenBoth(r.created_at), personCell(r.created_by)) },
      {
        key: 'id',
        label: 'Actions',
        render: (r) => {
          if (r.status === 'draft') {
            const own = r.created_by === me;
            return own ? h('span', { class: 'small muted' }, 'Waiting for a different administrator to publish') : rowActions(button({ label: 'Publish', size: 'sm', variant: 'primary', onClick: () => publishNotice(r, reload) }));
          }
          if (r.status === 'published') return rowActions(button({ label: 'Withdraw', size: 'sm', variant: 'danger', onClick: () => withdrawNotice(r, reload) }));
          return null;
        },
      },
    ],
  });
}

function nowShowing(ctx) {
  return panelHost(ctx, {
    every: 60000,
    load: () => api.get('/v1/status', { signal: ctx.signal, quiet: true }),
    render: (s) =>
      card({
        title: 'What people see right now',
        subtitle: 'The public status page, read as an anonymous visitor would.',
        tone: s.level === 'operational' ? 'ok' : s.level === 'outage' ? 'bad' : 'warn',
        body: h(
          'div',
          { class: 'stack' },
          h('p', {}, h('strong', {}, s.level === 'operational' ? 'Everything is working.' : s.level === 'outage' ? 'The service is down.' : 'Some things are limited.'), s.blocksNewSessions ? ' New exam sessions cannot start.' : ''),
          (s.degradedDependencies || []).length ? h('p', {}, `Slow or failing behind the scenes: ${s.degradedDependencies.join(', ')}.`) : null,
          (s.notices || []).length ? h('ul', { class: 'g5-plain-list' }, s.notices.map((n) => h('li', {}, h('strong', {}, n.title), ` (${severityWords(n.severity)})`))) : h('p', { class: 'muted' }, 'No notice is showing.'),
        ),
      }),
  });
}

function scheduleWindow(reload) {
  const fields = [
    { name: 'title', label: 'What is happening', type: 'text', required: true, maxLength: 120, span: 2 },
    { name: 'kind', label: 'Kind', type: 'radio', required: true, span: 2, options: [{ value: 'planned', label: 'Planned', hint: 'Must start at least an hour from now.' }, { value: 'emergency', label: 'Emergency', hint: 'Starts now or soon. Use it when you cannot wait an hour.' }] },
    { name: 'startsAt', label: 'Starts', type: 'datetime-local', required: true },
    { name: 'endsAt', label: 'Ends', type: 'datetime-local', required: true, hint: 'At most seven days after the start.' },
    ...EFFECTS.map((e) => ({ name: `fx_${e.value}`, label: e.label, type: 'checkbox', required: false })),
  ];
  return dialogForm({
    title: 'Schedule maintenance',
    description: 'Tick everything that will not work during the window. People are told on the status page, and new sessions are refused if you tick that.',
    submitLabel: 'Schedule it',
    size: 'lg',
    columns: 2,
    initial: { kind: 'planned' },
    fields,
    onSubmit: async (v) => {
      const effects = EFFECTS.filter((e) => v[`fx_${e.value}`]).map((e) => e.value);
      if (!effects.length) throw new Error('Tick at least one thing that will not work.');
      const a = Date.parse(v.startsAt);
      const b = Date.parse(v.endsAt);
      if (b <= a) throw new Error('The end must be after the start.');
      if (b - a > 7 * 86400000) throw new Error('A window cannot be longer than seven days.');
      if (v.kind === 'planned' && a < Date.now() + 3600000) throw new Error('Planned maintenance must start at least an hour from now. Choose emergency if it cannot wait.');
      await api.post(`${B6}/maintenance`, { title: v.title, kind: v.kind, startsAt: new Date(a).toISOString(), endsAt: new Date(b).toISOString(), effects });
      toast('Scheduled.');
      await reload();
    },
  });
}

function completeWindow(w, reload) {
  return dialogForm({
    title: 'Mark this work as done',
    description: w.title,
    submitLabel: 'Mark as done',
    size: 'sm',
    fields: [{ name: 'note', label: 'What was done', type: 'textarea', rows: 3, required: true, minLength: 5, maxLength: 300 }],
    onSubmit: async (v) => {
      await api.post(`${B6}/maintenance/${w.id}/complete`, { note: v.note });
      toast('Marked as done.');
      await reload();
    },
  });
}

function cancelWindow(w, reload) {
  return confirmThen({ title: 'Cancel this window?', consequence: 'Only windows that have not started can be cancelled. The status page stops announcing it.', confirmLabel: 'Cancel the window', danger: true }, () => perform('cancel_maintenance', () => api.post(`${B6}/maintenance/${w.id}/cancel`, {}), { success: 'Cancelled.', reload }));
}

function windowsTable(rows, reload) {
  return table({
    caption: 'Maintenance windows',
    pageSize: 10,
    initialSort: { key: 'starts_at', dir: 'desc' },
    empty: { title: 'No maintenance is scheduled', message: 'Schedule a window before you do work that people will notice.' },
    rows,
    columns: [
      { key: 'title', label: 'Work', sort: true, render: (r) => h('div', {}, h('strong', {}, r.title), h('p', { class: 'small muted' }, r.kind === 'emergency' ? 'Emergency' : 'Planned')) },
      { key: 'effects', label: 'Not working', render: (r) => h('ul', { class: 'g5-plain-list' }, (r.effects || []).map((e) => h('li', {}, effectWords(e)))) },
      { key: 'starts_at', label: 'From', sort: true, render: (r) => whenBoth(r.starts_at) },
      { key: 'ends_at', label: 'Until', render: (r) => whenBoth(r.ends_at) },
      { key: 'status', label: 'State', sort: true, render: (r) => statusPill(r.status, fmt.words(r.status)) },
      {
        key: 'id',
        label: 'Actions',
        render: (r) => {
          if (r.status === 'scheduled') return rowActions(button({ label: 'Cancel', size: 'sm', onClick: () => cancelWindow(r, reload) }), button({ label: 'Mark as done', size: 'sm', onClick: () => completeWindow(r, reload) }));
          if (r.status === 'active') return rowActions(button({ label: 'Mark as done', size: 'sm', variant: 'primary', onClick: () => completeWindow(r, reload) }));
          return r.completed_note ? h('span', { class: 'small muted' }, r.completed_note) : null;
        },
      },
    ],
  });
}

route('/admin/security/notices', {
  replaces: true,
  title: 'Notices and maintenance',
  roles: ADMIN,
  code: 'FE-SEC-007',
  nav: { group: 'Security', label: 'Notices and maintenance', icon: 'bell', order: 7, groupOrder: 7 },
  render(ctx) {
    const notices = panelHost(ctx, { every: 45000, load: () => api.get(`${B6}/notices`, { signal: ctx.signal, quiet: true }), render: (d) => noticesTable(d.notices || [], () => notices.reload()) });
    const windows = panelHost(ctx, { every: 45000, load: () => api.get(`${B6}/maintenance`, { signal: ctx.signal, quiet: true }), render: (d) => windowsTable(d.windows || [], () => windows.reload()) });
    const live = nowShowing(ctx);
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Notices and maintenance', lede: 'What candidates and staff are told about outages, and the planned work that causes them.' }),
      live,
      tabs({
        label: 'Notices and maintenance',
        tabs: [
          { id: 'notices', label: 'Notices', render: () => h('div', { class: 'stack stack-5' }, h('div', { class: 'cluster' }, button({ label: 'Write a notice', variant: 'primary', icon: 'edit', onClick: () => writeNotice(() => notices.reload()) })), notices) },
          { id: 'maintenance', label: 'Planned work', render: () => h('div', { class: 'stack stack-5' }, h('div', { class: 'cluster' }, button({ label: 'Schedule maintenance', variant: 'primary', icon: 'calendar', onClick: () => scheduleWindow(() => windows.reload()) })), windows) },
        ],
      }),
    );
  },
});

export { kv, refCell, when, banner };
