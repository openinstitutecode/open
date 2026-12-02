// MEASUR Proctoring frontend, Batch G5: recovery plan and drills (FE-SEC-006 replaced).
// Objectives set against what the system can actually show, drills that are run and written up step by step, and the checklist
// to run after any restore. The generated page could start a drill but gave no way to record the steps the service insists on
// before a drill may be finished.
import { route } from './g1-core.js';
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


/* ───────────── wording ───────────── */
const KINDS = [
  { value: 'database_restore', label: 'Restore the database from a backup', automated: false },
  { value: 'evidence_restore', label: 'Restore evidence files from a backup', automated: true },
  { value: 'storage_failure', label: 'Lose the evidence storage', automated: true },
  { value: 'database_outage', label: 'Lose the database for a while', automated: true },
  { value: 'full_site', label: 'Move the whole service to another site', automated: false },
  { value: 'tabletop', label: 'Talk-through exercise (no systems touched)', automated: false },
];
const kindWords = (v) => (KINDS.find((k) => k.value === v) || { label: fmt.words(v) }).label;
const OUTCOME = { running: 'Under way', passed: 'Passed', partial: 'Partly passed', failed: 'Failed' };
const outcomeTone = { running: 'info', passed: 'passed', partial: 'warn', failed: 'failed' };

const minutesWords = (m) => {
  if (m === null || m === undefined) return '—';
  const n = Number(m);
  if (n < 60) return `${n} min`;
  const hours = n / 60;
  return n % 60 === 0 ? `${hours} h` : `${Math.floor(hours)} h ${Math.round(n % 60)} min`;
};

/* ───────────── objectives ───────────── */
function defineObjective(kind, current, reload) {
  const isRpo = kind === 'rpo';
  return dialogForm({
    title: isRpo ? 'Set the data loss objective' : 'Set the recovery time objective',
    description: isRpo ? 'How much recent work you can afford to lose if you have to restore from a backup.' : 'How long the service may be down before it must be back.',
    submitLabel: 'Record the objective',
    initial: { minutes: current?.minutes, scope: current?.scope || (isRpo ? 'evidence+database' : 'full-service') },
    fields: [
      { name: 'minutes', label: isRpo ? 'Most work you can lose (minutes)' : 'Longest outage you can accept (minutes)', type: 'number', min: isRpo ? 1 : 5, max: 10080, required: true, hint: `${isRpo ? '1' : '5'} to 10,080 minutes (a week).` },
      { name: 'scope', label: 'What it covers', type: 'text', required: true, maxLength: 60 },
      { name: 'rationale', label: 'Why this number', type: 'textarea', rows: 3, required: true, minLength: 20, maxLength: 300, hint: 'At least 20 characters. An auditor will read it.' },
    ],
    onSubmit: async (v) => {
      const out = await api.put(`${B6}/objectives/${kind}`, { minutes: Number(v.minutes), scope: v.scope, rationale: v.rationale });
      toast(`Recorded as version ${out.version}.`);
      await reload();
    },
  });
}

function objectiveCard(kind, objective, compliance, reload) {
  const isRpo = kind === 'rpo';
  const title = isRpo ? 'How much work we can lose' : 'How long we can be down';
  let verdict;
  if (!objective) verdict = banner({ kind: 'warn', title: 'No objective is set', body: 'Without a number there is nothing to test a drill or a backup against.', live: false });
  else if (isRpo) {
    verdict = compliance.defined
      ? banner({
          kind: compliance.met ? 'ok' : 'warn',
          title: compliance.met ? 'The newest verified backup is within the objective' : 'The objective is being missed',
          body: compliance.note || `The newest verified backup is ${minutesWords(compliance.newestVerifiedBackupAgeMinutes)} old, and the objective is ${minutesWords(compliance.objectiveMinutes)}.`,
          live: false,
        })
      : null;
  } else {
    verdict = compliance.defined
      ? banner({
          kind: compliance.demonstrated ? 'ok' : 'warn',
          title: compliance.demonstrated ? 'A drill has shown it can be met' : 'Not yet shown by a drill',
          body: compliance.note || `The latest passed drill (${kindWords(compliance.lastPassedDrill.kind).toLowerCase()}) took ${minutesWords(compliance.lastPassedDrill.measuredMinutes)}, against an objective of ${minutesWords(compliance.objectiveMinutes)}.`,
          live: false,
        })
      : null;
  }
  return card({
    title,
    subtitle: isRpo ? 'Recovery point objective' : 'Recovery time objective',
    body: h(
      'div',
      { class: 'stack' },
      objective ? h('p', { class: 'g5-big' }, minutesWords(objective.minutes)) : null,
      objective ? kv([['Covers', objective.scope], ['Version', String(objective.version)], ['Why', objective.rationale], ['Set by', personCell(objective.setBy)], ['Set', whenBoth(objective.setAt)]]) : null,
      verdict,
      button({ label: objective ? 'Change the objective' : 'Set the objective', variant: objective ? 'secondary' : 'primary', onClick: () => defineObjective(kind, objective, reload) }),
    ),
  });
}

function objectivesTab(ctx) {
  const host = panelHost(ctx, {
    every: 120000,
    load: () => api.get(`${B6}/objectives`, { signal: ctx.signal, quiet: true }),
    render: (d) => h('div', { class: 'g5-two-col' }, objectiveCard('rpo', d.rpo, d.rpoCompliance || {}, () => host.reload()), objectiveCard('rto', d.rto, d.rtoCompliance || {}, () => host.reload())),
  });
  return h('div', { class: 'stack stack-5' }, whatThisIs('Changing an objective keeps the old one: every change is a new version with its reason, so you can show what was promised and when.'), host);
}

/* ───────────── drills ───────────── */
function runAutomated(reload) {
  const resultHost = h('div', {});
  return dialogForm({
    title: 'Run the automated drills',
    description: 'Each drill runs in an isolated copy, never against live data, and is written into the history with its measured time.',
    submitLabel: 'Run them',
    size: 'lg',
    intro: resultHost,
    initial: { storage_failure: true, database_outage: true, evidence_restore: true },
    fields: KINDS.filter((k) => k.automated).map((k) => ({ name: k.value, label: k.label, type: 'checkbox', required: false })),
    onSubmit: async (v) => {
      const which = KINDS.filter((k) => k.automated && v[k.value]).map((k) => k.value);
      if (!which.length) throw new Error('Tick at least one drill.');
      const out = await api.post(`${B6}/recovery/drills/run`, { which });
      toast(out.allPassed ? 'Every drill passed.' : 'Some drills did not pass. See the history.', { kind: out.allPassed ? 'ok' : 'warn' });
      await reload();
    },
  });
}

function startManual(reload, openRunner) {
  return dialogForm({
    title: 'Start a drill you will run by hand',
    description: 'Use this for drills that need real infrastructure, or for a talk-through. You record each step as you go and finish it when you are done.',
    submitLabel: 'Start the drill',
    fields: [
      { name: 'kind', label: 'What kind of drill', type: 'select', required: true, options: KINDS.map((k) => ({ value: k.value, label: k.label })) },
      { name: 'scenario', label: 'The scenario', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 300, hint: 'What you are pretending has happened.' },
    ],
    onSubmit: async (v) => {
      const out = await api.post(`${B6}/recovery/drills`, { kind: v.kind, scenario: v.scenario });
      toast('Drill started. The clock is running.');
      await reload();
      if (out?.id) setTimeout(() => openRunner(out.id), 0);
    },
  });
}

function recordStep(drill, reload) {
  return dialogForm({
    title: 'Record a step',
    description: kindWords(drill.kind),
    submitLabel: 'Record the step',
    size: 'md',
    fields: [
      { name: 'name', label: 'What you did', type: 'text', required: true, maxLength: 80 },
      { name: 'ok', label: 'How it went', type: 'radio', required: true, options: [{ value: 'yes', label: 'It worked' }, { value: 'no', label: 'It did not work' }] },
      { name: 'note', label: 'What you saw', type: 'textarea', rows: 3, required: false, maxLength: 200 },
    ],
    onSubmit: async (v) => {
      await api.post(`${B6}/recovery/drills/${drill.id}/steps`, { name: v.name, ok: v.ok === 'yes', note: v.note || '' });
      toast('Recorded.');
      await reload();
    },
  });
}

function finishDrill(drill, reload) {
  const objective = h('div', {});
  return dialogForm({
    title: 'Finish this drill',
    description: 'The time is taken from when you started. The outcome comes from your steps: all worked is a pass, some is partial, none is a fail.',
    submitLabel: 'Finish the drill',
    size: 'lg',
    intro: objective,
    fields: [
      { name: 'rpoMinutesMeasured', label: 'Work lost in the restore (minutes)', type: 'number', min: 0, required: false, hint: 'The age of the newest record you got back. Leave blank if the drill did not measure it.' },
      { name: 'correctiveActions', label: 'What needs fixing', type: 'textarea', rows: 4, required: false, hint: 'One per line. Failed steps and missed objectives are added for you.' },
    ],
    onSubmit: async (v) => {
      const actions = String(v.correctiveActions || '').split('\n').map((s) => s.trim()).filter(Boolean);
      const body = { correctiveActions: actions };
      if (v.rpoMinutesMeasured !== undefined && v.rpoMinutesMeasured !== '') body.rpoMinutesMeasured = Number(v.rpoMinutesMeasured);
      const out = await api.post(`${B6}/recovery/drills/${drill.id}/finish`, body);
      toast(`Finished: ${OUTCOME[out.outcome] || out.outcome}. It took ${minutesWords(out.measuredRtoMin)}.`, { kind: out.outcome === 'passed' ? 'ok' : 'warn' });
      await reload();
    },
  });
}

function stepsView(steps) {
  return steps.length
    ? timeline(steps.map((s) => ({ at: s.at, title: s.name, tone: s.ok ? 'ok' : 'bad', body: h('span', {}, s.ok ? 'Worked.' : 'Did not work.', s.note ? ` ${s.note}` : '') })))
    : h('p', { class: 'muted' }, 'No steps have been recorded yet.');
}

function drillDetail(drill) {
  return h(
    'div',
    { class: 'stack stack-5' },
    kv([
      ['Kind', kindWords(drill.kind)],
      ['Scenario', drill.scenario || '—'],
      ['Started', whenBoth(drill.started_at)],
      ['Ended', drill.ended_at ? whenBoth(drill.ended_at) : 'Still running'],
      ['Result', statusPill(outcomeTone[drill.outcome], OUTCOME[drill.outcome] || drill.outcome)],
      ['Time to recover', minutesWords(drill.measured_rto_min)],
      ['Work lost', minutesWords(drill.measured_rpo_min)],
      ['Run by', personCell(drill.run_by)],
    ]),
    h('h3', {}, 'Steps'),
    stepsView(drill.steps || []),
    (drill.corrective_actions || []).length ? h('div', {}, h('h3', {}, 'What needs fixing'), h('ul', { class: 'g5-plain-list' }, drill.corrective_actions.map((a) => h('li', {}, a)))) : null,
  );
}

/** The live runner for a drill that is still going: steps so far, a way to add one, and a way to finish. */
function openRunner(id, ctx, reloadList) {
  const body = h('div', {});
  const load = async () => {
    const d = await api.get(`${B6}/recovery/drills`, { quiet: true });
    const drill = (d.drills || []).find((x) => x.id === id);
    if (!drill) {
      body.replaceChildren(h('p', { class: 'muted' }, 'This drill is not in the history.'));
      return;
    }
    const refresh = async () => {
      await load();
      await reloadList();
    };
    body.replaceChildren(
      h(
        'div',
        { class: 'stack stack-5' },
        drillDetail(drill),
        drill.outcome === 'running'
          ? rowActions(button({ label: 'Record a step', variant: 'primary', onClick: () => recordStep(drill, refresh) }), button({ label: 'Finish the drill', onClick: () => finishDrill(drill, refresh), disabled: !(drill.steps || []).length, title: (drill.steps || []).length ? '' : 'Record at least one step first' }))
          : null,
      ),
    );
  };
  load().catch(toastError);
  return drawer({ title: 'Drill', size: 'lg', body });
}

function drillsTab(ctx) {
  const host = panelHost(ctx, {
    every: 60000,
    load: () => api.get(`${B6}/recovery/drills`, { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const rows = d.drills || [];
      const overdue = d.overdue?.kindsWithoutRecentPass || [];
      const reload = () => host.reload();
      return h(
        'div',
        { class: 'stack stack-5' },
        overdue.length
          ? banner({ kind: 'warn', title: 'Some drills are overdue', body: `No drill of these kinds has passed in the last ${d.overdue.maxAgeDays} days: ${overdue.map((k) => kindWords(k).toLowerCase()).join('; ')}.`, live: false })
          : banner({ kind: 'ok', title: 'Every kind of drill has passed recently', live: false }),
        figures([
          { label: 'Drills on record', value: rows.length },
          { label: 'Passed', value: rows.filter((r) => r.outcome === 'passed').length },
          { label: 'Need follow-up', value: rows.filter((r) => ['failed', 'partial'].includes(r.outcome)).length, tone: rows.some((r) => ['failed', 'partial'].includes(r.outcome)) ? 'warn' : '' },
          { label: 'Under way', value: rows.filter((r) => r.outcome === 'running').length },
        ]),
        table({
          caption: 'Recovery drill history',
          pageSize: 10,
          exportName: 'recovery-drills',
          filter: rows.length > 8 ? { placeholder: 'Filter by kind or scenario', keys: ['kind', 'scenario'] } : null,
          initialSort: { key: 'started_at', dir: 'desc' },
          empty: { title: 'No drill has been run', message: 'Run the automated drills, or start one you will do by hand.' },
          rows,
          columns: [
            { key: 'kind', label: 'Drill', sort: true, render: (r) => h('div', {}, h('strong', {}, kindWords(r.kind)), h('p', { class: 'small muted g5-clamp' }, r.scenario)) },
            { key: 'outcome', label: 'Result', sort: true, render: (r) => statusPill(outcomeTone[r.outcome], OUTCOME[r.outcome] || r.outcome) },
            { key: 'measured_rto_min', label: 'Took', num: true, sort: true, render: (r) => minutesWords(r.measured_rto_min) },
            { key: 'steps', label: 'Steps', num: true, render: (r) => `${(r.steps || []).filter((s) => s.ok).length} of ${(r.steps || []).length} worked` },
            { key: 'started_at', label: 'Started', sort: true, render: (r) => whenBoth(r.started_at) },
            { key: 'id', label: 'Open', render: (r) => rowActions(button({ label: r.outcome === 'running' ? 'Continue' : 'Details', size: 'sm', variant: r.outcome === 'running' ? 'primary' : 'secondary', onClick: () => openRunner(r.id, ctx, reload) })) },
          ],
        }),
      );
    },
  });
  return h(
    'div',
    { class: 'stack stack-5' },
    h('div', { class: 'cluster' }, button({ label: 'Run the automated drills', variant: 'primary', icon: 'play', onClick: () => runAutomated(() => host.reload()) }), button({ label: 'Start a drill by hand', icon: 'plus', onClick: () => startManual(() => host.reload(), (id) => openRunner(id, ctx, () => host.reload())) })),
    host,
  );
}

/* ───────────── after a restore ───────────── */
function postRecoveryTab() {
  const resultHost = h('div', {});
  const run = () =>
    dialogForm({
      title: 'Run the after-restore checklist',
      description: 'Seven checks, in order. Each runs on its own, so one failure does not hide the others.',
      submitLabel: 'Run the checklist',
      size: 'md',
      fields: [{ name: 'repair', label: 'Repair what can be repaired', type: 'checkbox', required: false, hint: 'Replays events that were never delivered. Leave it off to look first.' }],
      onSubmit: async (v) => {
        const out = await perform('post_recovery', () => api.post(`${B6}/recovery/post-recovery`, { repair: !!v.repair }, { quiet: true }));
        if (out === undefined) throw new Error('The checklist did not run.');
        resultHost.replaceChildren(
          card({
            title: out.ok ? 'Everything checked out' : 'Something needs attention',
            subtitle: `Run ${fmt.dateTime(Date.now())}`,
            tone: out.ok ? 'ok' : 'warn',
            body: h(
              'div',
              { class: 'stack' },
              (out.needsAttention || []).length ? h('ul', { class: 'g5-plain-list' }, out.needsAttention.map((n) => h('li', {}, n))) : null,
              table({
                caption: 'Checklist results',
                pageSize: 20,
                rows: out.steps || [],
                columns: [
                  { key: 'name', label: 'Check', render: (s) => fmt.words(s.name) },
                  { key: 'ok', label: 'Ran', render: (s) => (s.ok ? statusPill('passed', 'Ran') : statusPill('failed', 'Failed to run')) },
                  { key: 'error', label: 'Error', render: (s) => s.error || h('span', { class: 'faint' }, '—') },
                  { key: 'flag', label: 'Needs attention', render: (s) => ((out.needsAttention || []).includes(s.name) ? statusPill('warning', 'Yes') : 'No') },
                ],
              }),
            ),
          }),
        );
      },
    });
  return h(
    'div',
    { class: 'stack stack-5' },
    whatThisIs('Run this after any restore or outage. It frees jobs held by workers that no longer exist, reconciles session states, compares evidence files with their records, replays undelivered events, and checks that sealed evidence and the audit chain are intact. You may be asked to confirm your identity.'),
    h('div', { class: 'cluster' }, button({ label: 'Run the checklist', variant: 'primary', icon: 'check-circle', onClick: run })),
    resultHost,
  );
}

route('/admin/security/recovery', {
  replaces: true,
  title: 'Recovery plan and drills',
  roles: ADMIN,
  code: 'FE-SEC-006',
  nav: { group: 'Security', label: 'Recovery and drills', icon: 'life-buoy', order: 6, groupOrder: 7 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Recovery plan and drills', lede: 'How much we can lose, how long we can be down, proof that we can meet both, and what to run once a restore is done.' }),
      tabs({
        label: 'Recovery',
        tabs: [
          { id: 'objectives', label: 'Objectives', render: () => objectivesTab(ctx) },
          { id: 'drills', label: 'Drills', render: () => drillsTab(ctx) },
          { id: 'after', label: 'After a restore', render: () => postRecoveryTab() },
        ],
      }),
    );
  },
});

export { chip, when, refCell, confirmThen };
