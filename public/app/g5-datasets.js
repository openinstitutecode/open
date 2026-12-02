// MEASUR Proctoring frontend, Batch G5: training data and model health (FE-SEC-009 replaced).
// The generated "Register a dataset" form left out the sensitivity the service requires and took the purpose as free text where
// the service accepts four. The page also had no way to set a drift baseline or check for drift, although both have routes.
import { route, auth } from './g1-core.js';
import { pageHead, card, tabs, table, kv, drawer } from './g1-ui.js';
import {
  h,
  api,
  fmt,
  B6,
  ADMIN,
  button,
  banner,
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


/* ───────────── wording ───────────── */
const PURPOSES = [
  { value: 'model_training', label: 'Training a model' },
  { value: 'model_evaluation', label: 'Testing a model' },
  { value: 'fairness_evaluation', label: 'Testing a model for fairness' },
  { value: 'threshold_calibration', label: 'Setting alert thresholds' },
];
const purposeWords = (v) => (PURPOSES.find((p) => p.value === v) || { label: fmt.words(v) }).label;

const SENSITIVITY = [
  { value: 'synthetic', label: 'Made-up data', hint: 'Invented, not from real people. Anyone allowed to use datasets can open it without a grant.' },
  { value: 'internal', label: 'Internal', hint: 'Real but not about candidates. A grant is needed, up to a year.' },
  { value: 'restricted', label: 'From real candidates', hint: 'Needs a grant approved by someone else, for at most 90 days.' },
];
const sensitivityWords = (v) => (SENSITIVITY.find((s) => s.value === v) || { label: fmt.words(v) }).label;
const sensitivityTone = { synthetic: 'ok', internal: 'warn', restricted: 'bad' };

const ACCESS_REASON = {
  synthetic: 'Made-up data needs no grant',
  grant: 'A grant was in force',
  no_active_grant: 'Nobody had granted access',
  unknown_or_retired: 'The dataset does not exist or was retired',
};

/* ───────────── datasets ───────────── */
function registerDataset(reload) {
  return dialogForm({
    title: 'Register a dataset',
    description: 'Every dataset used to build or test a model is written down first, with what it may be used for.',
    submitLabel: 'Register it',
    size: 'lg',
    initial: { owner: auth.userRef() || '' },
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, pattern: '^[a-z0-9._-]{3,80}$', patternMessage: 'Use 3 to 80 characters: a to z, 0 to 9, dot, dash, underscore.', hint: 'It cannot be changed, and no two datasets can share a name.' },
      { name: 'sensitivity', label: 'Where the data comes from', type: 'radio', required: true, options: SENSITIVITY },
      { name: 'purpose', label: 'The one thing it may be used for', type: 'select', required: true, options: PURPOSES },
      { name: 'owner', label: 'Who owns it', type: 'text', required: false, maxLength: 80, hint: 'Leave blank to use your own reference.' },
    ],
    onSubmit: async (v) => {
      await api.post(`${B6}/datasets`, { name: v.name, sensitivity: v.sensitivity, purpose: v.purpose, owner: v.owner || undefined });
      toast('Registered.');
      await reload();
    },
  });
}

function showGrant(dataset, grant) {
  return dialogForm({
    title: 'Access granted',
    description: `Until ${fmt.dateTime(grant.expiresAt)}.`,
    submitLabel: 'Done',
    size: 'sm',
    intro: h(
      'div',
      { class: 'stack' },
      banner({ kind: 'info', title: 'Keep the grant reference', body: 'Grants cannot be listed afterwards. You need this reference to take the access away early.', live: false }),
      kv([['Dataset', dataset.name], ['Grant reference', refCell(grant.id, { label: 'Copy grant reference' })]]),
    ),
    fields: [],
    onSubmit: async () => true,
  });
}

function giveAccess(dataset, reload) {
  const restricted = dataset.sensitivity === 'restricted';
  return dialogForm({
    title: `Give access to ${dataset.name}`,
    description: `Only for ${purposeWords(dataset.purpose).toLowerCase()}. ${restricted ? 'At most 90 days.' : 'At most a year.'}`,
    submitLabel: 'Grant access',
    fields: [
      { name: 'grantee', label: 'Who (their staff reference)', type: 'text', required: true, pattern: '^\\S+$', patternMessage: 'A reference has no spaces.', hint: 'It cannot be you.' },
      { name: 'days', label: 'Days it lasts', type: 'number', min: 1, max: restricted ? 90 : 365, value: 30, required: true },
    ],
    onSubmit: async (v) => {
      if (v.grantee === auth.userRef()) throw new Error('You cannot give yourself access. Ask a different administrator.');
      const out = await api.post(`${B6}/datasets/${dataset.id}/grants`, { grantee: v.grantee, purpose: dataset.purpose, days: Number(v.days) });
      await reload();
      setTimeout(() => showGrant(dataset, out), 0);
    },
  });
}

function revokeGrant(reload) {
  return dialogForm({
    title: 'Take access away',
    description: 'Paste the grant reference you were shown when access was given.',
    submitLabel: 'Take it away',
    danger: true,
    size: 'sm',
    fields: [{ name: 'id', label: 'Grant reference', type: 'text', required: true, pattern: '^\\S+$', patternMessage: 'A reference has no spaces.' }],
    onSubmit: async (v) => {
      await api.post(`${B6}/dataset-grants/${encodeURIComponent(v.id.trim())}/revoke`, {});
      toast('Access taken away.');
      await reload();
    },
  });
}

async function showAccessLog(dataset) {
  let rows;
  try {
    rows = (await api.get(`${B6}/datasets/${dataset.id}/access-log`, { quiet: true })).log || [];
  } catch (e) {
    toastError(e);
    return;
  }
  const allowed = rows.filter((r) => Number(r.allowed)).length;
  drawer({
    title: `Who opened ${dataset.name}`,
    description: 'Every attempt, allowed or refused. The most recent 200.',
    size: 'lg',
    body: h(
      'div',
      { class: 'stack stack-5' },
      figures([{ label: 'Attempts', value: rows.length }, { label: 'Allowed', value: allowed }, { label: 'Refused', value: rows.length - allowed, tone: rows.length - allowed ? 'warn' : '' }]),
      table({
        caption: `Access to ${dataset.name}`,
        pageSize: 15,
        exportName: `dataset-access-${dataset.name}`,
        initialSort: { key: 'at', dir: 'desc' },
        empty: { title: 'Nobody has opened it yet' },
        rows: rows.map((r) => ({ ...r, allowed: Boolean(Number(r.allowed)) })),
        columns: [
          { key: 'at', label: 'When', sort: true, render: (r) => whenBoth(r.at) },
          { key: 'actor', label: 'Who', render: (r) => personCell(r.actor) },
          { key: 'action', label: 'What they tried', render: (r) => fmt.words(r.action) },
          { key: 'allowed', label: 'Result', sort: true, render: (r) => statusPill(r.allowed ? 'approved' : 'denied', r.allowed ? 'Allowed' : 'Refused') },
          { key: 'reason', label: 'Because', render: (r) => ACCESS_REASON[r.reason] || fmt.words(r.reason) },
        ],
      }),
    ),
  });
}

function datasetsTab(ctx) {
  const host = panelHost(ctx, {
    load: () => api.get(`${B6}/datasets`, { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const rows = d.datasets || [];
      const reload = () => host.reload();
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Registered datasets', value: rows.length },
          { label: 'From real candidates', value: rows.filter((r) => r.sensitivity === 'restricted').length, tone: rows.some((r) => r.sensitivity === 'restricted') ? 'warn' : '' },
        ]),
        table({
          caption: 'Registered datasets',
          pageSize: 15,
          filter: rows.length > 8 ? { placeholder: 'Filter by name or owner', keys: ['name', 'owner'] } : null,
          initialSort: { key: 'name', dir: 'asc' },
          empty: { title: 'No dataset is registered', message: 'Register a dataset before anyone uses it to build or test a model.' },
          rows,
          columns: [
            { key: 'name', label: 'Dataset', sort: true, render: (r) => h('div', {}, h('strong', {}, r.name), h('p', { class: 'small muted' }, purposeWords(r.purpose))) },
            { key: 'sensitivity', label: 'Where it comes from', sort: true, render: (r) => statusPill(sensitivityTone[r.sensitivity] === 'ok' ? 'active' : sensitivityTone[r.sensitivity] === 'warn' ? 'warning' : 'failed', sensitivityWords(r.sensitivity)) },
            { key: 'owner', label: 'Owner', sort: true, render: (r) => personCell(r.owner) },
            { key: 'status', label: 'State', render: (r) => statusPill(r.status === 'active' ? 'active' : 'ended', r.status === 'active' ? 'In use' : 'Retired') },
            {
              key: 'id',
              label: 'Actions',
              render: (r) => rowActions(r.status === 'active' && r.sensitivity !== 'synthetic' ? button({ label: 'Give access', size: 'sm', variant: 'primary', onClick: () => giveAccess(r, reload) }) : null, button({ label: 'Who opened it', size: 'sm', onClick: () => showAccessLog(r) })),
            },
          ],
        }),
      );
    },
  });
  return h(
    'div',
    { class: 'stack stack-5' },
    h('div', { class: 'cluster' }, button({ label: 'Register a dataset', variant: 'primary', icon: 'plus', onClick: () => registerDataset(() => host.reload()) }), button({ label: 'Take access away', onClick: () => revokeGrant(() => host.reload()) })),
    whatThisIs('Data from real candidates can only be opened with a grant from someone else, for a stated purpose and a limited time. Every attempt, allowed or refused, is written down. The service does not list grants, so keep the reference when you give one.'),
    host,
  );
}

/* ───────────── model health ───────────── */
const WINDOWS = [
  { value: '900000', label: 'Last 15 minutes' },
  { value: '3600000', label: 'Last hour' },
  { value: '86400000', label: 'Last 24 hours' },
];
const msWords = (v) => (v === null || v === undefined ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);

function modelsTable(models) {
  return table({
    caption: 'How each model is doing',
    pageSize: 15,
    initialSort: { key: 'calls', dir: 'desc' },
    empty: { title: 'No model has been used in this period', message: 'Each AI check the service runs is timed and counted here.' },
    rows: models,
    columns: [
      { key: 'model', label: 'Model', sort: true, render: (r) => h('strong', {}, r.model) },
      { key: 'calls', label: 'Calls', num: true, sort: true, render: (r) => fmt.number(r.calls) },
      { key: 'failureRate', label: 'Failed', num: true, sort: true, render: (r) => (r.failed ? statusPill(r.failureRate > 10 ? 'failed' : 'warning', `${r.failureRate}%`) : '0%') },
      { key: 'p50', label: 'Typical time', num: true, render: (r) => msWords(r.latencyMs?.p50) },
      { key: 'p95', label: 'Slowest 1 in 20', num: true, sort: (r) => r.latencyMs?.p95 ?? 0, render: (r) => msWords(r.latencyMs?.p95) },
      { key: 'topErrors', label: 'Most common errors', render: (r) => ((r.topErrors || []).length ? h('ul', { class: 'g5-plain-list' }, r.topErrors.map((e) => h('li', {}, `${e.error} (${e.count})`))) : h('span', { class: 'faint' }, 'None')) },
    ],
  });
}

function resourceCard(r) {
  if (!r) return card({ title: 'This server', body: h('p', { class: 'muted' }, 'No sample has been taken yet.') });
  const level = r.level || 'ok';
  return card({
    title: 'This server',
    subtitle: r.at ? `Sampled ${fmt.relative(r.at)}` : '',
    tone: level === 'critical' ? 'bad' : level === 'high' ? 'warn' : 'ok',
    body: h(
      'div',
      { class: 'stack' },
      banner({ kind: level === 'critical' ? 'bad' : level === 'high' ? 'warn' : 'ok', title: level === 'critical' ? 'Resources are critically low' : level === 'high' ? 'Resources are under strain' : 'Resources are fine', live: false }),
      kv([
        ['Processor busy', r.cpuPct === null || r.cpuPct === undefined ? '—' : `${r.cpuPct}%`],
        ['Load against cores', `${Number(r.load1).toFixed(2)} on ${r.cores} cores`],
        ['Memory in use', `${r.heapUsedMb} MB of ${r.heapLimitMb} MB`],
        ['Slowest 1 in 100 pauses', msWords(r.eventLoopLagP99Ms)],
        ...(r.gpu || []).map((g, i) => [`Graphics card ${i + 1}`, `${g.memUsedMb} MB of ${g.memTotalMb} MB`]),
      ]),
    ),
  });
}

function healthTab(ctx) {
  const state = { sinceMs: '900000' };
  const host = panelHost(ctx, {
    every: 30000,
    load: async () => {
      const [mon, inf] = await Promise.all([api.get(`${B6}/ai/monitoring`, { signal: ctx.signal, quiet: true }), api.get(`${B6}/ai/inference?sinceMs=${state.sinceMs}`, { signal: ctx.signal, quiet: true })]);
      return { mon, inf };
    },
    render: ({ mon, inf }) => {
      const alerts = mon.alerts || [];
      const q = mon.queue || {};
      return h(
        'div',
        { class: 'stack stack-5' },
        alerts.length
          ? banner({
              kind: 'bad',
              title: `${alerts.length} thing${alerts.length === 1 ? '' : 's'} need attention`,
              body: h('ul', { class: 'g5-plain-list' }, alerts.map((a) => h('li', {}, a.kind === 'inference_slo_breach' ? `${a.model} is failing ${a.failureRate}% of the time, and its slowest checks take ${msWords(a.p95)}.` : a.kind === 'circuit_open' ? `The ${fmt.words(a.detector).toLowerCase()} check has been switched off because it kept failing.` : a.kind === 'host_resources_critical' ? 'The server is critically short of resources.' : fmt.words(a.kind)))),
              live: false,
            })
          : banner({ kind: 'ok', title: 'Nothing needs attention', live: false }),
        banner({ kind: 'info', title: 'Advisory only', body: 'These figures never switch a check on or off. They tell you what to look at.', live: false }),
        figures(Object.keys(q).length ? Object.entries(q).map(([k, v]) => ({ label: `Jobs ${fmt.words(k).toLowerCase()}`, value: v, tone: k === 'failed' && v ? 'warn' : '' })) : [{ label: 'Jobs in the queue', value: 0 }]),
        h('div', { class: 'g5-two-col' }, resourceCard(mon.resources), card({ title: 'Checks switched off', body: (mon.circuitsOpen || []).length ? h('ul', { class: 'g5-plain-list' }, mon.circuitsOpen.map((c) => h('li', {}, fmt.words(c)))) : h('p', { class: 'muted' }, 'None. Every check is running.') })),
        modelsTable(inf.models || []),
      );
    },
  });
  const pick = h('select', { class: 'select', 'aria-label': 'Period', onChange: (e) => { state.sinceMs = e.target.value; host.reload(); } }, WINDOWS.map((w) => h('option', { value: w.value, selected: w.value === state.sinceMs }, w.label)));
  return h('div', { class: 'stack stack-5' }, h('label', { class: 'field g5-narrow' }, h('span', { class: 'field-label' }, 'Period for the model table'), pick), host);
}

/* ───────────── drift ───────────── */
const DRIFT = {
  stable: { label: 'Stable', tone: 'active', text: 'Its answers look the way they did when the baseline was taken.' },
  watch: { label: 'Worth watching', tone: 'warning', text: 'Its answers have moved a little.' },
  drifted: { label: 'Has drifted', tone: 'failed', text: 'Its answers have changed a lot. It may need retesting.' },
  insufficient_data: { label: 'Not enough data', tone: 'pending', text: 'Too few results in the window to judge.' },
};

function setBaseline(models, reload) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return dialogForm({
    title: 'Set a baseline',
    description: 'Takes the model’s confidence scores over a period you trust as normal. Later checks compare against it. It replaces any earlier baseline for the same model.',
    submitLabel: 'Set the baseline',
    size: 'lg',
    initial: { fromIso: local(new Date(now.getTime() - 7 * 86400000)), toIso: local(now) },
    fields: [
      { name: 'model', label: 'Model', type: 'text', required: true, placeholder: 'name@version', hint: models.length ? `Models seen recently: ${models.join(', ')}` : 'Write it as name@version, the way the device reports it.' },
      { name: 'fromIso', label: 'Normal period starts', type: 'datetime-local', required: true },
      { name: 'toIso', label: 'Normal period ends', type: 'datetime-local', required: true, hint: 'At least 50 recorded scores must fall inside this period.' },
    ],
    onSubmit: async (v) => {
      if (Date.parse(v.toIso) <= Date.parse(v.fromIso)) throw new Error('The period must end after it starts.');
      const out = await api.post(`${B6}/ai/drift/baseline`, { model: v.model.trim(), feature: 'confidence', fromIso: new Date(v.fromIso).toISOString(), toIso: new Date(v.toIso).toISOString() });
      toast(`Baseline set from ${fmt.number(out.n)} scores.`);
      await reload(v.model.trim());
    },
  });
}

function driftTab(ctx) {
  const state = { model: '' };
  const resultHost = h('div', {});
  const historyHost = panelHost(ctx, {
    load: async () => (state.model ? api.get(`${B6}/ai/drift/${encodeURIComponent(state.model)}`, { signal: ctx.signal, quiet: true }) : { history: null }),
    render: (d) =>
      d.history === null
        ? h('p', { class: 'muted' }, 'Choose a model to see its history.')
        : table({
            caption: `Drift checks for ${state.model}`,
            pageSize: 10,
            initialSort: { key: 'at', dir: 'desc' },
            empty: { title: 'No check has been run for this model', message: 'Set a baseline, then check for drift.' },
            rows: d.history,
            columns: [
              { key: 'at', label: 'When', sort: true, render: (r) => whenBoth(r.at) },
              { key: 'status', label: 'Result', sort: true, render: (r) => statusPill(DRIFT[r.status]?.tone || 'pending', DRIFT[r.status]?.label || fmt.words(r.status)) },
              { key: 'psi', label: 'How far it moved', num: true, sort: true, render: (r) => (r.psi === null || r.psi === undefined ? '—' : Number(r.psi).toFixed(3)) },
              { key: 'n', label: 'Scores compared', num: true, render: (r) => fmt.number(r.n) },
            ],
          }),
  });
  const modelInput = h('input', { class: 'input', type: 'text', 'aria-label': 'Model', placeholder: 'name@version', onChange: (e) => { state.model = e.target.value.trim(); resultHost.replaceChildren(); historyHost.reload(); } });
  const modelsSeen = [];
  api.get(`${B6}/ai/inference?sinceMs=604800000`, { quiet: true }).then((d) => modelsSeen.push(...(d.models || []).map((m) => m.model))).catch(() => {});
  const runCheck = async () => {
    if (!state.model) {
      toast('Enter the model first.', { kind: 'warn' });
      return;
    }
    try {
      const out = await api.post(`${B6}/ai/drift/check`, { model: state.model, feature: 'confidence' });
      const s = DRIFT[out.status] || { label: fmt.words(out.status), text: '', tone: 'pending' };
      resultHost.replaceChildren(
        banner({
          kind: out.status === 'stable' ? 'ok' : out.status === 'drifted' ? 'bad' : 'warn',
          title: `${state.model}: ${s.label}`,
          body: out.status === 'insufficient_data' ? `Only ${out.n} scores in the last week, and ${out.needed} are needed.` : `${s.text} Movement ${Number(out.psi).toFixed(3)}, from ${fmt.number(out.n)} scores. Under 0.10 is stable, 0.10 to 0.25 is worth watching, above 0.25 has drifted.`,
          live: false,
        }),
      );
      await historyHost.reload();
    } catch (e) {
      toastError(e);
    }
  };
  return h(
    'div',
    { class: 'stack stack-5' },
    whatThisIs('Drift compares how confident a model is now, over the last seven days, with a baseline you chose as normal. A model that has drifted may need to be tested again before you rely on it. A drifted result raises an operations alert.'),
    h('label', { class: 'field g5-narrow' }, h('span', { class: 'field-label' }, 'Model'), modelInput),
    h('div', { class: 'cluster' }, button({ label: 'Check for drift now', variant: 'primary', onClick: runCheck }), button({ label: 'Set a baseline', onClick: () => setBaseline(modelsSeen, async (m) => { state.model = m; modelInput.value = m; await historyHost.reload(); }) })),
    resultHost,
    historyHost,
  );
}

route('/admin/security/datasets', {
  replaces: true,
  title: 'Training data',
  roles: ADMIN,
  code: 'FE-SEC-009',
  nav: { group: 'Security', label: 'Training data and models', icon: 'database', order: 9, groupOrder: 7 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Training data and models', lede: 'Who may use data to build or test models, every time they did, and whether the models are still behaving.' }),
      tabs({
        label: 'Training data',
        tabs: [
          { id: 'datasets', label: 'Datasets', render: () => datasetsTab(ctx) },
          { id: 'health', label: 'Model health', render: () => healthTab(ctx) },
          { id: 'drift', label: 'Drift', render: () => driftTab(ctx) },
        ],
      }),
    );
  },
});

export { when, confirmThen, perform };
