// MEASUR Proctoring frontend, Batch G5: build and release (FE-SEC-008 replaced).
// One page, six tabs: is this build ready, the checks and who reported them, recorded releases with the rollback plan, build
// records, database changes (with the typed name the rollback demands), and feature switches. The generated page called the
// rollback plan without a target version (the service refuses that) and had no way to edit a switch beyond switching it off.
import { route } from './g1-core.js';
import { pageHead, card, tabs, table, kv, empty } from './g1-ui.js';
import {
  h,
  api,
  fmt,
  B6,
  B7,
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
  askReason,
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
const GATES = [
  { id: 'syntax', label: 'Every script parses', detail: 'No file has a syntax error.' },
  { id: 'tests', label: 'Automated tests pass', detail: 'The full test suite. It takes minutes, so it is run on the build server and reported here.' },
  { id: 'secret_scan', label: 'No secrets in the code', detail: 'Keys and passwords are not written into files.' },
  { id: 'xss_scan', label: 'No unsafe page code', detail: 'Pages do not write untrusted text as markup.' },
  { id: 'lockfile', label: 'Dependencies are pinned', detail: 'The lock file matches what is installed.' },
  { id: 'container', label: 'Container is locked down', detail: 'The container settings follow the hardening rules.' },
  { id: 'dependency_scan', label: 'No serious known flaws in dependencies', detail: 'No high or critical advisory applies.' },
  { id: 'migrations', label: 'Database changes are safe to apply', detail: 'The next changes pass the preflight.' },
];
const gateWords = (id) => GATES.find((g) => g.id === id) || { label: fmt.words(id), detail: '' };

const problemText = (p) => {
  if (typeof p === 'string') return p;
  const where = p.file || p.name || '';
  const words = {
    numbering_gap: `A migration number is missing. Expected ${p.expected || 'the next number'}.`,
    no_rollback: 'It has no rollback script.',
    applied_without_file: 'The database says it was applied but its file is gone.',
    applied_after_unapplied: 'It was applied while an earlier one was not.',
  };
  return `${where ? `${where}: ` : ''}${words[p.code] || fmt.words(p.code || p.message || 'Problem')}`;
};

/* ───────────── readiness ───────────── */
function readinessTab(ctx, goChecks) {
  const state = { ref: 'local' };
  const host = panelHost(ctx, {
    load: async () => {
      const [can, rel] = await Promise.all([
        api.get(`${B6}/ci/can-release?ref=${encodeURIComponent(state.ref)}`, { signal: ctx.signal, quiet: true }),
        api.get(`${B7}/releases`, { signal: ctx.signal, quiet: true }),
      ]);
      return { can, rel };
    },
    render: ({ can, rel }) => {
      const drift = rel.drift || {};
      return h(
        'div',
        { class: 'stack stack-5' },
        banner({
          kind: can.allowed ? 'ok' : 'warn',
          title: can.allowed ? `“${state.ref}” may be released` : `“${state.ref}” is not cleared for release`,
          body: can.lastRunAt
            ? `The latest set of checks was recorded ${fmt.relative(can.lastRunAt)}. A release is cleared only when that run passed every required check.`
            : 'No checks have been recorded for this name yet. Run them, or report the results from your build server.',
          actions: [button({ label: 'Go to the checks', onClick: goChecks })],
          live: false,
        }),
        figures([
          { label: 'Running now', value: rel.running?.version || '—', hint: rel.running?.gitSha ? `Build ${String(rel.running.gitSha).slice(0, 8)}` : 'No build id was set' },
          { label: 'Last recorded release', value: rel.current?.version || 'None', hint: rel.current ? `Recorded ${fmt.relative(rel.current.deployed_at)}` : 'Nothing has been recorded' },
          { label: 'Running matches the record', value: drift.drift ? 'No' : 'Yes', tone: drift.drift ? 'warn' : '' },
          { label: 'Node version', value: rel.running?.node || '—' },
        ]),
        drift.drift
          ? banner({
              kind: 'warn',
              title: 'What is running was not recorded',
              body: `The service is running ${drift.running}, but the last recorded release is ${drift.recorded || 'none'}. Someone deployed without recording it. Record the release on the Releases tab so a rollback plan knows what came with it.`,
              live: false,
            })
          : null,
      );
    },
  });
  const nameField = h('input', { class: 'input', value: state.ref, 'aria-label': 'Release name to check', onChange: (e) => { state.ref = e.target.value.trim() || 'local'; host.reload(); } });
  return h(
    'div',
    { class: 'stack stack-5' },
    h('label', { class: 'field g5-narrow' }, h('span', { class: 'field-label' }, 'Release name'), h('p', { class: 'field-hint' }, 'The name the checks were recorded under. “local” is the one the checks button below uses by default.'), nameField),
    host,
  );
}

/* ───────────── checks ───────────── */
function gateTable(result) {
  const rows = GATES.map((g) => ({ ...g, entry: result.gates?.[g.id] || null }));
  return table({
    caption: 'Required release checks',
    pageSize: 20,
    rows,
    columns: [
      { key: 'label', label: 'Check', render: (r) => h('div', {}, h('strong', {}, r.label), h('p', { class: 'small muted' }, r.detail)) },
      {
        key: 'entry',
        label: 'Result',
        render: (r) => (!r.entry ? statusPill('pending', 'Not reported') : r.entry.skipped ? statusPill('pending', 'Skipped') : r.entry.ok ? statusPill('passed', 'Passed') : statusPill('failed', 'Failed')),
      },
    ],
  });
}

function runChecks(setResult) {
  return dialogForm({
    title: 'Run the release checks',
    description: 'These run on this server and can take half a minute. The test suite is not part of them unless you ask.',
    submitLabel: 'Run the checks',
    fields: [
      { name: 'ref', label: 'Record the result under this name', type: 'text', value: 'local', required: true, maxLength: 60 },
      { name: 'runTests', label: 'Also run the full test suite', type: 'checkbox', required: false, hint: 'It can take many minutes and holds this request open. Prefer running tests on your build server and reporting them.' },
    ],
    onSubmit: async (v) => {
      const out = await api.post(`${B6}/ci/run`, { ref: v.ref, runTests: !!v.runTests }, { timeout: v.runTests ? 1800000 : 120000 });
      setResult(out);
      toast(out.passed ? 'Every required check passed.' : 'Some checks did not pass.');
    },
  });
}

function reportChecks(setResult) {
  return dialogForm({
    title: 'Report results from your build server',
    description: 'Tell the service what your build server found. Results merge into the latest run for the same name, so you can report one check at a time.',
    submitLabel: 'Record the results',
    size: 'lg',
    fields: [
      { name: 'ref', label: 'Release name', type: 'text', value: 'local', required: true, maxLength: 60 },
      ...GATES.map((g) => ({
        name: g.id,
        label: g.label,
        type: 'select',
        required: false,
        placeholder: 'Not reporting this one',
        options: [{ value: 'pass', label: 'Passed' }, { value: 'fail', label: 'Failed' }],
      })),
    ],
    columns: 2,
    onSubmit: async (v) => {
      const results = {};
      for (const g of GATES) if (v[g.id]) results[g.id] = v[g.id] === 'pass';
      if (!Object.keys(results).length) throw new Error('Choose a result for at least one check.');
      const out = await api.post(`${B6}/ci/report`, { ref: v.ref, results });
      setResult(out);
      toast('Recorded.');
    },
  });
}

function smokeTest(setSmoke) {
  return dialogForm({
    title: 'Smoke test a running site',
    description: 'Sends a few anonymous requests to the address you give and checks that the basics answer. No sign-in is used.',
    submitLabel: 'Run the smoke test',
    fields: [{ name: 'baseUrl', label: 'Address to test', type: 'url', required: true, placeholder: 'https://proctoring.example.ac.ke', hint: 'The service refuses addresses that point at private networks.' }],
    onSubmit: async (v) => {
      const out = await api.post(`${B6}/smoke-test`, { baseUrl: v.baseUrl });
      setSmoke(out);
      toast(out.ok ? 'Every check passed.' : 'Some checks failed.');
    },
  });
}

function checksTab() {
  const resultHost = h('div', {});
  const smokeHost = h('div', {});
  const setResult = (r) => resultHost.replaceChildren(card({ title: `Result for “${r.ref}”`, subtitle: r.passed ? 'Cleared for release.' : `Not cleared. ${r.failed?.length ? `${r.failed.length} failed.` : ''} ${r.missing?.length ? `${r.missing.length} not reported.` : ''}`.trim(), tone: r.passed ? 'ok' : 'warn', body: gateTable(r) }));
  const setSmoke = (r) =>
    smokeHost.replaceChildren(
      card({
        title: `Smoke test of ${r.target}`,
        subtitle: r.ok ? 'Everything answered as expected.' : 'Something did not answer as expected.',
        tone: r.ok ? 'ok' : 'warn',
        body: table({
          caption: 'Smoke test results',
          pageSize: 20,
          rows: r.checks || [],
          columns: [
            { key: 'name', label: 'Check', render: (c) => fmt.words(c.name) },
            { key: 'ok', label: 'Result', render: (c) => (c.ok ? statusPill('passed', 'Passed') : statusPill('failed', 'Failed')) },
            { key: 'detail', label: 'What was seen', render: (c) => c.detail || h('span', { class: 'faint' }, '—') },
          ],
        }),
      }),
    );
  return h(
    'div',
    { class: 'stack stack-5' },
    h('div', { class: 'cluster' }, button({ label: 'Run the checks', variant: 'primary', icon: 'play', onClick: () => runChecks(setResult) }), button({ label: 'Report results from the build server', icon: 'upload', onClick: () => reportChecks(setResult) }), button({ label: 'Smoke test a running site', icon: 'activity', onClick: () => smokeTest(setSmoke) })),
    whatThisIs('A release needs all eight checks to pass under the same name. Checks that cannot run on this server, such as the test suite, are reported from the build server.'),
    resultHost,
    smokeHost,
    card({ title: 'The eight required checks', body: kv(GATES.map((g) => [g.label, g.detail])) }),
  );
}

/* ───────────── releases and rollback ───────────── */
function recordRelease(reload) {
  return dialogForm({
    title: 'Record a release',
    description: 'Writes down which version was deployed and which database changes were in place, so a later rollback plan knows what came with it.',
    submitLabel: 'Record it',
    fields: [
      { name: 'version', label: 'Version', type: 'text', required: true, placeholder: '1.4.2', pattern: '^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.-]+)?$', patternMessage: 'Use a version like 1.4.2 or 1.4.2-rc.1.' },
      { name: 'gitSha', label: 'Build id', type: 'text', required: false, pattern: '^[0-9a-f]{7,40}$', patternMessage: 'Use 7 to 40 lowercase letters a to f and digits.', hint: 'The commit the build was made from.' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 3, required: false, maxLength: 500 },
    ],
    onSubmit: async (v) => {
      await api.post(`${B7}/releases`, { version: v.version, gitSha: v.gitSha || null, notes: v.notes || '' });
      toast('Recorded.');
      await reload();
    },
  });
}

function markRolledBack(row, reload) {
  return confirmThen(
    { title: `Mark ${row.version} as rolled back?`, consequence: 'This only writes down that the release is no longer in service. It does not undo anything. Do the rollback first.', confirmLabel: 'Mark as rolled back', danger: true },
    () => perform('mark_rolled_back', () => api.post(`${B7}/releases/${encodeURIComponent(row.version)}/rolled-back`, {}), { success: 'Recorded.', reload }),
  );
}

function rollbackPlanView(plan) {
  return h(
    'div',
    { class: 'stack stack-5' },
    banner({
      kind: plan.feasible ? 'info' : 'bad',
      title: plan.feasible ? `Going from ${plan.from} back to ${plan.to} is possible` : `Going back to ${plan.to} is blocked`,
      body: plan.feasible ? 'Every database change that came after it has a rollback script.' : (plan.blockers || []).join(' '),
      live: false,
    }),
    plan.dataLossWarning ? banner({ kind: 'warn', title: 'Data would be lost', body: plan.dataLossWarning, live: false }) : null,
    figures([
      { label: 'Releases to undo', value: (plan.releasesToUndo || []).length, hint: (plan.releasesToUndo || []).join(', ') || 'None' },
      { label: 'Database changes to undo', value: (plan.migrations || []).length },
    ]),
    (plan.migrations || []).length
      ? table({
          caption: 'Database changes that would be undone, newest first',
          pageSize: 20,
          rows: plan.migrations,
          columns: [
            { key: 'name', label: 'Change', render: (m) => h('code', {}, m.name) },
            { key: 'rollbackScript', label: 'Has a rollback script', render: (m) => (m.rollbackScript ? statusPill('passed', 'Yes') : statusPill('failed', 'No')) },
            { key: 'previousReleaseCanRun', label: 'Old release still runs on the new tables', render: (m) => (m.previousReleaseCanRun === undefined ? h('span', { class: 'faint' }, 'Not assessed') : m.previousReleaseCanRun ? 'Yes' : 'No') },
          ],
        })
      : null,
    card({ title: 'Steps, in order', body: h('ol', { class: 'g5-steps' }, (plan.steps || []).map((s) => h('li', {}, s))) }),
  );
}

function releasesTab(ctx) {
  const planHost = h('div', {});
  const loadPlan = async (version) => {
    try {
      const plan = await api.get(`${B7}/releases/rollback-plan?to=${encodeURIComponent(version)}`, { quiet: true });
      planHost.replaceChildren(card({ title: `Rollback plan to ${version}`, subtitle: 'A plan only. Nothing is changed by looking at it.', body: rollbackPlanView(plan) }));
    } catch (e) {
      toastError(e);
    }
  };
  const host = panelHost(ctx, {
    load: () => api.get(`${B7}/releases`, { signal: ctx.signal, quiet: true }),
    render: (d) =>
      h(
        'div',
        { class: 'stack stack-5' },
        d.history?.length
          ? table({
              caption: 'Recorded releases',
              pageSize: 10,
              rows: d.history,
              columns: [
                { key: 'version', label: 'Version', render: (r) => h('strong', {}, r.version) },
                { key: 'git_sha', label: 'Build', render: (r) => (r.git_sha ? h('code', {}, String(r.git_sha).slice(0, 8)) : h('span', { class: 'faint' }, '—')) },
                { key: 'status', label: 'State', render: (r) => (r.status === 'rolled_back' ? statusPill('ended', 'Rolled back') : statusPill('active', 'In service')) },
                { key: 'deployed_at', label: 'Deployed', render: (r) => whenBoth(r.deployed_at) },
                { key: 'deployed_by', label: 'By', render: (r) => personCell(r.deployed_by) },
                { key: 'notes', label: 'Notes', render: (r) => r.notes || h('span', { class: 'faint' }, '—') },
                {
                  key: 'id',
                  label: 'Actions',
                  render: (r) => {
                    if (r.status !== 'deployed') return null;
                    // a plan to go back to the release already running makes no sense, so only older releases offer one
                    const isCurrent = r.version === d.current?.version;
                    return rowActions(isCurrent ? null : button({ label: 'Rollback plan', size: 'sm', onClick: () => loadPlan(r.version) }), button({ label: 'Mark rolled back', size: 'sm', onClick: () => markRolledBack(r, () => host.reload()) }));
                  },
                },
              ],
            })
          : empty({ icon: 'package', title: 'No releases are recorded', message: 'Record each deployment so the service can tell you what is running and plan a rollback.' }),
      ),
  });
  return h(
    'div',
    { class: 'stack stack-5' },
    h('div', { class: 'cluster' }, button({ label: 'Record a release', variant: 'primary', icon: 'plus', onClick: () => recordRelease(() => host.reload()) })),
    host,
    planHost,
  );
}

/* ───────────── build records ───────────── */
function builds(ctx) {
  const resultHost = h('div', {});
  const showManifest = (m) =>
    resultHost.replaceChildren(
      card({
        title: `Build record for ${m.release}`,
        subtitle: m.reproducible === false ? 'Two passes over the same files gave different results.' : 'Two passes over the same files gave the same result.',
        tone: m.reproducible === false ? 'warn' : 'ok',
        body: h(
          'div',
          { class: 'stack' },
          kv([
            ['Record id', refCell(m.id, { label: 'Copy record id' })],
            ['Fingerprint of the files', h('code', { class: 'g5-wrap' }, m.treeHash || '—')],
            ['Files covered', m.fileCount ?? m.files ?? '—'],
          ]),
          button({ label: 'Compare with what is running now', onClick: () => verifyManifest(m.id) }),
        ),
      }),
    );
  const verifyManifest = async (id) => {
    try {
      const out = await api.get(`${B6}/build-manifests/${encodeURIComponent(id)}/verify`, { quiet: true });
      resultHost.replaceChildren(
        card({
          title: out.matches ? 'The running files match the record' : 'The running files differ from the record',
          tone: out.matches ? 'ok' : 'warn',
          body: out.matches
            ? h('p', {}, 'Nothing has changed since the record was made.')
            : h(
                'div',
                { class: 'stack' },
                ...['changed', 'added', 'removed'].map((k) => ((out[k] || []).length ? h('div', {}, h('h4', {}, `${fmt.words(k)} (${out[k].length})`), h('ul', { class: 'g5-plain-list' }, out[k].slice(0, 100).map((p) => h('li', {}, h('code', {}, p))))) : null)),
              ),
        }),
      );
    } catch (e) {
      toastError(e);
    }
  };
  const record = () =>
    dialogForm({
      title: 'Record what is running',
      description: 'Takes a fingerprint of every file that ships. Later you can compare it with what is running to see what changed.',
      submitLabel: 'Record the build',
      fields: [{ name: 'release', label: 'Release name', type: 'text', required: false, placeholder: 'Leave blank to use the package version', maxLength: 60 }],
      onSubmit: async (v) => {
        const out = await api.post(`${B6}/build-manifests`, v.release ? { release: v.release } : {});
        showManifest(out);
        toast('Recorded.');
      },
    });
  const verifyById = () =>
    dialogForm({
      title: 'Compare a recorded build',
      submitLabel: 'Compare',
      size: 'sm',
      fields: [{ name: 'id', label: 'Record id', type: 'text', required: true, hint: 'Shown when a build is recorded. The service does not list earlier records.' }],
      onSubmit: async (v) => verifyManifest(v.id),
    });
  return h(
    'div',
    { class: 'stack stack-5' },
    h('div', { class: 'cluster' }, button({ label: 'Record what is running', variant: 'primary', icon: 'camera', onClick: record }), button({ label: 'Compare an earlier record', onClick: verifyById })),
    whatThisIs('A build record is a fingerprint of the shipped files. It answers one question: is the code running now the code that was recorded?'),
    resultHost,
  );
}

/* ───────────── database changes ───────────── */
function applyChanges(reload) {
  return confirmThen(
    { title: 'Apply the waiting database changes?', consequence: 'They run in order, each in its own transaction. A failing preflight stops everything before any change runs. You may be asked to confirm your identity.', confirmLabel: 'Apply them', danger: true },
    () => perform('apply_migrations', () => api.post(`${B6}/migrations/apply`, {}, { quiet: true }), { success: (o) => ((o.applied || []).length ? `Applied ${o.applied.length}.` : 'Nothing was waiting.'), reload }),
  );
}

function rollbackChange(newest, reload) {
  return dialogForm({
    title: 'Roll back the newest database change',
    description: 'Runs the change’s rollback script and removes its record. Tables it created are dropped, and data written to them is lost.',
    submitLabel: 'Roll it back',
    danger: true,
    fields: [{ name: 'confirm', label: `Type the change name to confirm: ${newest}`, type: 'text', required: true, validate: (v) => (v.trim() === newest || v.trim() === `${newest}.sql` ? null : `Type ${newest} exactly.`) }],
    onSubmit: async (v) => {
      const out = await perform('rollback_migration', () => api.post(`${B6}/migrations/rollback`, { confirm: v.confirm.trim() }, { quiet: true }), { success: 'Rolled back.' });
      if (out === undefined) throw new Error('Nothing was rolled back.');
      await reload();
    },
  });
}

function databaseTab(ctx) {
  const host = panelHost(ctx, {
    load: async () => {
      const [plan, inv, hist] = await Promise.all([
        api.get(`${B6}/migrations/plan`, { signal: ctx.signal, quiet: true }),
        api.get(`${B7}/db/migrations`, { signal: ctx.signal, quiet: true }).catch(() => null),
        api.get(`${B6}/migrations/history`, { signal: ctx.signal, quiet: true }),
      ]);
      return { plan, inv, runs: hist.runs || [] };
    },
    render: ({ plan, inv, runs }) => {
      const reload = () => host.reload();
      const lastApplied = runs.find((r) => r.ok && r.action === 'apply');
      const newest = inv?.applied ? null : null;
      return h(
        'div',
        { class: 'stack stack-5' },
        banner({
          kind: plan.ready ? (plan.pending?.length ? 'info' : 'ok') : 'bad',
          title: !plan.ready ? 'The preflight is failing, so nothing can be applied' : plan.pending?.length ? `${plan.pending.length} database change${plan.pending.length === 1 ? ' is' : 's are'} waiting` : 'The database is up to date',
          body: !plan.ready ? h('ul', { class: 'g5-plain-list' }, (plan.problems || []).map((p) => h('li', {}, problemText(p)))) : plan.pending?.length ? h('ul', { class: 'g5-plain-list' }, plan.pending.map((p) => h('li', {}, h('code', {}, typeof p === 'string' ? p : p.name || p.file)))) : null,
          actions: plan.ready && plan.pending?.length ? [button({ label: 'Apply them', variant: 'primary', onClick: () => applyChanges(reload) })] : null,
          live: false,
        }),
        (plan.warnings || []).length ? banner({ kind: 'warn', title: 'Worth knowing', body: h('ul', { class: 'g5-plain-list' }, plan.warnings.map((p) => h('li', {}, problemText(p)))), live: false }) : null,
        inv
          ? card({
              title: 'Files against the database',
              subtitle: inv.ok ? 'Every file lines up with what the database recorded.' : 'Something does not line up.',
              tone: inv.ok ? 'ok' : 'warn',
              body: h('div', { class: 'stack' }, figures([{ label: 'Change files', value: inv.files }, { label: 'Applied', value: inv.applied }, { label: 'Waiting', value: (inv.pending || []).length }]), (inv.problems || []).length ? h('ul', { class: 'g5-plain-list' }, inv.problems.map((p) => h('li', {}, problemText(p)))) : null),
            })
          : null,
        card({
          title: 'Undo the newest change',
          subtitle: 'Never automatic. Rolls back one change at a time.',
          body: h('div', { class: 'stack' }, h('p', { class: 'muted max-read' }, 'Use this only after reading the rollback plan on the Releases tab. The newest change is the last one applied.'), lastApplied ? null : null, button({ label: 'Roll back the newest change', variant: 'danger', onClick: () => askNewestAndRollback(reload) })),
        }),
        table({
          caption: 'Database change history',
          pageSize: 10,
          rows: runs,
          empty: { title: 'Nothing has been applied or rolled back through this service' },
          columns: [
            { key: 'at', label: 'When', render: (r) => whenBoth(r.at) },
            { key: 'action', label: 'What', render: (r) => (r.action === 'rollback' ? 'Rolled back' : 'Applied') },
            { key: 'name', label: 'Change', render: (r) => (r.name ? h('code', {}, r.name) : h('span', { class: 'faint' }, 'Several')) },
            { key: 'ok', label: 'Result', render: (r) => (Number(r.ok) ? statusPill('passed', 'Worked') : statusPill('failed', 'Failed')) },
            { key: 'elapsed_ms', label: 'Took', num: true, render: (r) => fmt.duration(r.elapsed_ms) },
            { key: 'actor', label: 'By', render: (r) => personCell(r.actor) },
          ],
        }),
        newest,
      );
    },
  });
  return host;
}

/** The newest applied change is the last name in the inventory the files report. */
async function askNewestAndRollback(reload) {
  try {
    const inv = await api.get(`${B7}/db/migrations`, { quiet: true });
    const applied = (inv.applied ? Object.keys(inv.checksums || {}) : []).sort();
    const pending = new Set((inv.pending || []).map((n) => String(n).replace(/\.sql$/, '')));
    const names = applied.map((f) => f.replace(/\.sql$/, '')).filter((n) => !pending.has(n));
    const newest = names[names.length - 1];
    if (!newest) {
      toast('No database change has been applied, so there is nothing to roll back.', { kind: 'warn' });
      return;
    }
    await rollbackChange(newest, reload);
  } catch (e) {
    toastError(e);
  }
}

/* ───────────── feature switches ───────────── */
function editFlag(flag, reload) {
  const creating = !flag;
  return dialogForm({
    title: creating ? 'Add a feature switch' : `Change “${flag.name}”`,
    description: creating ? 'An unknown switch is always off, so a typo never turns a feature on.' : 'Saving replaces the allow and deny lists with what you type below. The service does not show the current lists, so re-enter them if you want to keep them.',
    submitLabel: creating ? 'Add the switch' : 'Save the switch',
    size: 'md',
    initial: flag ? { name: flag.name, description: flag.description, enabled: flag.enabled, rolloutPct: flag.rolloutPct, owner: flag.owner } : { enabled: false, rolloutPct: 100 },
    fields: [
      { name: 'name', label: 'Name', type: 'text', required: true, disabled: !creating, pattern: '^[a-z0-9._-]{3,60}$', patternMessage: 'Use 3 to 60 characters: a to z, 0 to 9, dot, dash, underscore.' },
      { name: 'description', label: 'What it controls', type: 'text', required: true, maxLength: 200 },
      { name: 'enabled', label: 'Switched on', type: 'checkbox', required: false },
      { name: 'rolloutPct', label: 'Share of people who get it (percent)', type: 'number', min: 0, max: 100, required: true, hint: 'The same person always gets the same answer. Raising the number only adds people.' },
      { name: 'allow', label: 'Always on for these people', type: 'list', required: false, hint: 'References, separated by commas. These win over the percentage.' },
      { name: 'deny', label: 'Always off for these people', type: 'list', required: false, hint: 'References, separated by commas. These win over everything.' },
      { name: 'owner', label: 'Who owns it', type: 'text', required: false, maxLength: 80, hint: 'Leave blank to use your own reference.' },
    ],
    onSubmit: async (v) => {
      const body = { description: v.description, enabled: !!v.enabled, rolloutPct: Number(v.rolloutPct), allow: v.allow || [], deny: v.deny || [] };
      if (v.owner) body.owner = v.owner;
      await api.put(`${B6}/flags/${encodeURIComponent(v.name || flag.name)}`, body);
      toast('Saved.');
      await reload();
    },
  });
}

function killFlag(flag, reload) {
  return askReason({
    title: `Switch “${flag.name}” off at once`,
    consequence: 'The feature is off for everyone straight away, whatever the percentage or the lists say.',
    confirmLabel: 'Switch it off',
    danger: true,
    minLength: 5,
  }).then((reason) => (reason ? perform('kill_flag', () => api.post(`${B6}/flags/${encodeURIComponent(flag.name)}/kill`, { reason }), { success: 'Switched off.', reload }) : undefined));
}

function switchesTab(ctx) {
  const host = panelHost(ctx, {
    every: 30000,
    load: () => api.get(`${B6}/flags`, { signal: ctx.signal, quiet: true }),
    render: (d) =>
      table({
        caption: 'Feature switches',
        pageSize: 15,
        filter: (d.flags || []).length > 8 ? { placeholder: 'Filter by name', keys: ['name', 'description', 'owner'] } : null,
        initialSort: { key: 'name', dir: 'asc' },
        empty: { title: 'No feature switches yet', message: 'Add one to roll a feature out to part of the people who use it.' },
        rows: d.flags || [],
        columns: [
          { key: 'name', label: 'Switch', sort: true, render: (r) => h('div', {}, h('strong', {}, r.name), h('p', { class: 'small muted' }, r.description)) },
          { key: 'enabled', label: 'State', sort: true, render: (r) => (r.enabled ? statusPill('active', Number(r.rolloutPct) < 100 ? `On for ${r.rolloutPct}%` : 'On for everyone') : statusPill('ended', 'Off')) },
          { key: 'owner', label: 'Owner', render: (r) => personCell(r.owner) },
          { key: 'updatedAt', label: 'Changed', sort: true, render: (r) => when(r.updatedAt) },
          {
            key: 'name2',
            label: 'Actions',
            render: (r) => rowActions(button({ label: 'Change', size: 'sm', onClick: () => editFlag(r, () => host.reload()) }), r.enabled ? button({ label: 'Switch off now', size: 'sm', variant: 'danger', onClick: () => killFlag(r, () => host.reload()) }) : null),
          },
        ],
      }),
  });
  return h('div', { class: 'stack stack-5' }, h('div', { class: 'cluster' }, button({ label: 'Add a switch', variant: 'primary', icon: 'plus', onClick: () => editFlag(null, () => host.reload()) })), host);
}

route('/admin/security/releases', {
  replaces: true,
  title: 'Build and release gates',
  roles: ADMIN,
  code: 'FE-SEC-008',
  nav: { group: 'Security', label: 'Build and release', icon: 'package', order: 8, groupOrder: 7 },
  render(ctx) {
    const t = tabs({
      label: 'Release',
      tabs: [
        { id: 'ready', label: 'Ready to release?', render: () => readinessTab(ctx, () => t.select('checks')) },
        { id: 'checks', label: 'Checks', render: () => checksTab() },
        { id: 'releases', label: 'Releases and rollback', render: () => releasesTab(ctx) },
        { id: 'builds', label: 'Build records', render: () => builds(ctx) },
        { id: 'database', label: 'Database changes', render: () => databaseTab(ctx) },
        { id: 'switches', label: 'Feature switches', render: () => switchesTab(ctx) },
      ],
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Build and release', lede: 'Is this build the one we meant to ship, did the checks pass, and can it go out? Everything that changes the running service is on this page, with the safeguards the service demands.' }), t);
  },
});

export { whenBoth, refCell };
