// MEASUR Proctoring frontend, Batch G6: Quality checks (FE-INT-007).
// It replaces a generated page of about twenty unrelated buttons and panels. The administrator question it should answer is "is the
// service safe to run an exam on today?", so G6 runs every read-only check together and shows one row per check with a verdict, and moves
// the checks that change something (record a permissions baseline) or take a moment (concurrency, accessibility) behind clear buttons
// with a description of what they do. Test output, unsafe input and reviewer agreement get screens that explain their results.
import {
  route,
  h,
  api,
  fmt,
  button,
  chip,
  banner,
  toast,
  card,
  pageHead,
  tabs,
  table,
  kv,
  drawer,
  ADMIN,
  when,
  whenBoth,
  figures,
  dialogForm,
  confirmDialog,
  region,
  findings,
  verdict,
  detailButton,
  panelTitle,
  note,
  words,
  plural,
  percent,
  act,
  segmented,
  empty,
  refCell,
  whatThisIs,
  groupBy,
  showDetail,
  announce,
} from './g6-kit.js';

/* ───────────── the readiness board ───────────── */
/** Every read-only check, with the plain question it answers and how to tell if it passed. */
const CHECKS = [
  { id: 'lifecycle', title: 'Can a session move to a state it should not?', path: '/v1/admin/b7/qa/lifecycle', ok: (r) => r.ok, found: (r) => r.problems?.length || 0, say: (r) => `${r.legal} allowed moves and ${r.illegal} refused moves checked between ${r.states} states.`, problems: (r) => r.problems },
  { id: 'migrations', title: 'Can the newest database updates be applied and undone?', path: '/v1/admin/b7/qa/migrations', ok: (r) => r.ok, found: (r) => r.problems?.length || 0, say: (r) => `${r.migrations} updates present; the newest ${r.tested?.length || 0} were applied and undone on a spare database.`, problems: (r) => r.problems },
  { id: 'submissions', title: 'Is every submitted exam stored and sealed?', path: '/v1/admin/b6/qa/verify/submissions', ok: (r) => r.ok, found: (r) => r.findings?.length || 0, say: () => 'Every submission has its record, its receipt and its seal.', problems: (r) => r.findings },
  { id: 'retention', title: 'Is anything kept longer than the rules allow?', path: '/v1/admin/b6/qa/verify/retention', ok: (r) => r.ok, found: (r) => r.overdueForDeletion || 0, say: (r) => (r.overdueForDeletion ? `${plural(r.overdueForDeletion, 'record')} should already have been deleted.` : 'Nothing is overdue for deletion.'), problems: (r) => (r.overdueForDeletion ? [{ kind: 'overdue', detail: `${plural(r.overdueForDeletion, 'record')} past the retention period.` }] : []) },
  { id: 'incidents', title: 'Are cases handled the way the rules say?', path: '/v1/admin/b6/qa/verify/incidents', ok: (r) => r.ok, found: (r) => r.findings?.length || 0, say: (r) => `${plural(r.casesChecked, 'case')} checked.`, problems: (r) => r.findings },
  { id: 'appeals', title: 'Are appeals decided by someone other than the original reviewer?', path: '/v1/admin/b6/qa/verify/appeals', ok: (r) => r.ok, found: (r) => r.findings?.length || 0, say: (r) => `${plural(r.casesChecked, 'appealed case')} checked.`, problems: (r) => r.findings },
  { id: 'authz', title: 'Does every address say who may call it?', path: '/v1/b8/ops/authz-regression', ok: (r) => r.ok, found: (r) => (r.mismatches?.length || 0) + (r.unheldPermissions?.length || 0), say: (r) => `${r.routesChecked} addresses checked. ${r.authenticatedWithoutPermissionOrSelf?.length || 0} only ask for a signed-in person or the person’s own record.`, problems: (r) => [...(r.mismatches || []).map((m) => ({ kind: 'mismatch', detail: typeof m === 'string' ? m : JSON.stringify(m) })), ...(r.unheldPermissions || []).map((m) => ({ kind: 'unheld', detail: `Nobody holds the permission ${typeof m === 'string' ? m : JSON.stringify(m)}` }))] },
  { id: 'permissions', title: 'Have permissions changed since they were last approved?', path: '/v1/admin/b7/qa/authz-baseline', ok: (r) => !r.baseline && r.note ? null : r.identical, found: (r) => (r.widened?.length || 0) + (r.added?.length || 0) + (r.changed?.length || 0), say: (r) => (r.note ? r.note : r.identical ? `Identical to the baseline approved ${fmt.relative ? fmt.relative(r.baselineAt) : r.baselineAt}.` : `Differs from the baseline: ${r.widened?.length || 0} widened, ${r.added?.length || 0} added, ${r.removed?.length || 0} removed.`), problems: (r) => [...(r.widened || []).map((x) => ({ kind: 'widened', detail: `${typeof x === 'string' ? x : JSON.stringify(x)} now allows more people` })), ...(r.added || []).map((x) => ({ kind: 'added', detail: `${typeof x === 'string' ? x : JSON.stringify(x)} is new` }))] },
];

function boardTab(ctx) {
  const results = new Map();
  const rows = h('div', { class: 'stack' });
  const summary = h('div', { 'aria-live': 'polite' });
  const paint = () => {
    const done = [...results.values()];
    const bad = done.filter((r) => r.state === 'attention');
    const fine = done.filter((r) => r.state === 'passed');
    summary.replaceChildren(
      done.length === CHECKS.length
        ? banner({ kind: bad.length ? 'warn' : 'ok', title: bad.length ? `${plural(bad.length, 'check')} need attention before an exam` : 'Everything passed', body: bad.length ? bad.map((r) => r.title).join('. ') : `${fine.length} of ${CHECKS.length} checks passed.${done.some((r) => r.state === 'not_set') ? ' One has nothing to compare against yet.' : ''}`, live: true })
        : null,
    );
    rows.replaceChildren(
      ...CHECKS.map((c) => {
        const r = results.get(c.id);
        return card({
          title: c.title,
          actions: [!r ? chip('neutral', 'Not checked') : r.state === 'running' ? chip('info', 'Checking…') : r.state === 'passed' ? chip('ok', 'Passed') : r.state === 'not_set' ? chip('neutral', 'Nothing to compare') : r.state === 'error' ? chip('bad', 'Could not run') : chip('warn', `Needs attention (${r.count})`)],
          body: r && r.state !== 'running' ? h('div', { class: 'stack' }, h('p', {}, r.text), r.items?.length ? findings(r.items, { key: 'kind', describe: (x) => x.detail || x.problem || x.message || JSON.stringify(x), tone: 'warn' }) : null, r.data ? detailButton(c.title, r.data) : null) : h('p', { class: 'muted small' }, 'Choose “Run all checks”.'),
        });
      }),
    );
  };
  const runAll = async () => {
    announce('Running every check');
    for (const c of CHECKS) results.set(c.id, { state: 'running', title: c.title });
    paint();
    await Promise.all(
      CHECKS.map(async (c) => {
        try {
          const data = await api.get(c.path, { signal: ctx.signal, quiet: true });
          const okv = c.ok(data);
          results.set(c.id, { title: c.title, state: okv === null ? 'not_set' : okv ? 'passed' : 'attention', count: c.found(data), text: c.say(data), items: okv ? [] : (c.problems(data) || []).slice(0, 25), data });
        } catch (e) {
          results.set(c.id, { title: c.title, state: 'error', text: e.message });
        }
        paint();
      }),
    );
  };
  paint();
  runAll();
  return h('div', { class: 'stack stack-5' }, whatThisIs('These checks only read. They do not change anything. Run them before every exam and after every update.'), h('div', { class: 'g6-actions-row' }, button({ label: 'Run all checks', variant: 'primary', icon: 'refresh', onClick: runAll })), summary, rows);
}

/* ───────────── permissions ───────────── */
function permissionsTab(ctx) {
  const host = region(ctx, {
    load: async () => ({ r: await api.get('/v1/b8/ops/authz-regression', { signal: ctx.signal, quiet: true }), base: await api.get('/v1/admin/b7/qa/authz-baseline', { signal: ctx.signal, quiet: true }) }),
    render: ({ r, base }) => {
      const open = r.authenticatedWithoutPermissionOrSelf || [];
      const record = async () => {
        const ok = await confirmDialog({ title: 'Approve the permissions as they are now?', consequence: 'Future checks will compare against this. Do it only after you have read the differences above and agree with every one.', confirmLabel: 'Approve as the baseline' });
        if (!ok) return;
        await act(() => api.post('/v1/admin/b7/qa/authz-baseline', {}, { quiet: true }), { success: 'Baseline recorded.', reload: () => host.reload(), action: 'qa.verify' });
      };
      const matrix = (r.matrix || []).map((m) => ({ ...m, roleList: (m.roles || []).join(', ') }));
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Addresses checked', value: String(r.routesChecked) },
          { label: 'Disagreements', value: String(r.mismatches?.length || 0), tone: r.mismatches?.length ? 'bad' : 'ok' },
          { label: 'Permissions nobody holds', value: String(r.unheldPermissions?.length || 0), tone: r.unheldPermissions?.length ? 'bad' : 'ok' },
          { label: 'Open to any signed-in person', value: String(open.length), hint: 'Each should only return the person’s own data.' },
        ]),
        card({
          title: 'Compared with the approved baseline',
          subtitle: 'The baseline is a snapshot of who may call what. Any change to it, especially one that lets more people in, should be signed off on purpose.',
          actions: [button({ label: base.baselineAt ? 'Approve the current permissions' : 'Record the first baseline', variant: 'primary', onClick: record })],
          body: !base.baselineAt
            ? whatThisIs(base.note || 'No baseline has been approved yet.', { kind: 'warn' })
            : h(
                'div',
                { class: 'stack' },
                verdict(base.identical, { passed: 'Same as the baseline', failed: 'Different from the baseline' }),
                h('p', { class: 'small muted' }, 'Baseline approved ', when(base.baselineAt)),
                base.needsSignOff ? banner({ kind: 'warn', title: 'Some permissions now let more people in', body: 'Someone other than the person who made the change should review and approve it.', live: false }) : null,
                base.identical ? null : table({ caption: 'Differences', columns: [{ key: 'what', label: 'What changed' }, { key: 'route', label: 'Address', render: (x) => h('code', { class: 'g6-wrap' }, x.route) }], rows: [...(base.widened || []).map((x) => ({ what: 'Lets more people in', route: typeof x === 'string' ? x : x.route })), ...(base.added || []).map((x) => ({ what: 'New address', route: typeof x === 'string' ? x : x.route })), ...(base.changed || []).map((x) => ({ what: 'Changed', route: typeof x === 'string' ? x : x.route })), ...(base.removed || []).map((x) => ({ what: 'Removed', route: typeof x === 'string' ? x : x.route }))] }),
              ),
        }),
        card({
          title: 'Who can call what',
          subtitle: 'Every address and the permission it asks for. Search by address, permission or role.',
          body: table({ caption: 'Addresses and permissions', filter: { placeholder: 'Address, permission or role', keys: ['route', 'perm', 'roleList'] }, pageSize: 25, exportName: 'permission-matrix', columns: [{ key: 'route', label: 'Address', sort: true, render: (m) => h('code', { class: 'g6-wrap' }, m.route) }, { key: 'perm', label: 'Permission', sort: true, render: (m) => (m.perm ? h('code', {}, m.perm) : h('span', { class: 'faint' }, 'None')) }, { key: 'roleList', label: 'Held by', render: (m) => h('span', { class: 'g6-needs' }, (m.roles || []).map((x) => chip('neutral', words(x)))) }], rows: matrix }),
        }),
      );
    },
  });
  return host;
}

/* ───────────── reviewers ───────────── */
function reviewersTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/admin/b6/reviewer-disagreement', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const withheld = d.doubleReviewed < d.withheldBelow;
      return h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs(`When two reviewers look at the same case independently, how often do they reach different conclusions? A high rate means the rules for reviewers are unclear. Results are withheld until at least ${d.withheldBelow} cases have been double-reviewed, so no reviewer can be identified from a tiny sample.`),
        figures([
          { label: 'Period', value: `${d.sinceDays} days` },
          { label: 'Cases', value: String(d.cases) },
          { label: 'Reviewed twice', value: String(d.doubleReviewed) },
          { label: 'Reviewers disagreed', value: d.disagreementRatePct == null ? 'Withheld' : `${d.disagreementRatePct}%`, tone: d.disagreementRatePct > 25 ? 'warn' : undefined },
          { label: 'Appealed', value: String(d.appealed) },
          { label: 'Appeals that changed the result', value: d.overturnRatePct == null ? 'Withheld' : `${d.overturnRatePct}%`, tone: d.overturnRatePct > 30 ? 'warn' : undefined },
        ]),
        withheld ? banner({ kind: 'info', title: 'Too few cases to report agreement', body: `${plural(d.doubleReviewed, 'case')} double-reviewed so far; ${d.withheldBelow} are needed.`, live: false }) : null,
        d.flags?.length ? card({ title: 'Worth a conversation', body: findings(d.flags, { key: 'none', describe: (f) => (typeof f === 'string' ? f : f.detail || f.message || JSON.stringify(f)) }) }) : null,
        Object.keys(d.byClassification || {}).length ? card({ title: 'By kind of case', body: table({ caption: 'Agreement by kind of case', columns: [{ key: 'name', label: 'Kind', render: (r) => (r.name === 'technical' ? 'Technical problem' : r.name === 'integrity' ? 'Integrity concern' : words(r.name)) }, { key: 'cases', label: 'Cases', num: true }, { key: 'rate', label: 'Disagreed', num: true, render: (r) => (r.rate == null ? 'Withheld' : `${r.rate}%`) }], rows: Object.entries(d.byClassification).map(([name, v]) => ({ name, cases: v.cases ?? v.n ?? 0, rate: v.disagreementRatePct ?? v.rate ?? null })) }) }) : null,
      );
    },
  });
}

/* ───────────── tests and tools ───────────── */
const CLASS_WORDS = { code_defect: ['bad', 'A fault in the code'], test_defect: ['warn', 'A fault in the test'], external_dependency: ['neutral', 'Something outside the service was unavailable'], timing: ['warn', 'Timing: may pass if run again'], environment: ['neutral', 'The machine it ran on'] };
const classChip = (c) => {
  const [tone, text] = CLASS_WORDS[c] || ['neutral', words(c)];
  return chip(tone, text);
};

function toolsTab(ctx) {
  const out = h('div', { 'aria-live': 'polite' });
  const classify = async () => {
    await dialogForm({
      title: 'Make sense of a test run',
      description: 'Paste the text a test run printed. Each failure is sorted into “fix this” and “probably ignore this”.',
      size: 'lg',
      submitLabel: 'Sort the failures',
      fields: [{ name: 'output', label: 'What the test run printed', type: 'textarea', rows: 12, required: true, maxLength: 200000 }],
      onSubmit: async (v) => {
        const r = await api.post('/v1/admin/b6/qa/classify-failures', { output: v.output }, { quiet: true });
        out.replaceChildren(
          card({
            title: r.failed ? `${plural(r.failed, 'test')} failed, ${r.passed} passed` : `All ${r.passed} passed`,
            body: h(
              'div',
              { class: 'stack' },
              figures(Object.entries(r.byClass || {}).map(([k, n]) => ({ label: CLASS_WORDS[k]?.[1] || words(k), value: String(n), tone: k === 'code_defect' ? 'bad' : undefined }))),
              r.mustFix?.length ? h('div', { class: 'stack' }, h('h4', {}, 'Fix these'), table({ caption: 'Failures to fix', columns: [{ key: 'test', label: 'Test', render: (x) => h('strong', {}, x.test) }, { key: 'cls', label: 'Why it failed', render: (x) => classChip(x.cls) }, { key: 'why', label: 'Explanation' }, { key: 'excerpt', label: 'From the output', render: (x) => h('code', { class: 'g6-wrap small' }, x.excerpt) }], rows: r.mustFix })) : null,
              r.ignorableHere?.length ? h('div', { class: 'stack' }, h('h4', {}, 'Probably safe to ignore here'), table({ caption: 'Failures that are probably not the service’s fault', columns: [{ key: 'test', label: 'Test' }, { key: 'cls', label: 'Why', render: (x) => classChip(x.cls) }, { key: 'why', label: 'Explanation' }], rows: r.ignorableHere })) : null,
              r.recheck?.length ? h('div', { class: 'stack' }, h('h4', {}, 'Run these again'), h('ul', { class: 'g6-plain' }, r.recheck.map((x) => h('li', {}, x.test || String(x))))) : null,
            ),
          }),
        );
        return true;
      },
    });
  };
  const unsafe = async () => {
    await dialogForm({
      title: 'Try an unsafe input',
      description: 'Type something an attacker might send, such as markup or a database command. Nothing is stored. The answer says whether the service would accept it.',
      submitLabel: 'Try it',
      initial: { text: '<script>alert(1)</script>' },
      fields: [{ name: 'text', label: 'Text to try', type: 'textarea', rows: 4, required: true, maxLength: 2000 }],
      onSubmit: async (v) => {
        const r = await api.post('/v1/admin/b6/qa/unsafe-input-check', { text: v.text }, { quiet: true });
        const ok = String(r.outcome).startsWith('accepted');
        out.replaceChildren(banner({ kind: ok ? 'warn' : 'ok', title: ok ? 'The service would accept this' : 'The service refuses this', body: ok ? 'That is fine for ordinary text. If it was something dangerous, tell the developers.' : String(r.outcome).replace(/^refused:\s*/, ''), live: true }));
        return true;
      },
    });
  };
  const runStep = async (path, title, show) => {
    const r = await act(() => api.post(path, {}, { quiet: true }), { action: 'qa.verify' });
    if (r && r !== true) out.replaceChildren(card({ title, body: show(r) }));
  };
  const concurrency = () =>
    runStep('/v1/admin/b7/qa/concurrency', 'Two things at once', (r) =>
      h('div', { class: 'stack' }, verdict(r.ok, { passed: 'Everything held', failed: 'Something did not hold' }), table({ caption: 'What was tried', columns: [{ key: 'name', label: 'What was tried', render: (x) => ({ singleClaim: 'Two workers take the same job', idempotentEnqueue: 'The same job is sent twice', noDuplicateRows: 'Two submissions at once' }[x.name] || words(x.name)) }, { key: 'holds', label: 'Result', render: (x) => (x.holds ? chip('ok', 'Held') : chip('bad', 'Did not hold')) }], rows: Object.entries(r.scenarios).map(([name, v]) => ({ name, ...v })) })),
    );
  const access = () => runStep('/v1/admin/b6/qa/accessibility', 'Accessibility of the pages', (r) => h('div', { class: 'stack' }, verdict(r.ok, { passed: 'No problems found', failed: 'Problems found', count: r.findings?.length }), findings(r.findings, { key: 'rule', describe: (f) => `${f.file || f.page || ''}: ${f.problem || f.message || f.rule}` })));
  return h(
    'div',
    { class: 'stack stack-5' },
    h(
      'div',
      { class: 'g6-tools' },
      card({ title: 'Make sense of a test run', subtitle: 'Paste what a test run printed and see which failures matter.', body: button({ label: 'Paste a test run', onClick: classify }) }),
      card({ title: 'Try an unsafe input', subtitle: 'See whether the service refuses markup or database commands.', body: button({ label: 'Try an input', onClick: unsafe }) }),
      card({ title: 'Two things at once', subtitle: 'Sends the same work twice and checks it is done once.', body: button({ label: 'Run the check', onClick: concurrency }) }),
      card({ title: 'Accessibility of the pages', subtitle: 'Checks that every page can be used with a keyboard and a screen reader.', body: button({ label: 'Run the check', onClick: access }) }),
    ),
    out,
  );
}

function acceptanceTab(ctx) {
  return region(ctx, {
    load: async () => ({ acc: await api.get('/v1/admin/b7/qa/acceptance', { signal: ctx.signal, quiet: true }), runs: await api.get('/v1/admin/b7/qa/test-runs', { signal: ctx.signal, quiet: true }) }),
    render: ({ acc, runs }) =>
      h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs('Acceptance criteria are the things the school said must be true before the service is accepted, each checked by a person or by a test run. Test runs are recorded when someone runs the test suite and reports the result.'),
        figures([{ label: 'Criteria', value: String(acc.criteria) }, ...Object.entries(acc.byStatus || {}).map(([k, n]) => ({ label: words(k), value: String(n), tone: k === 'passed' ? 'ok' : k === 'failed' ? 'bad' : undefined })), { label: 'A test run is on record', value: acc.hasRecordedRun ? 'Yes' : 'No', tone: acc.hasRecordedRun ? 'ok' : 'warn' }]),
        card({ title: 'Acceptance criteria', body: acc.items?.length ? table({ caption: 'Acceptance criteria', filter: { placeholder: 'Find a criterion', keys: ['id', 'title', 'status'] }, columns: [{ key: 'id', label: 'Code', render: (x) => h('code', {}, x.id || x.code) }, { key: 'title', label: 'What must be true', render: (x) => x.title || x.criterion || x.text }, { key: 'status', label: 'State', render: (x) => chip(x.status === 'passed' ? 'ok' : x.status === 'failed' ? 'bad' : 'neutral', words(x.status || 'not_run')) }], rows: acc.items }) : h('p', { class: 'muted' }, 'No acceptance criteria have been loaded yet.') }),
        card({ title: 'Earlier test runs', body: runs.runs?.length ? table({ caption: 'Earlier test runs', columns: [{ key: 'at', label: 'When', render: (x) => when(x.at || x.created_at) }, { key: 'passed', label: 'Passed', num: true }, { key: 'failed', label: 'Failed', num: true, render: (x) => (x.failed ? chip('bad', String(x.failed)) : '0') }, { key: 'recorded_by', label: 'Recorded by', render: (x) => (x.recorded_by ? refCell(x.recorded_by) : '—') }], rows: runs.runs, initialSort: { key: 'at', dir: 'desc' } }) : h('p', { class: 'muted' }, 'No test run has been recorded.') }),
      ),
  });
}

route('/admin/integration/quality', {
  replaces: true,
  title: 'Quality checks',
  roles: ADMIN,
  code: 'FE-INT-007',
  nav: { group: 'Integration', label: 'Quality checks', icon: 'check', order: 7, groupOrder: 8 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Quality checks', lede: 'Is the service safe to run an exam on today? One list of checks with a verdict on each, and the tools to look further.' }),
      tabs({
        label: 'Quality',
        tabs: [
          { id: 'board', label: 'Before an exam', render: () => boardTab(ctx) },
          { id: 'perm', label: 'Permissions', render: () => permissionsTab(ctx) },
          { id: 'rev', label: 'Reviewers agree', render: () => reviewersTab(ctx) },
          { id: 'tools', label: 'Try it yourself', render: () => toolsTab(ctx) },
          { id: 'acc', label: 'Acceptance and test runs', render: () => acceptanceTab(ctx) },
        ],
      }),
    );
  },
});
