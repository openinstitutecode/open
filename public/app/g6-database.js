// MEASUR Proctoring frontend, Batch G6: Database health (FE-OPS-008) and Exam sessions (FE-OPS-009).
// They replace two generated pages. The generated Sessions page had a button for ending expired sessions that sent an empty request,
// and the server treats an empty request as a rehearsal that changes nothing, so the button never ended a session. It also
// asked for a session id typed from memory. These pages show what would change first, then do it on a second, clearly marked
// step; they list sessions so one can be chosen; and the database page tells an administrator what to do about each finding
// instead of printing it.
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
  timeline,
  ADMIN,
  when,
  whenBoth,
  statusPill,
  figures,
  confirmDialog,
  region,
  findings,
  verdict,
  detailButton,
  panelTitle,
  note,
  words,
  plural,
  bytes,
  ms,
  percent,
  act,
  segmented,
  empty,
  groupBy,
  refCell,
  whatThisIs,
  gauge,
  announce,
} from './g6-kit.js';
import { copyButton } from './g1-ui.js';

/* ───────────── plain words ───────────── */
const TABLE_WORDS = {
  proctoring_sessions: 'Exam sessions',
  proctoring_evidence: 'Evidence files',
  proctoring_audit_logs: 'Audit entries',
  proctoring_events: 'Events during exams',
  b5_events: 'Messages between parts',
  b5_jobs: 'Background jobs',
  b5_notifications: 'Messages to people',
  b5_session_transitions: 'Session state changes',
};
const tableWord = (t) => TABLE_WORDS[t] || words(String(t).replace(/^(b\d+|proctoring)_/, ''));

const STATE_WORDS = {
  waiting: 'Waiting to start',
  admitted: 'Let in',
  active: 'Writing the exam',
  paused: 'Paused',
  locked: 'Locked by an invigilator',
  disconnected: 'Disconnected',
  submitted: 'Submitted',
  closed: 'Finished',
  abandoned: 'Left without finishing',
  terminated: 'Ended by staff',
};
const stateWord = (s) => STATE_WORDS[s] || words(s);
const STATE_TONE = { active: 'ok', waiting: 'info', admitted: 'info', paused: 'warn', locked: 'warn', disconnected: 'warn', submitted: 'ok', closed: 'neutral', abandoned: 'neutral', terminated: 'bad' };
const stateChip = (s) => chip(STATE_TONE[s] || 'neutral', stateWord(s));

const CHECK_WORDS = {
  unindexed_foreign_key: 'No index for a link between tables',
  missing_index: 'Missing index',
  duplicate_index: 'Duplicate index',
  session_without_exam: 'Session with no exam',
  evidence_without_session: 'Evidence with no session',
  submitted_without_time: 'Submitted but no submit time',
  active_after_deadline: 'Still active after the deadline',
};
const checkWord = (k) => CHECK_WORDS[k] || words(k);

/* ═══════════════════════════ database ═══════════════════════════ */

function readinessTab(ctx) {
  return region(ctx, {
    load: async () => {
      const [pre, drift, pool] = await Promise.all([
        api.get('/v1/admin/db/preflight', { signal: ctx.signal, quiet: true }),
        api.get('/v1/admin/db/drift', { signal: ctx.signal, quiet: true }),
        api.get('/v1/admin/b7/db/pool', { signal: ctx.signal, quiet: true }),
      ]);
      return { pre, drift, pool };
    },
    render: ({ pre, drift, pool }) => {
      const latest = pool.check?.latest || {};
      const obs = pool.observability || {};
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Ready to update', value: pre.ok ? 'Yes' : 'No', tone: pre.ok ? 'ok' : 'bad', hint: pre.ok ? 'Nothing blocks an update.' : 'Something blocks an update.' },
          { label: 'Waiting updates', value: String(pre.pending?.length || 0), hint: 'Changes to the database that have not run yet.' },
          { label: 'Matches the plan', value: drift.ok ? 'Yes' : 'No', tone: drift.ok ? 'ok' : 'bad', hint: drift.ok ? 'The database has exactly what the code expects.' : 'The database differs from what the code expects.' },
          { label: 'Connections free', value: latest.max ? `${latest.idle} of ${latest.max}` : '—' },
        ]),
        card({
          title: 'Is the database ready for the next update?',
          subtitle: 'Checked before any update so a half-finished change cannot reach an exam.',
          body: h(
            'div',
            { class: 'stack' },
            verdict(pre.ok, { passed: 'Ready', failed: 'Not ready' }),
            pre.pending?.length ? h('div', {}, h('h4', {}, 'Updates waiting to run'), h('ul', { class: 'g6-plain' }, pre.pending.map((p) => h('li', {}, typeof p === 'string' ? p : p.name || p.id || JSON.stringify(p))))) : null,
            findings(pre.problems, { key: 'none', tone: 'bad', title: 'Problems', clean: 'No problems.', describe: (p) => (typeof p === 'string' ? p : p.problem || p.message || JSON.stringify(p)) }),
            pre.warnings?.length ? findings(pre.warnings, { key: 'none', tone: 'warn', title: 'Warnings', describe: (p) => (typeof p === 'string' ? p : p.message || JSON.stringify(p)) }) : null,
          ),
        }),
        card({
          title: 'Does the database match what the code expects?',
          subtitle: 'A table or column that was changed by hand, or an update that was skipped, shows up here.',
          body: h('div', { class: 'stack' }, verdict(drift.ok, { passed: 'Matches', failed: 'Differs', count: drift.drift?.length }), findings(drift.drift, { key: 'kind', tone: 'bad', title: 'Differences', clean: 'No differences found.', describe: (d) => (typeof d === 'string' ? d : [d.table, d.column, d.problem || d.detail || d.kind].filter(Boolean).join(': ')) })),
        }),
        card({
          title: 'Connections to the database',
          subtitle: 'The service keeps a fixed number of connections open. When they are all busy, requests wait.',
          body: h(
            'div',
            { class: 'stack' },
            latest.max ? gauge({ label: 'Connections in use', value: (latest.total || 0) - (latest.idle || 0), max: latest.max, warnAt: 0.6, badAt: 0.85, hint: latest.waiting ? `${plural(latest.waiting, 'request')} waiting for one.` : 'Nobody is waiting.' }) : null,
            obs.samples
              ? factGridOf([
                  ['Samples taken', String(obs.samples)],
                  ['Busiest moment', `${obs.utilisationPercent?.max ?? 0}% in use`],
                  ['Typical high', `${obs.utilisationPercent?.p95 ?? 0}% in use`],
                  ['Time with people waiting', `${obs.shareOfSamplesWithWaiters ?? 0}%`],
                  ['Longest queue', String(obs.peakWaiting ?? 0)],
                ])
              : note('No samples yet. Use “Measure size now” on the Size tab to take one.'),
            obs.advice ? whatThisIs(obs.advice, { kind: obs.sli >= 99 ? 'info' : 'warn' }) : null,
          ),
        }),
      );
    },
  });
}

function factGridOf(pairs) {
  return h('dl', { class: 'g6-pairs' }, pairs.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
}

/* ───────────── speed ───────────── */
function speedTab(ctx) {
  return region(ctx, {
    every: 45000,
    load: () => api.get('/v1/admin/db/slow-queries', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const top = d.top || [];
      const slow = d.slow || [];
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Counted as slow', value: ms(d.thresholdMs), hint: 'A question to the database that takes longer than this.' },
          { label: 'Slow ones seen', value: String(slow.length), tone: slow.length ? 'warn' : 'ok' },
          { label: 'Slowest on average', value: top[0] ? ms(top.slice().sort((a, b) => b.avgMs - a.avgMs)[0].avgMs) : '—' },
        ]),
        slow.length
          ? card({
              title: 'Slow questions',
              subtitle: 'Each took longer than the limit at least once.',
              body: table({
                caption: 'Slow database questions',
                columns: [
                  { key: 'statement', label: 'Question', render: (r) => h('code', { class: 'g6-wrap' }, r.statement) },
                  { key: 'ms', label: 'Took', num: true, sort: true, render: (r) => ms(r.ms ?? r.durationMs) },
                  { key: 'at', label: 'When', render: (r) => when(r.at) },
                ],
                rows: slow,
              }),
            })
          : whatThisIs('Nothing has been slower than the limit since the service started.', { kind: 'ok' }),
        card({
          title: 'Busiest questions',
          subtitle: 'The ten the service asks most or spends longest on. Times are in milliseconds.',
          body: table({
            caption: 'Busiest database questions',
            initialSort: { key: 'totalMs', dir: 'desc' },
            columns: [
              { key: 'statement', label: 'Question', render: (r) => h('code', { class: 'g6-wrap' }, r.statement) },
              { key: 'calls', label: 'Times asked', num: true, sort: true },
              { key: 'totalMs', label: 'Time spent in all', num: true, sort: true, render: (r) => ms(r.totalMs) },
              { key: 'avgMs', label: 'Each time', num: true, sort: true, render: (r) => ms(r.avgMs) },
              { key: 'maxMs', label: 'Worst time', num: true, sort: true, render: (r) => ms(r.maxMs) },
              { key: 'slowCalls', label: 'Slow times', num: true, sort: true, render: (r) => (r.slowCalls ? chip('warn', String(r.slowCalls)) : '0') },
            ],
            rows: top,
          }),
        }),
      );
    },
  });
}

/* ───────────── indexes ───────────── */
const suggestion = (f) => `CREATE INDEX IF NOT EXISTS idx_${f.table}_${f.column} ON ${f.table} (${f.column});`;

function indexTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/admin/db/indexes', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const list = d.findings || [];
      const byTable = [...groupBy(list, (f) => f.table)].map(([t, fs]) => ({ table: t, columns: fs.map((f) => f.column), items: fs }));
      const all = list.map(suggestion).join('\n');
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Result', value: d.ok ? 'Every link is indexed' : `${list.length} links without an index`, tone: d.ok ? 'ok' : 'warn' },
          { label: 'Tables affected', value: String(byTable.length) },
        ]),
        whatThisIs('A link between two tables without an index makes the database read the whole table every time it follows the link. It is harmless on a small database and slow on a large one. Adding an index changes the database, so it goes through an update, not through this page.'),
        byTable.length
          ? card({
              title: 'Where an index is missing',
              actions: [copyButton(all, { label: 'Copy all as one script' })],
              body: table({
                caption: 'Links without an index',
                filter: { placeholder: 'Find a table', keys: ['table'] },
                columns: [
                  { key: 'table', label: 'Table', sort: true, render: (r) => h('strong', {}, tableWord(r.table)), },
                  { key: 'columns', label: 'Link column', render: (r) => h('span', { class: 'g6-needs' }, r.columns.map((c) => h('code', {}, c))) },
                  { key: 'script', label: 'Script that adds it', render: (r) => h('code', { class: 'g6-wrap small' }, r.items.map(suggestion).join('  ')) },
                  { key: 'copy', label: '', render: (r) => copyButton(r.items.map(suggestion).join('\n'), { label: 'Copy' }) },
                ],
                rows: byTable,
              }),
            })
          : null,
      );
    },
  });
}

/* ───────────── size and growth ───────────── */
function sizeTab(ctx) {
  const host = region(ctx, {
    load: async () => {
      const g = await api.get('/v1/admin/db/capacity/growth?days=14', { signal: ctx.signal, quiet: true });
      return { g };
    },
    render: ({ g }, helpers, el) => {
      const measure = async () => {
        const s = await act(() => api.post('/v1/admin/db/capacity', {}, { quiet: true }), { success: 'Size measured.' });
        if (s && s !== true) { latest.replaceChildren(sampleView(s)); }
      };
      const latest = h('div', { 'aria-live': 'polite' });
      return h(
        'div',
        { class: 'stack stack-5' },
        panelTitle('How big it is and how fast it grows', button({ label: 'Measure size now', icon: 'refresh', variant: 'primary', onClick: measure })),
        latest,
        g.enough
          ? h(
              'div',
              { class: 'stack stack-5' },
              figures([
                { label: 'Samples in 14 days', value: String(g.samples) },
                { label: 'Evidence added a day', value: bytes(g.evidenceBytesPerDay) },
                { label: 'Days until the disk is full', value: g.daysUntilVolumeFull === null ? 'Not growing' : String(g.daysUntilVolumeFull), tone: g.daysUntilVolumeFull !== null && g.daysUntilVolumeFull < 30 ? 'bad' : g.daysUntilVolumeFull !== null && g.daysUntilVolumeFull < 90 ? 'warn' : 'ok', hint: 'At the current speed.' },
              ]),
              card({
                title: 'New rows a day',
                body: table({
                  caption: 'Growth by table',
                  initialSort: { key: 'perDay', dir: 'desc' },
                  columns: [
                    { key: 'name', label: 'What', render: (r) => tableWord(r.name) },
                    { key: 'perDay', label: 'New rows a day', num: true, sort: true, render: (r) => (r.perDay > 0 ? `+${r.perDay}` : String(r.perDay)) },
                  ],
                  rows: Object.entries(g.rowsPerDay || {}).map(([name, perDay]) => ({ name, perDay })),
                }),
              }),
            )
          : whatThisIs(`There are ${g.samples} size samples so far. Growth needs at least two, taken some time apart. Choose “Measure size now” now and again later, or let the scheduled job do it.`),
      );
    },
  });
  return host;
}

function sampleView(s) {
  const rows = Object.entries(s.tables || {}).filter(([k]) => !k.startsWith('_')).map(([name, n]) => ({ name, n }));
  return card({
    title: 'Measured just now',
    body: h(
      'div',
      { class: 'stack stack-5' },
      figures([
        { label: 'Database size', value: bytes(s.tables?._dbBytes) },
        { label: 'Evidence kept', value: bytes(s.evidenceBytes) },
        { label: 'Disk still free', value: s.diskFreeBytes == null ? 'Not reported' : bytes(s.diskFreeBytes) },
        { label: 'Connections in use', value: `${s.poolUtilisation ?? 0}%` },
      ]),
      table({
        caption: 'Rows in each large table',
        columns: [
          { key: 'name', label: 'What', render: (r) => tableWord(r.name) },
          { key: 'n', label: 'Rows', num: true, sort: true, render: (r) => (r.n === null ? 'Could not count' : fmt.number(r.n)) },
        ],
        rows,
      }),
    ),
  });
}

/* ───────────── integrity ───────────── */
function checkCard(ctx, { title, subtitle, run, label, describe }) {
  const out = h('div', { 'aria-live': 'polite' });
  const go = async () => {
    const r = await act(run, { success: 'Check finished.' });
    if (!r || r === true) return;
    out.replaceChildren(
      h(
        'div',
        { class: 'stack' },
        verdict(r.ok, { passed: 'Nothing wrong found', failed: 'Problems found', count: r.findings?.length }),
        findings(r.findings, {
          tone: 'warn',
          describe: describe || ((f) => `${plural(f.count, 'record')}${f.note ? `. ${f.note}` : ''}`),
          word: checkWord,
          clean: 'Nothing wrong found.',
        }),
        r.findings?.some((f) => f.ids?.length) ? h('details', { class: 'g6-ids' }, h('summary', {}, 'Show the first few records affected'), h('ul', { class: 'g6-plain' }, r.findings.flatMap((f) => (f.ids || []).slice(0, 10).map((id) => h('li', {}, `${checkWord(f.kind)}: `, h('code', {}, id)))))) : null,
      ),
    );
  };
  return card({ title, subtitle, actions: [button({ label, variant: 'primary', onClick: go })], body: out });
}

function integrityTab(ctx) {
  const rel = region(ctx, {
    load: async () => {
      const [r, d] = await Promise.all([api.get('/v1/admin/b7/db/referential', { signal: ctx.signal, quiet: true }), api.get('/v1/admin/b7/db/duplicates', { signal: ctx.signal, quiet: true })]);
      return { r, d };
    },
    render: ({ r, d }) =>
      h(
        'div',
        { class: 'stack stack-5' },
        card({
          title: 'Do the links between tables hold?',
          subtitle: `${r.checked} links were checked just now.`,
          body: h('div', { class: 'stack' }, verdict(r.ok, { passed: 'All links hold', failed: 'Some records point at nothing', count: r.withOrphans?.length }), findings(r.withOrphans, { key: 'none', describe: (o) => (typeof o === 'string' ? o : `${tableWord(o.table || o.child)} has ${plural(o.count || o.orphans || 0, 'record')} pointing at something that no longer exists`) }), findings(r.errors, { key: 'none', tone: 'bad', title: 'Checks that could not run', clean: '', describe: (e) => (typeof e === 'string' ? e : e.error || JSON.stringify(e)) })),
        }),
        card({
          title: 'Is anything recorded twice?',
          subtitle: `${d.checked} places that must hold each thing once were checked.`,
          body: h('div', { class: 'stack' }, verdict(d.ok, { passed: 'No repeats', failed: 'Repeats found', count: d.duplicates?.length }), findings(d.duplicates, { key: 'none', describe: (o) => (typeof o === 'string' ? o : `${tableWord(o.table)}: ${plural(o.count || o.copies || 2, 'copy', 'copies')} of ${o.key || o.value || 'one record'}`) })),
        }),
      ),
  });
  return h(
    'div',
    { class: 'stack stack-5' },
    rel,
    checkCard(ctx, { title: 'Records that lost their parent', subtitle: 'Finds evidence with no session, sessions with no exam, and similar. Safe to run at any time; it only reads.', run: () => api.post('/v1/admin/db/orphans', {}, { quiet: true }), label: 'Look for lost records' }),
    checkCard(ctx, { title: 'Records that disagree with each other', subtitle: 'For example a session marked submitted with no submit time. Safe to run at any time; it only reads.', run: () => api.post('/v1/admin/db/consistency', {}, { quiet: true }), label: 'Check records agree' }),
    checkCard(ctx, { title: 'School portal and exam records', subtitle: 'Compares what the school portal sent with what the exam service holds.', run: () => api.get('/v1/admin/b7/db/reconcile', { quiet: true }), label: 'Compare with the school portal', describe: (f) => (f.detail || f.note || (f.count ? plural(f.count, 'record') : words(f.kind))) }),
  );
}

route('/admin/platform/database', {
  replaces: true,
  title: 'Database health',
  roles: ADMIN,
  code: 'FE-OPS-008',
  nav: { group: 'Platform', label: 'Database', icon: 'database', order: 4, groupOrder: 6 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Database health', lede: 'Whether the database is ready, how fast it answers, whether anything is missing or recorded twice, and how fast it is growing.' }),
      tabs({
        label: 'Database',
        tabs: [
          { id: 'ready', label: 'Readiness', render: () => readinessTab(ctx) },
          { id: 'speed', label: 'Speed', render: () => speedTab(ctx) },
          { id: 'indexes', label: 'Indexes', render: () => indexTab(ctx) },
          { id: 'size', label: 'Size and growth', render: () => sizeTab(ctx) },
          { id: 'integrity', label: 'Records agree', render: () => integrityTab(ctx) },
        ],
      }),
    );
  },
});

/* ═══════════════════════════ sessions ═══════════════════════════ */

async function openSession(s) {
  const [hist, ints] = await Promise.all([api.get(`/v1/admin/sessions/${encodeURIComponent(s.id)}/history`, { quiet: true }), api.get(`/v1/admin/sessions/${encodeURIComponent(s.id)}/interventions`, { quiet: true }).catch(() => null)]);
  drawer({
    title: `Session of ${s.student_ref || 'a candidate'}`,
    description: `${s.exam_id}, attempt ${s.attempt_no ?? 1}`,
    size: 'lg',
    body: h(
      'div',
      { class: 'stack stack-5' },
      h('div', { class: 'cluster' }, stateChip(hist.currentState || s.state), refCell(s.id)),
      kv([
        ['Let in', s.admitted_at ? whenBoth(s.admitted_at) : '—'],
        ['Started', s.started_at ? whenBoth(s.started_at) : '—'],
        ['Time runs out', s.deadline_at ? whenBoth(s.deadline_at) : '—'],
        ['Submitted', s.submitted_at ? whenBoth(s.submitted_at) : '—'],
      ]),
      h('h3', {}, 'Every change of state'),
      timeline((hist.transitions || []).map((t) => ({ at: t.at, title: `${stateWord(t.from)} → ${stateWord(t.to)}` })), { empty: 'Nothing has changed yet.' }),
      h('h3', {}, 'What staff did'),
      ints ? timeline((ints.interventions || []).map((i) => ({ at: i.at, title: words(i.action), body: [i.role ? words(i.role) : '', i.reason].filter(Boolean).join('. '), tone: undefined })), { empty: 'Staff have not stepped in.' }) : h('p', { class: 'muted' }, 'You do not have permission to see staff actions.'),
    ),
  });
}

function listTab(ctx) {
  const state = { state: '' };
  const holder = h('div', {});
  const draw = () => {
    const view = region(ctx, {
      every: 20000,
      load: () => api.get(`/v1/admin/sessions?limit=100${state.state ? `&state=${state.state}` : ''}`, { signal: ctx.signal, quiet: true }),
      isEmpty: (d) => !d.items?.length && !state.state,
      emptyState: { icon: 'monitor', title: 'No sessions yet', message: 'Sessions appear when candidates are let into an exam.' },
      render: (d) => {
        const c = d.counts || {};
        return h(
          'div',
          { class: 'stack stack-5' },
          figures([
            { label: 'Writing now', value: String(c.active || 0), tone: 'ok' },
            { label: 'Waiting or let in', value: String((c.waiting || 0) + (c.admitted || 0)) },
            { label: 'Paused, locked or offline', value: String((c.paused || 0) + (c.locked || 0) + (c.disconnected || 0)), tone: (c.paused || 0) + (c.locked || 0) + (c.disconnected || 0) ? 'warn' : undefined },
            { label: 'Finished', value: String((c.submitted || 0) + (c.closed || 0) + (c.abandoned || 0) + (c.terminated || 0)) },
          ]),
          table({
            caption: 'Sessions, most recent first',
            exportName: 'sessions',
            filter: { placeholder: 'Find by candidate or exam', keys: ['student_ref', 'exam_id'] },
            onRowClick: (r) => openSession(r),
            empty: { icon: 'monitor', title: 'No sessions in this state' },
            columns: [
              { key: 'student_ref', label: 'Candidate', sort: true, render: (r) => h('strong', {}, r.student_ref) },
              { key: 'exam_id', label: 'Exam', sort: true },
              { key: 'state', label: 'State', sort: true, render: (r) => stateChip(r.state) },
              { key: 'started_at', label: 'Started', sort: true, render: (r) => (r.started_at ? when(r.started_at) : h('span', { class: 'faint' }, '—')) },
              { key: 'deadline_at', label: 'Time runs out', sort: true, render: (r) => (r.deadline_at ? when(r.deadline_at, { future: true }) : h('span', { class: 'faint' }, '—')) },
            ],
            rows: d.items,
          }),
        );
      },
    });
    holder.replaceChildren(view);
  };
  draw();
  return h(
    'div',
    { class: 'stack stack-5' },
    segmented({ label: 'Show', options: [{ value: '', label: 'All' }, { value: 'active', label: 'Writing' }, { value: 'paused', label: 'Paused' }, { value: 'locked', label: 'Locked' }, { value: 'disconnected', label: 'Offline' }, { value: 'submitted', label: 'Submitted' }], value: '', onChange: (v) => { state.state = v; draw(); } }),
    holder,
  );
}

/* ───────────── tidy-up ───────────── */
function expiredTab(ctx) {
  const host = region(ctx, {
    load: () => api.post('/v1/admin/b7/sessions/expiry-reconcile', { dryRun: true }, { quiet: true }),
    render: (r) => {
      const due = r.expired || [];
      const held = r.held || [];
      const end = async () => {
        const ok = await confirmDialog({ title: `End ${plural(due.length, 'session')} now?`, consequence: 'Each candidate’s answers so far are kept and submitted. Their time ran out, so they cannot write any more. This cannot be undone.', confirmLabel: `End ${plural(due.length, 'session')}`, danger: true });
        if (!ok) return;
        const out = await act(() => api.post('/v1/admin/b7/sessions/expiry-reconcile', { dryRun: false }, { quiet: true }), { action: 'sessions.reconcile' });
        if (out && out !== true) {
          toast(out.failed?.length ? `${out.expired.length} ended, ${out.failed.length} could not be ended.` : `${plural(out.expired.length, 'session')} ended.`, { kind: out.failed?.length ? 'bad' : undefined });
          await host.reload();
        }
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Past their time', value: String(due.length), tone: due.length ? 'warn' : 'ok', hint: 'Still open although the time ran out.' },
          { label: 'Left alone', value: String(held.length), hint: 'Paused, so the clock is stopped.' },
        ]),
        whatThisIs('This list is only a preview. Nothing changes until you choose “End these sessions now”. Sessions that are paused are never ended here, because their clock is stopped.'),
        due.length
          ? card({
              title: 'Would be ended',
              actions: [button({ label: 'End these sessions now', variant: 'danger', onClick: end })],
              body: table({
                caption: 'Sessions past their time',
                columns: [
                  { key: 'id', label: 'Session', render: (x) => refCell(x.id) },
                  { key: 'deadline', label: 'Time ran out', sort: true, render: (x) => whenBoth(x.deadline) },
                ],
                rows: due,
                initialSort: { key: 'deadline', dir: 'asc' },
              }),
            })
          : card({ title: 'Nothing is past its time', body: h('p', { class: 'g6-clean' }, 'Every open session is still within its time.') }),
        held.length ? card({ title: 'Paused, left alone', body: table({ caption: 'Paused sessions', columns: [{ key: 'id', label: 'Session', render: (x) => refCell(x.id) }, { key: 'reason', label: 'Why', render: (x) => words(x.reason) }], rows: held }) }) : null,
      );
    },
  });
  return host;
}

function unfinishedTab(ctx) {
  const host = region(ctx, {
    every: 30000,
    load: () => api.get('/v1/admin/b7/sessions/finalization', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const a = d.submissionWithoutState || [];
      const b = d.submittedNotClosed || [];
      const repair = async (row) => {
        const ok = await confirmDialog({ title: 'Finish this session properly?', consequence: 'The session is moved to its correct final state and the repair is written to the audit log. Nothing the candidate wrote is changed.', confirmLabel: 'Repair it' });
        if (!ok) return;
        await act(() => api.post(`/v1/admin/b7/sessions/${encodeURIComponent(row.id)}/finalization-repair`, {}, { quiet: true }), { success: 'Repaired.', reload: () => host.reload(), action: 'sessions.reconcile' });
      };
      const cols = (what) => [
        { key: 'id', label: 'Session', render: (x) => refCell(x.id) },
        { key: 'state', label: 'State now', render: (x) => (x.state ? stateChip(x.state) : stateChip('submitted')) },
        { key: 'what', label: 'What is wrong', render: () => what },
        { key: 'fix', label: '', render: (x) => button({ label: 'Repair', size: 'sm', onClick: () => repair(x) }) },
      ];
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Answers received but not marked submitted', value: String(a.length), tone: a.length ? 'bad' : 'ok' },
          { label: 'Submitted but never finished', value: String(b.length), tone: b.length ? 'warn' : 'ok' },
        ]),
        card({ title: 'The candidate submitted, but the session says otherwise', subtitle: 'A submission arrived and the session did not record it. These matter most: the candidate may think they are done.', body: a.length ? table({ caption: 'Submissions with no submitted state', columns: cols('A submission is on file but the session was not marked submitted.'), rows: a }) : h('p', { class: 'g6-clean' }, 'None found.') }),
        card({ title: 'Submitted, but the session never closed', subtitle: 'Harmless for the candidate, but the session stays on the live board.', body: b.length ? table({ caption: 'Submitted sessions that never closed', columns: cols('Submitted, but not closed.'), rows: b }) : h('p', { class: 'g6-clean' }, 'None found.') }),
      );
    },
  });
  return host;
}

function rulesTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/admin/sessions/transition-rules', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const rows = Object.entries(d.transitions || {}).map(([from, to]) => ({ from, to }));
      const run = async () => {
        const r = await act(() => api.post('/v1/admin/sessions/reconcile', {}, { quiet: true }), { success: 'Check finished.' });
        if (r && r !== true) out.replaceChildren(h('div', { class: 'stack' }, verdict(r.ok, { passed: 'Every session is in a consistent state', failed: 'Some sessions are inconsistent', count: r.findings?.length }), findings(r.findings, { word: checkWord, describe: (f) => `${plural(f.count, 'session')}${f.note ? `. ${f.note}` : ''}` })));
      };
      const out = h('div', { 'aria-live': 'polite' });
      return h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs('A session can only move between states in the ways listed here. Anything else is refused, so a session cannot jump from “waiting” to “submitted”.'),
        table({
          caption: 'Where a session can go next',
          columns: [
            { key: 'from', label: 'From', render: (r) => stateChip(r.from) },
            { key: 'to', label: 'It can go to', render: (r) => h('span', { class: 'g6-needs' }, r.to.map((s) => stateChip(s))) },
          ],
          rows,
        }),
        card({ title: 'Check every session against these rules', subtitle: 'Looks for sessions in a state they should not be in. It only reads.', actions: [button({ label: 'Check sessions', variant: 'primary', onClick: run })], body: out }),
      );
    },
  });
}

route('/admin/platform/sessions', {
  replaces: true,
  title: 'Exam sessions',
  roles: ADMIN,
  code: 'FE-OPS-009',
  nav: { group: 'Platform', label: 'Exam sessions', icon: 'monitor', order: 5, groupOrder: 6 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Exam sessions', lede: 'Every session, the ones whose time has run out, and the ones that did not finish properly.' }),
      tabs({
        label: 'Sessions',
        tabs: [
          { id: 'all', label: 'Sessions', render: () => listTab(ctx) },
          { id: 'expired', label: 'Past their time', render: () => expiredTab(ctx) },
          { id: 'unfinished', label: 'Did not finish properly', render: () => unfinishedTab(ctx) },
          { id: 'rules', label: 'Rules and check', render: () => rulesTab(ctx) },
        ],
      }),
    );
  },
});
