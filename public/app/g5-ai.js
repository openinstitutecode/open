// MEASUR Proctoring frontend, Batch G5: AI models, kill switches and thresholds, on a new page beside the generated AI controls
// page (FE-OPS-010), which keeps the analytics it already shows. This page carries the actions that were awkward or wrong there:
// registering a model with its fingerprint and provenance, approving it as a different person, deploying it to a workflow and
// rolling back, switching an ability off (the generated form accepted reasons under ten characters, which the service refuses),
// and proposing and approving a threshold, which had no screen.
import { route, auth } from './g1-core.js';
import { pageHead, card, tabs, table, kv, drawer, timeline } from './g1-ui.js';
import {
  h,
  api,
  fmt,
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


const A = '/v1/admin';

/* ───────────── models ───────────── */
const MODEL_STATE = {
  registered: { label: 'Waiting for approval', tone: 'pending' },
  approved: { label: 'Approved, not in use', tone: 'info' },
  deployed: { label: 'In use', tone: 'active' },
  retired: { label: 'Retired', tone: 'ended' },
};
const modelPill = (s) => statusPill(MODEL_STATE[s]?.tone || 'pending', MODEL_STATE[s]?.label || fmt.words(s));
const modelName = (m) => `${m.name} ${m.version}`;

function registerModel(reload) {
  return dialogForm({
    title: 'Register a model',
    description: 'A model starts as registered and cannot serve anything until a different administrator approves it.',
    submitLabel: 'Register it',
    size: 'lg',
    fields: [
      { name: 'name', label: 'Model name', type: 'text', required: true, pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{1,60}$', patternMessage: 'Use letters, digits, dot, dash or underscore, 2 to 61 characters.' },
      { name: 'version', label: 'Version', type: 'text', required: true, pattern: '^[0-9A-Za-z._-]{1,30}$', patternMessage: 'Use letters, digits, dot, dash or underscore.', hint: 'The same name and version cannot be registered twice.' },
      { name: 'artifactSha256', label: 'Fingerprint of the model file (SHA-256)', type: 'text', required: true, pattern: '^[0-9a-f]{64}$', patternMessage: 'It is 64 characters, using 0 to 9 and a to f.', hint: 'The service uses it later to check the file it loads is the file you registered.' },
      { name: 'source', label: 'Where the model came from', type: 'text', required: true, maxLength: 200 },
      { name: 'trainingDataRef', label: 'What it was trained on', type: 'text', required: false, maxLength: 200, hint: 'A dataset name from the training data page.' },
      { name: 'evaluationRef', label: 'How it was tested', type: 'text', required: true, maxLength: 200, hint: 'A report or reference an approver can open.' },
    ],
    onSubmit: async (v) => {
      await api.post(`${A}/models`, { name: v.name, version: v.version, artifactSha256: v.artifactSha256.toLowerCase(), provenance: { source: v.source, trainingDataRef: v.trainingDataRef || undefined, evaluationRef: v.evaluationRef } });
      toast('Registered. It now needs approval from someone else.');
      await reload();
    },
  });
}

function decideModel(m, reload) {
  const mine = m.createdBy === auth.userRef();
  return dialogForm({
    title: `Decide on ${modelName(m)}`,
    submitLabel: 'Record the decision',
    size: 'lg',
    intro: h(
      'div',
      { class: 'stack' },
      mine ? banner({ kind: 'warn', title: 'You registered this model', body: 'You cannot approve it. A different administrator has to.', live: false }) : null,
      kv([['Came from', m.provenance.source || '—'], ['Trained on', m.provenance.trainingDataRef || '—'], ['Tested with', m.provenance.evaluationRef || '—'], ['File fingerprint', h('code', { class: 'g5-wrap' }, m.artifactSha256)], ['Registered by', personCell(m.createdBy)]]),
    ),
    fields: [
      { name: 'decision', label: 'Your decision', type: 'radio', required: true, options: [{ value: 'approve', label: 'Approve it', hint: 'It may then be deployed to a workflow.', disabled: mine }, { value: 'reject', label: 'Send it back', hint: 'It stays registered. The reason is kept.' }] },
      { name: 'reason', label: 'Why', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 300, hint: 'At least 10 characters.' },
    ],
    onSubmit: async (v) => {
      await api.post(`${A}/models/${m.id}/decision`, { approve: v.decision === 'approve', reason: v.reason });
      toast(v.decision === 'approve' ? 'Approved.' : 'Sent back.');
      await reload();
    },
  });
}

function deployModel(m, pins, reload) {
  return dialogForm({
    title: `Put ${modelName(m)} into use`,
    description: 'A workflow uses one model at a time. The model it uses now is remembered so you can roll back.',
    submitLabel: 'Deploy it',
    danger: true,
    fields: [
      { name: 'workflow', label: 'Which workflow', type: 'text', required: true, pattern: '^[a-z0-9._-]{3,60}$', patternMessage: 'Use 3 to 60 characters: a to z, 0 to 9, dot, dash, underscore.', hint: pins.length ? `Workflows with a model today: ${pins.map((p) => p.workflow).join(', ')}.` : 'No workflow has a model yet.' },
      { name: 'reason', label: 'Why now', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 300 },
    ],
    onSubmit: async (v) => {
      await api.post(`${A}/model-workflows/${encodeURIComponent(v.workflow)}/deploy`, { modelId: m.id, reason: v.reason });
      toast('Deployed.');
      await reload();
    },
  });
}

function rollbackWorkflow(pin, reload) {
  return dialogForm({
    title: `Roll back “${pin.workflow}”`,
    description: 'Puts the previous model back. The model in use now is retired and cannot be used again without a new approval.',
    submitLabel: 'Roll it back',
    danger: true,
    size: 'md',
    fields: [{ name: 'reason', label: 'Why', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 300 }],
    onSubmit: async (v) => {
      const out = await api.post(`${A}/model-workflows/${encodeURIComponent(pin.workflow)}/rollback`, { reason: v.reason });
      toast(`Rolled back. ${fmt.shortId(out.restoredModelId)} is serving again.`);
      await reload();
    },
  });
}

function modelsTab(ctx) {
  const host = panelHost(ctx, {
    every: 60000,
    load: async () => {
      const [models, pins] = await Promise.all([api.get(`${A}/models`, { signal: ctx.signal, quiet: true }), api.get(`${A}/model-pins`, { signal: ctx.signal, quiet: true })]);
      return { models: models.models || [], pins: pins.pins || [] };
    },
    render: ({ models, pins }) => {
      const reload = () => host.reload();
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Registered models', value: models.length },
          { label: 'Waiting for approval', value: models.filter((m) => m.status === 'registered').length, tone: models.some((m) => m.status === 'registered') ? 'warn' : '' },
          { label: 'In use', value: models.filter((m) => m.status === 'deployed').length },
        ]),
        card({
          title: 'Which model each workflow uses',
          body: table({
            caption: 'Models in use',
            pageSize: 15,
            empty: { title: 'No workflow has a model', message: 'Approve a model, then deploy it to a workflow.' },
            rows: pins,
            columns: [
              { key: 'workflow', label: 'Workflow', render: (r) => h('strong', {}, r.workflow) },
              { key: 'name', label: 'Model', render: (r) => `${r.name} ${r.version}` },
              { key: 'pinned_at', label: 'Since', render: (r) => whenBoth(r.pinned_at) },
              { key: 'pinned_by', label: 'By', render: (r) => personCell(r.pinned_by) },
              { key: 'x', label: 'Action', render: (r) => rowActions(button({ label: 'Roll back', size: 'sm', variant: 'danger', onClick: () => rollbackWorkflow(r, reload) })) },
            ],
          }),
        }),
        table({
          caption: 'Every registered model',
          pageSize: 15,
          exportName: 'models',
          filter: models.length > 8 ? { placeholder: 'Filter by name', keys: ['name', 'version'] } : null,
          initialSort: { key: 'createdAt', dir: 'desc' },
          empty: { title: 'No model is registered', message: 'Register one with its file fingerprint and where it came from.' },
          rows: models,
          columns: [
            { key: 'name', label: 'Model', sort: true, render: (r) => h('div', {}, h('strong', {}, modelName(r)), h('p', { class: 'small muted' }, r.provenance.source || '')) },
            { key: 'status', label: 'State', sort: true, render: (r) => modelPill(r.status) },
            { key: 'createdAt', label: 'Registered', sort: true, render: (r) => whenBoth(r.createdAt) },
            { key: 'createdBy', label: 'By', render: (r) => personCell(r.createdBy) },
            {
              key: 'id',
              label: 'Actions',
              render: (r) =>
                rowActions(
                  r.status === 'registered' ? button({ label: 'Decide', size: 'sm', variant: 'primary', onClick: () => decideModel(r, reload) }) : null,
                  r.status === 'approved' || r.status === 'deployed' ? button({ label: 'Deploy', size: 'sm', onClick: () => deployModel(r, pins, reload) }) : null,
                  button({ label: 'Fingerprint', size: 'sm', onClick: () => showFingerprint(r) }),
                ),
            },
          ],
        }),
      );
    },
  });
  return h(
    'div',
    { class: 'stack stack-5' },
    h('div', { class: 'cluster' }, button({ label: 'Register a model', variant: 'primary', icon: 'plus', onClick: () => registerModel(() => host.reload()) })),
    whatThisIs('Three steps, by different people: one registers a model, a different one approves it, and it is then deployed to a named workflow. The person who registered a model can never approve it.'),
    host,
  );
}

function showFingerprint(m) {
  drawer({ title: modelName(m), description: 'Where it came from.', body: kv([['Fingerprint', h('code', { class: 'g5-wrap' }, m.artifactSha256)], ['Source', m.provenance.source || '—'], ['Trained on', m.provenance.trainingDataRef || '—'], ['Tested with', m.provenance.evaluationRef || '—'], ['State', modelPill(m.status)], ['Reference', refCell(m.id, { label: 'Copy model reference' })]]) });
}

/* ───────────── kill switches ───────────── */
const KNOWN_CAPABILITIES = [
  { value: 'all', label: 'All AI help', hint: 'Every advisory AI feature. Candidates, evidence, timers and human invigilation carry on.' },
];

function setSwitch(row, disable, reload) {
  const name = row ? row.capability : null;
  return dialogForm({
    title: disable ? (name ? `Switch off “${name}”` : 'Switch off an AI ability') : `Switch “${name}” back on`,
    description: disable ? 'Only this ability stops. Nothing a candidate does is affected.' : 'It starts running again straight away.',
    submitLabel: disable ? 'Switch it off' : 'Switch it on',
    danger: disable,
    fields: [
      name ? { name: 'capability', label: 'Ability', type: 'text', required: true, disabled: true, value: name } : { name: 'capability', label: 'Ability', type: 'text', required: true, pattern: '^[a-z0-9_]{3,40}$', patternMessage: 'Use the detector name, in lower case with underscores, or “all”.', hint: 'The detector’s name, or “all” for every advisory AI feature.' },
      { name: 'reason', label: 'Why', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 300, hint: 'At least 10 characters. It is kept with the change.' },
    ],
    initial: name ? { capability: name } : {},
    onSubmit: async (v) => {
      const out = await perform('ai_kill_switch', () => api.put(`${A}/ai/kill-switches/${encodeURIComponent(v.capability || name)}`, { disabled: disable, reason: v.reason }), { success: disable ? 'Switched off.' : 'Switched on.' });
      if (out === undefined) throw new Error('Nothing was changed.');
      await reload();
    },
  });
}

function switchesTab(ctx) {
  const host = panelHost(ctx, {
    every: 30000,
    load: () => api.get(`${A}/ai/kill-switches`, { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const rows = d.switches || [];
      const off = rows.filter((r) => r.disabled);
      const reload = () => host.reload();
      return h(
        'div',
        { class: 'stack stack-5' },
        banner({ kind: off.length ? 'warn' : 'ok', title: off.length ? `${off.length} AI abilit${off.length === 1 ? 'y is' : 'ies are'} switched off` : 'Every AI ability is on', body: off.some((r) => r.capability === 'all') ? 'All advisory AI is off. Human invigilators see no AI flags.' : null, live: false }),
        table({
          caption: 'AI abilities that have been switched',
          pageSize: 20,
          empty: { title: 'No ability has ever been switched', message: 'An ability that is not listed is on.' },
          rows,
          columns: [
            { key: 'capability', label: 'Ability', render: (r) => h('strong', {}, fmt.words(r.capability)) },
            { key: 'disabled', label: 'State', render: (r) => (r.disabled ? statusPill('failed', 'Off') : statusPill('active', 'On')) },
            { key: 'reason', label: 'Last reason', render: (r) => h('span', { class: 'g5-clamp' }, r.reason || '—') },
            { key: 'changed_at', label: 'Changed', render: (r) => h('div', {}, whenBoth(r.changed_at), personCell(r.changed_by)) },
            { key: 'x', label: 'Action', render: (r) => rowActions(button({ label: r.disabled ? 'Switch on' : 'Switch off', size: 'sm', variant: r.disabled ? 'primary' : 'danger', onClick: () => setSwitch(r, !r.disabled, reload) })) },
          ],
        }),
      );
    },
  });
  return h('div', { class: 'stack stack-5' }, h('div', { class: 'cluster' }, button({ label: 'Switch an ability off', variant: 'danger', icon: 'pause', onClick: () => setSwitch(null, true, () => host.reload()) })), whatThisIs(KNOWN_CAPABILITIES[0].hint), host);
}

/* ───────────── thresholds ───────────── */
const THRESHOLD_STATE = { proposed: { label: 'Waiting for approval', tone: 'pending' }, active: { label: 'In force', tone: 'active' }, superseded: { label: 'Replaced', tone: 'ended' }, rejected: { label: 'Rejected', tone: 'failed' } };

function proposeThreshold(rule, reload) {
  return dialogForm({
    title: 'Propose a threshold',
    description: 'A threshold is the confidence a detector must reach before it raises a flag. A new value only takes effect once a different administrator approves it.',
    submitLabel: 'Propose it',
    initial: { ruleRef: rule || '' },
    fields: [
      { name: 'ruleRef', label: 'Which rule', type: 'text', required: true, pattern: '^[A-Za-z0-9._:-]{3,80}$', patternMessage: 'Use 3 to 80 characters: letters, digits, dot, colon, dash, underscore.' },
      { name: 'value', label: 'New value', type: 'number', min: 0, max: 1, required: true, hint: 'A fraction from 0 to 1. Higher means fewer flags and more missed ones.' },
      { name: 'reason', label: 'Why', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 300 },
    ],
    onSubmit: async (v) => {
      const out = await api.post(`${A}/thresholds`, { ruleRef: v.ruleRef.trim(), value: Number(v.value), reason: v.reason });
      await reload(v.ruleRef.trim());
      setTimeout(() => showProposal(out), 0);
    },
  });
}

function showProposal(out) {
  return dialogForm({
    title: 'Proposed',
    description: `Version ${out.version} of ${out.ruleRef} is waiting.`,
    submitLabel: 'Done',
    size: 'sm',
    intro: h('div', { class: 'stack' }, banner({ kind: 'info', title: 'Give this reference to the approver', body: 'The history does not show it, so the approver needs it to decide.', live: false }), kv([['Proposal reference', refCell(out.id, { label: 'Copy proposal reference' })]])),
    fields: [],
    onSubmit: async () => true,
  });
}

function decideThreshold(reload) {
  return dialogForm({
    title: 'Decide on a proposed threshold',
    description: 'You must be a different person from the one who proposed it.',
    submitLabel: 'Record the decision',
    size: 'md',
    fields: [
      { name: 'id', label: 'Proposal reference', type: 'text', required: true, pattern: '^\\S+$', patternMessage: 'A reference has no spaces.' },
      { name: 'decision', label: 'Your decision', type: 'radio', required: true, options: [{ value: 'approve', label: 'Approve', hint: 'It becomes the value in force and replaces the current one.' }, { value: 'reject', label: 'Reject', hint: 'It never takes effect.' }] },
    ],
    onSubmit: async (v) => {
      await api.post(`${A}/thresholds/${encodeURIComponent(v.id.trim())}/decision`, { approve: v.decision === 'approve' });
      toast(v.decision === 'approve' ? 'Approved. It is now in force.' : 'Rejected.');
      await reload();
    },
  });
}

function thresholdsTab(ctx) {
  const state = { rule: '' };
  const result = panelHost(ctx, {
    load: async () => {
      if (!state.rule) return null;
      const [active, hist] = await Promise.all([api.get(`${A}/thresholds/${encodeURIComponent(state.rule)}/active`, { signal: ctx.signal, quiet: true }), api.get(`${A}/thresholds/${encodeURIComponent(state.rule)}/history`, { signal: ctx.signal, quiet: true })]);
      return { active, versions: hist.versions || [] };
    },
    render: (d) =>
      d === null
        ? h('p', { class: 'muted' }, 'Enter a rule to see its value in force and its history.')
        : h(
            'div',
            { class: 'stack stack-5' },
            figures([{ label: 'In force now', value: d.active.value === null || d.active.value === undefined ? 'Nothing approved' : String(d.active.value), hint: d.active.version ? `Version ${d.active.version}` : 'The built-in default applies' }, { label: 'Versions', value: d.versions.length }, { label: 'Waiting for approval', value: d.versions.filter((v) => v.status === 'proposed').length, tone: d.versions.some((v) => v.status === 'proposed') ? 'warn' : '' }]),
            table({
              caption: `Versions of ${state.rule}`,
              pageSize: 15,
              empty: { title: 'No version has been proposed for this rule' },
              rows: d.versions,
              columns: [
                { key: 'version', label: 'Version', num: true, render: (r) => String(r.version) },
                { key: 'value', label: 'Value', num: true, render: (r) => String(Number(r.value)) },
                { key: 'status', label: 'State', render: (r) => statusPill(THRESHOLD_STATE[r.status]?.tone || 'pending', THRESHOLD_STATE[r.status]?.label || fmt.words(r.status)) },
                { key: 'reason', label: 'Why', render: (r) => h('span', { class: 'g5-clamp' }, r.reason) },
                { key: 'proposed_by', label: 'Proposed by', render: (r) => personCell(r.proposed_by) },
                { key: 'approved_by', label: 'Decided by', render: (r) => personCell(r.approved_by) },
                { key: 'created_at', label: 'Proposed', render: (r) => whenBoth(r.created_at) },
              ],
            }),
          ),
  });
  const input = h('input', { class: 'input', type: 'text', 'aria-label': 'Rule', placeholder: 'Rule name', autocomplete: 'off' });
  const look = () => {
    state.rule = input.value.trim();
    result.reload();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') look();
  });
  return h(
    'div',
    { class: 'stack stack-5' },
    whatThisIs('Alert thresholds are versioned. A proposal never changes anything until someone other than the proposer approves it. The service can show the history of one rule at a time, so look a rule up by name.'),
    card({ title: 'Look up a rule', body: h('div', { class: 'cluster' }, input, button({ label: 'Show it', variant: 'primary', onClick: look })) }),
    h('div', { class: 'cluster' }, button({ label: 'Propose a threshold', icon: 'plus', onClick: () => proposeThreshold(state.rule, async (rule) => { state.rule = rule; input.value = rule; await result.reload(); }) }), button({ label: 'Decide on a proposal', onClick: () => decideThreshold(() => result.reload()) })),
    result,
  );
}

route('/admin/platform/ai-models', {
  title: 'AI models and thresholds',
  roles: ADMIN,
  code: 'FE-OPS-010',
  nav: { group: 'Platform', label: 'AI models and thresholds', icon: 'sliders', order: 11, groupOrder: 6 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'AI models and thresholds', lede: 'Which models are approved and in use, the switch that turns an AI ability off, and the confidence thresholds, each changed only with a second person.' }),
      tabs({
        label: 'AI',
        tabs: [
          { id: 'models', label: 'Models', render: () => modelsTab(ctx) },
          { id: 'switches', label: 'Kill switches', render: () => switchesTab(ctx) },
          { id: 'thresholds', label: 'Thresholds', render: () => thresholdsTab(ctx) },
        ],
      }),
    );
  },
});

export { when, confirmThen, timeline, toastError };
