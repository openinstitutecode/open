// MEASUR Proctoring frontend, Batch G6: Speed checks (FE-INT-008) and Operations tools (FE-INT-009).
// They replace two generated pages. On Speed checks the generated page offered fourteen test buttons that return raw numbers, none of them with
// a statement of what a good result is, and its "Not during an exam" warning was a heading rather than something that stopped a test being
// started during one. On Operations tools, "Check a backup restores" and "Practise a restore" sent an empty request and the server answers 400
// ("dir required"), and "Quarantine orphaned evidence" ran for real with a single click; the server only rehearses unless told otherwise, so the
// page now shows what would be moved first and moves nothing until a second, confirmed step.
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
  bytes,
  ms,
  percent,
  act,
  inDialog,
  empty,
  refCell,
  whatThisIs,
  gauge,
  announce,
} from './g6-kit.js';
import { lineChart, barChart } from './g1-charts.js';

/* ───────────── is an exam running? ───────────── */
/** Heavy tests slow the service. Ask how many sessions are being written right now, so a test is refused during an exam. */
async function liveExams() {
  try {
    const r = await api.get('/v1/admin/sessions?state=active&limit=1', { quiet: true });
    return Number(r.counts?.active || 0);
  } catch {
    return 0;
  }
}

/** Runs a heavy test, after checking that no exam is being written and asking the administrator to confirm. */
async function runHeavy({ title, what, path, body = {} }) {
  const live = await liveExams();
  if (live > 0) {
    await confirmDialog({
      title: 'An exam is being written',
      consequence: `${plural(live, 'candidate')} ${live === 1 ? 'is' : 'are'} writing right now. This test makes the service work hard and could slow their exam. Come back when nobody is writing.`,
      confirmLabel: 'Understood',
      cancelLabel: 'Close',
    });
    return null;
  }
  const ok = await confirmDialog({ title: `Run “${title}”?`, consequence: `${what} It takes a few seconds and nothing real is changed.`, confirmLabel: 'Run it' });
  if (!ok) return null;
  return act(() => api.post(path, body, { quiet: true }), { action: 'perf.run' });
}

/* ═══════════════════════════ speed checks ═══════════════════════════ */

const TESTS = {
  connection_sizing: ['Is the pool of database connections big enough?', 'Measures how long common database questions take under load.'],
  profile: ['Where does the time go?', 'Profiles typical requests to find the slowest steps.'],
  upload_throughput: ['How fast can evidence be uploaded?', 'Uploads test files in parallel and times them.'],
  media_load: ['How many video streams can it carry?', 'Opens many test streams and watches for dropped ones.'],
  ai_intake: ['How many AI readings can it take in?', 'Sends a flood of AI results and checks none are lost.'],
  dashboard_load: ['Can the live board keep up with many invigilators?', 'Opens many boards at once.'],
  index_performance: ['Are the database indexes doing their job?', 'Times queries with and without indexes.'],
  bounded_memory: ['Does memory stay flat under load?', 'Runs a long burst and watches memory.'],
  connection_leak: ['Are database connections returned?', 'Checks that none are left open after a burst.'],
  stateless_scaling: ['Can a second copy of the service share the work?', 'Checks that nothing is kept only in one copy’s memory.'],
  shared_state: ['Do two copies agree?', 'Checks that two copies see the same data.'],
  cache_correctness: ['Is anything stale?', 'Checks that cached answers are never out of date.'],
  failure_under_load: ['Does it fail gently when pushed too hard?', 'Pushes past the limit and checks it recovers.'],
  load_soak: ['Does it stay healthy over a long period?', 'A long run at moderate load.'],
};
const kebab = (s) => s.replace(/_/g, '-');

function readyTab(ctx) {
  const out = h('div', { 'aria-live': 'polite' });
  const host = region(ctx, {
    load: () => api.get('/v1/admin/b6/perf/report', { signal: ctx.signal, quiet: true }),
    render: (r) => {
      const run = async (name) => {
        const [title, what] = TESTS[name] || [words(name), 'Runs this test.'];
        const res = await runHeavy({ title, what, path: `/v1/admin/b6/perf/${kebab(name)}` });
        if (res && res !== true) {
          const okv = res.ok ?? res.passed ?? res.holds ?? null;
          out.replaceChildren(card({ title, subtitle: 'Result of the test you just ran.', body: h('div', { class: 'stack' }, okv === null ? null : verdict(!!okv, { passed: 'Passed', failed: 'Did not pass' }), detailButton(title, res, 'Show the numbers')) }));
          await host.reload();
        }
      };
      const never = r.notRunInWindow || [];
      return h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs(r.statement || 'These tests show whether the service can carry the load of an exam. A result is only meaningful if it is recent, so tests not run in the last 30 days count as not checked.'),
        figures([
          { label: 'Window', value: `${r.windowDays} days` },
          { label: 'Tests run in the window', value: String(r.runs) },
          { label: 'Failing', value: String(r.failing?.length || 0), tone: r.failing?.length ? 'bad' : 'ok' },
          { label: 'Slow spots found', value: String(r.bottlenecks?.length || 0), tone: r.bottlenecks?.length ? 'warn' : 'ok' },
          { label: 'Not run in the window', value: String(never.length), tone: never.length ? 'warn' : 'ok' },
        ]),
        out,
        r.failing?.length ? card({ title: 'Failing', body: findings(r.failing, { key: 'none', tone: 'bad', describe: (f) => (typeof f === 'string' ? f : f.detail || f.name || JSON.stringify(f)) }) }) : null,
        r.bottlenecks?.length ? card({ title: 'Slow spots', body: findings(r.bottlenecks, { key: 'none', describe: (f) => (typeof f === 'string' ? f : f.detail || f.name || JSON.stringify(f)) }) }) : null,
        card({
          title: 'Not checked recently',
          subtitle: 'Each is a test the service can run on itself. They use a spare copy of the data, so nothing real is changed, but they use a lot of the machine, so they are refused while an exam is being written.',
          body: never.length
            ? h('div', { class: 'g6-tools' }, never.map((name) => card({ title: TESTS[name]?.[0] || words(name), subtitle: TESTS[name]?.[1], body: button({ label: 'Run this test', size: 'sm', onClick: () => run(name) }) })))
            : h('p', { class: 'g6-clean' }, 'Every test has been run within the window.'),
        }),
        (r.sections || []).length ? card({ title: 'What the recent runs found', body: table({ caption: 'Recent runs', columns: [{ key: 'name', label: 'Test', render: (x) => TESTS[x.name]?.[0] || words(x.name || x.section) }, { key: 'ok', label: 'Result', render: (x) => (x.ok === false ? chip('bad', 'Failed') : chip('ok', 'Passed')) }, { key: 'at', label: 'When', render: (x) => (x.at ? when(x.at) : '—') }], rows: r.sections }) }) : null,
      );
    },
  });
  return host;
}

/* ───────────── benchmarks ───────────── */
function benchTab(ctx) {
  const host = region(ctx, {
    load: () => api.get('/v1/admin/b7/perf/benchmarks', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const NAMES = { sha256_4k: 'Fingerprinting 4 KB of data', hmac_sign: 'Signing a message', json_roundtrip: 'Reading and writing a record', uuid_gen: 'Making a unique id', regex_scan: 'Scanning text for patterns', sort_1k: 'Sorting a thousand items' };
      const run = async (label) => {
        const res = await runHeavy({ title: label === 'baseline' ? 'Record a baseline' : 'Run the benchmarks', what: label === 'baseline' ? 'Measures how fast common small operations are on this machine and keeps the result as the standard later runs are compared against.' : 'Measures the same operations again and compares with the baseline.', path: '/v1/admin/b7/perf/benchmarks', body: { label } });
        if (res && res !== true) await host.reload();
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs('Benchmarks time small, fixed pieces of work on this machine. The first run is kept as the baseline; later runs are compared with it. A run that is much slower than the baseline means the machine or an update made the service slower.'),
        h('div', { class: 'g6-actions-row' }, button({ label: 'Record a baseline', onClick: () => run('baseline') }), button({ label: 'Run and compare', variant: 'primary', onClick: () => run('current') })),
        d.regressions?.length ? banner({ kind: 'bad', title: `${plural(d.regressions.length, 'operation')} slower than the baseline`, body: d.regressions.map((r) => NAMES[r.name] || words(r.name)).join(', '), live: false }) : null,
        table({
          caption: 'Benchmarks against the baseline',
          columns: [
            { key: 'name', label: 'What is timed', render: (r) => h('strong', {}, NAMES[r.name] || words(r.name)) },
            { key: 'status', label: 'Against the baseline', render: (r) => (r.status === 'no_baseline' ? chip('neutral', 'No baseline yet') : r.status === 'regressed' ? chip('bad', 'Slower') : r.status === 'improved' ? chip('ok', 'Faster') : chip('ok', 'About the same')) },
            { key: 'opsPerSec', label: 'Per second', num: true, render: (r) => (r.opsPerSec ? fmt.number(r.opsPerSec) : '—') },
            { key: 'changePercent', label: 'Change', num: true, render: (r) => (r.changePercent == null ? '—' : `${r.changePercent > 0 ? '+' : ''}${r.changePercent}%`) },
          ],
          rows: d.results || [],
        }),
      );
    },
  });
  return host;
}

/* ───────────── stress ───────────── */
function stressTab() {
  const out = h('div', { 'aria-live': 'polite' });
  const backpressure = async () => {
    const r = await runHeavy({ title: 'Flood test', what: 'Sends 200 pieces of work at once to a small queue, to check that the service turns the extra away politely instead of falling over.', path: '/v1/admin/b7/perf/backpressure' });
    if (!r || r === true) return;
    out.replaceChildren(
      card({
        title: 'Flood test',
        body: h(
          'div',
          { class: 'stack' },
          verdict(r.ok, { passed: 'It coped', failed: 'It did not cope' }),
          figures([{ label: 'Sent at once', value: String(r.flood) }, { label: 'Accepted', value: String(r.admitted) }, { label: 'Turned away', value: String(r.refused) }]),
          table({ caption: 'What was checked', columns: [{ key: 'name', label: 'Did it…' }, { key: 'holds', label: 'Result', render: (x) => (x.holds ? chip('ok', 'Yes') : chip('bad', 'No')) }], rows: [{ name: 'keep the waiting line a fixed length', holds: r.boundedQueue }, { name: 'say clearly that it was full', holds: r.refusalsAreClear }, { name: 'go back to normal afterwards', holds: r.recovers }, { name: 'start turning work away when full', holds: r.backpressureEngaged }] }),
        ),
      }),
    );
  };
  const concurrency = async () => {
    const r = await runHeavy({ title: 'Many callers at once', what: 'Sends several hundred requests from many callers at the same moment and times the answers.', path: '/v1/admin/b7/perf/api-concurrency' });
    if (!r || r === true) return;
    out.replaceChildren(
      card({
        title: 'Many callers at once',
        body: h(
          'div',
          { class: 'stack' },
          verdict(r.ok, { passed: 'It coped', failed: 'It did not cope' }),
          figures([{ label: 'Requests', value: String(r.total) }, { label: 'At the same time', value: String(r.concurrency) }, { label: 'Per second', value: fmt.number(r.requestsPerSec) }, { label: 'Typical answer', value: ms(r.latencyMs?.p50) }, { label: 'Slow end', value: ms(r.latencyMs?.p95) }, { label: 'Worst answer', value: ms(r.latencyMs?.max) }, { label: 'Turned away by the rate limit', value: String(r.rateLimited), hint: 'The limit protecting the service from one caller.' }, { label: 'Connections dropped', value: String(r.connectionErrors), tone: r.connectionErrors ? 'bad' : 'ok' }]),
          r.rateLimited > r.total / 2 ? whatThisIs('Most requests were turned away by the per-caller rate limit, because every request came from one address. That tells you the limit works, not how fast the service is. Run this from several machines for a true picture.', { kind: 'info' }) : null,
        ),
      }),
    );
  };
  return h('div', { class: 'stack stack-5' }, whatThisIs('These push the service on purpose. They are refused while a candidate is writing an exam.'), h('div', { class: 'g6-tools' }, card({ title: 'Flood test', subtitle: 'Does it turn extra work away politely?', body: button({ label: 'Run the flood test', onClick: backpressure }) }), card({ title: 'Many callers at once', subtitle: 'How quickly does it answer when many ask together?', body: button({ label: 'Run the test', onClick: concurrency }) })), out);
}

/* ───────────── the machine ───────────── */
function machineTab(ctx) {
  return region(ctx, {
    every: 15000,
    load: async () => ({ res: await api.get('/v1/admin/b6/resources', { signal: ctx.signal, quiet: true }), qt: await api.get('/v1/admin/b6/query-timeouts', { signal: ctx.signal, quiet: true }), cap: await api.get('/v1/admin/b6/capacity-records', { signal: ctx.signal, quiet: true }) }),
    render: ({ res, qt, cap }) => {
      const n = res.now || {};
      const hist = res.history || [];
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Machine busy', value: n.level ? words(n.level) : '—', tone: n.level === 'high' ? 'warn' : 'ok', hint: 'Overall load level.' },
          { label: 'Processor', value: n.cpuPct == null ? '—' : `${n.cpuPct}%` },
          { label: 'Cores', value: String(n.cores ?? '—') },
          { label: 'Delay in answering', value: n.eventLoopLagP99Ms == null ? '—' : ms(n.eventLoopLagP99Ms), hint: 'Under 100 ms is healthy.', tone: n.eventLoopLagP99Ms > 200 ? 'bad' : n.eventLoopLagP99Ms > 100 ? 'warn' : 'ok' },
        ]),
        n.heapLimitMb ? gauge({ label: 'Working memory', value: n.heapUsedMb, max: n.heapLimitMb, unit: ' MB', warnAt: 0.7, badAt: 0.9 }) : null,
        hist.length > 2 ? card({ title: 'Processor over time', body: lineChart({ label: 'Processor use over time', unit: '%', points: hist.map((x) => ({ x: fmt.time ? fmt.time(x.at) : x.at, y: Number(x.cpuPct) })) }) }) : null,
        card({
          title: 'Database questions that ran out of time',
          subtitle: 'A question that takes too long is stopped so it cannot hold up everything else.',
          body: qt.recent?.length ? table({ caption: 'Questions that timed out', columns: [{ key: 'statement', label: 'Question', render: (r) => h('code', { class: 'g6-wrap' }, r.statement) }, { key: 'ms', label: 'Took', num: true, render: (r) => ms(r.ms ?? r.limitMs) }, { key: 'at', label: 'When', render: (r) => when(r.at) }], rows: qt.recent }) : h('p', { class: 'g6-clean' }, 'No question has ever run out of time.'),
        }),
        card({
          title: 'Capacity records',
          subtitle: 'What the service was measured as able to carry, written down so a later change can be compared.',
          body: cap.records?.length ? table({ caption: 'Capacity records', columns: [{ key: 'created_at', label: 'When', render: (r) => when(r.created_at) }, { key: 'concurrent_candidates', label: 'Candidates at once', num: true }, { key: 'note', label: 'Note' }], rows: cap.records }) : h('p', { class: 'muted' }, 'No capacity has been recorded yet. A capacity record is written after a full load test on the real hardware.'),
        }),
      );
    },
  });
}

route('/admin/integration/performance', {
  replaces: true,
  title: 'Speed checks',
  roles: ADMIN,
  code: 'FE-INT-008',
  nav: { group: 'Integration', label: 'Speed checks', icon: 'activity', order: 8, groupOrder: 8 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Speed checks', lede: 'Whether the service can carry the load of an exam, which tests have been run lately, and how hard the machine is working.' }),
      tabs({
        label: 'Speed checks',
        tabs: [
          { id: 'ready', label: 'Is it fast enough', render: () => readyTab(ctx) },
          { id: 'bench', label: 'Benchmarks', render: () => benchTab(ctx) },
          { id: 'stress', label: 'Push it', render: () => stressTab() },
          { id: 'machine', label: 'The machine', render: () => machineTab(ctx) },
        ],
      }),
    );
  },
});

/* ═══════════════════════════ operations tools ═══════════════════════════ */

function stuckTab(ctx) {
  const out = h('div', { 'aria-live': 'polite' });
  const host = region(ctx, {
    load: () => api.get('/v1/b8/ops/session-duplicates', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const sweep = async () => {
        const ok = await confirmDialog({ title: 'Sweep up stuck sessions?', consequence: 'Looks for sessions that ended but left things behind, such as open streams or locks, and clears them. Sessions still being written are not touched.', confirmLabel: 'Sweep' });
        if (!ok) return;
        const r = await act(() => api.post('/v1/b8/ops/cleanup-sweep', {}, { quiet: true }), { action: 'sessions.reconcile' });
        if (r && r !== true) out.replaceChildren(banner({ kind: r.failed ? 'warn' : 'ok', title: r.cleaned ? `${plural(r.cleaned, 'session')} cleaned up` : 'Nothing was stuck', body: `${plural(r.examined, 'session')} looked at${r.failed ? `, ${r.failed} could not be cleaned` : ''}.`, live: true }));
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs('A session can end badly, for example when a candidate’s computer loses power, and leave a stream or a lock behind. This clears what was left. It runs by itself regularly; use it when something looks stuck.'),
        h('div', { class: 'g6-actions-row' }, button({ label: 'Sweep up stuck sessions', variant: 'primary', onClick: sweep })),
        out,
        card({
          title: 'The same candidate in two sessions',
          subtitle: 'A candidate should have at most one open session per exam.',
          body: d.items?.length ? table({ caption: 'Duplicate sessions', columns: [{ key: 'student_ref', label: 'Candidate', render: (r) => h('strong', {}, r.student_ref || r.student) }, { key: 'exam_id', label: 'Exam', render: (r) => r.exam_id || r.exam }, { key: 'sessions', label: 'Open sessions', num: true, render: (r) => String(r.sessions?.length ?? r.n ?? r.count ?? '') }], rows: d.items }) : h('p', { class: 'g6-clean' }, 'No candidate has two open sessions for one exam.'),
        }),
      );
    },
  });
  return host;
}

function evidenceTab(ctx) {
  const host = region(ctx, {
    load: () => api.get('/v1/b8/ops/orphans', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const move = async () => {
        const preview = await api.post('/v1/b8/ops/orphans/quarantine', { graceHours: d.graceHours, dryRun: true }, { quiet: true });
        const n = preview.wouldMoveOrMoved?.length || 0;
        if (!n) { toast('Nothing to move.'); return; }
        const ok = await confirmDialog({ title: `Move ${plural(n, 'file')} to quarantine?`, consequence: `These files are on disk but belong to no evidence record. They are moved to ${preview.holding}, not deleted, so they can be put back.`, confirmLabel: `Move ${plural(n, 'file')}` });
        if (!ok) return;
        const r = await act(() => api.post('/v1/b8/ops/orphans/quarantine', { graceHours: d.graceHours, dryRun: false }, { quiet: true }), { success: (x) => `${plural(x?.wouldMoveOrMoved?.length || 0, 'file')} moved.`, reload: () => host.reload(), action: 'evidence.admin' });
        void r;
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs(`A file can end up on disk with no record, for example when an upload was interrupted. Files younger than ${d.graceHours} hours are left alone because an upload may still be finishing. Moving a file to quarantine does not delete it.`),
        figures([
          { label: 'On disk with no record', value: String(d.orphans?.length || 0), tone: d.orphans?.length ? 'warn' : 'ok' },
          { label: 'Old enough to move', value: String(d.eligible || 0) },
          { label: 'Record but no file', value: String(d.missingFromDisk?.length || 0), tone: d.missingFromDisk?.length ? 'bad' : 'ok', hint: 'This one matters: evidence is missing.' },
        ]),
        d.missingFromDisk?.length ? banner({ kind: 'bad', title: 'Evidence records whose file is gone', body: 'Tell the exam officer and check the backups. A reviewer cannot see this evidence.', live: false }) : null,
        d.missingFromDisk?.length ? card({ title: 'Records with no file', body: table({ caption: 'Records with no file', columns: [{ key: 'id', label: 'Evidence', render: (r) => refCell(typeof r === 'string' ? r : r.id || r.evidenceId) }, { key: 'sessionId', label: 'Session', render: (r) => (r.sessionId ? refCell(r.sessionId) : '—') }], rows: d.missingFromDisk.map((x) => (typeof x === 'string' ? { id: x } : x)) }) }) : null,
        d.orphans?.length ? card({ title: 'Files with no record', actions: [button({ label: 'Move old ones to quarantine', onClick: move })], body: table({ caption: 'Files with no record', pageSize: 20, columns: [{ key: 'path', label: 'File', render: (r) => h('code', { class: 'g6-wrap' }, r.path || r.file || String(r)) }, { key: 'bytes', label: 'Size', num: true, render: (r) => (r.bytes ? bytes(r.bytes) : '—') }, { key: 'ageHours', label: 'Age', num: true, render: (r) => (r.ageHours == null ? '—' : `${r.ageHours} hours`) }], rows: d.orphans.map((x) => (typeof x === 'string' ? { path: x } : x)) }) }) : card({ title: 'No stray files', body: h('p', { class: 'g6-clean' }, 'Every file on disk belongs to an evidence record.') }),
      );
    },
  });
  return host;
}

function backupTab() {
  const out = h('div', { 'aria-live': 'polite' });
  const ask = (kind) => async () => {
    await dialogForm({
      title: kind === 'verify' ? 'Check a backup' : 'Practise a restore',
      description: kind === 'verify' ? 'Reads a backup folder and checks that every file is whole and matches its fingerprint. Nothing is changed.' : 'Restores a backup into a spare place and checks the data is usable, so you know a real restore would work. The live data is not touched.',
      submitLabel: kind === 'verify' ? 'Check it' : 'Practise',
      fields: [{ name: 'dir', label: 'Folder the backup is in', type: 'text', required: true, pattern: '^/[^\\s]{2,300}$', patternMessage: 'A full folder path starting with /, for example /var/backups/measur/2026-11-23.', maxLength: 300, hint: 'The path on the server, not on your own computer.' }],
      onSubmit: async (v) => {
        let r;
        try {
          r = await inDialog('backup.access', () => api.post(kind === 'verify' ? '/v1/b8/ops/backup-verify' : '/v1/b8/ops/restore-drill', { dir: v.dir.trim() }, { quiet: true }));
        } catch (e) {
          if (e.status === 404) throw new Error('That folder was not found on the server. Check the path.');
          throw e;
        }
        out.replaceChildren(card({ title: kind === 'verify' ? 'Backup check' : 'Restore practice', body: h('div', { class: 'stack' }, r.ok === undefined ? null : verdict(!!r.ok, { passed: 'It is good', failed: 'Something is wrong' }), r.problems?.length ? findings(r.problems, { key: 'none', tone: 'bad', describe: (p) => (typeof p === 'string' ? p : p.detail || p.message || JSON.stringify(p)) }) : null, detailButton('Backup result', r, 'Show the details')) }));
        return true;
      },
    });
  };
  return h('div', { class: 'stack stack-5' }, whatThisIs('A backup nobody has tried to restore is a hope, not a backup. Check one after every backup run, and practise a full restore at least once a term.'), h('div', { class: 'g6-tools' }, card({ title: 'Check a backup', subtitle: 'Is every file in it whole?', body: button({ label: 'Check a backup', onClick: ask('verify') }) }), card({ title: 'Practise a restore', subtitle: 'Would a real restore work?', body: button({ label: 'Practise a restore', onClick: ask('drill') }) })), out);
}

function pinsTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/b8/ops/model-pins', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const wf = Object.entries(d.workflows || {}).map(([name, v]) => ({ name, ...v }));
      return h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs(`Each kind of AI work is pinned to one approved model, so what a reviewer saw can be reproduced later. This shows which model each kind of work used over the last ${d.days} days. If one kind of work used two models, a pin was changed or bypassed.`),
        wf.length
          ? table({ caption: 'Which model each kind of work used', columns: [{ key: 'name', label: 'Kind of work', render: (r) => h('strong', {}, words(r.name)) }, { key: 'models', label: 'Models used', render: (r) => h('span', { class: 'g6-needs' }, Object.keys(r.models || r.byModel || {}).map((m) => chip('neutral', m))) }], rows: wf })
          : h('p', { class: 'muted' }, 'No AI work has run in this period.'),
        d.pins?.length ? card({ title: 'Current pins', body: table({ caption: 'Current pins', columns: [{ key: 'workflow', label: 'Kind of work', render: (r) => words(r.workflow) }, { key: 'model_id', label: 'Pinned to', render: (r) => refCell(r.model_id) }], rows: d.pins }) }) : null,
      );
    },
  });
}

route('/admin/integration/operations-tools', {
  replaces: true,
  title: 'Operations tools',
  roles: ADMIN,
  code: 'FE-INT-009',
  nav: { group: 'Integration', label: 'Operations tools', icon: 'tool', order: 9, groupOrder: 8 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Operations tools', lede: 'Clean up what an exam left behind, and prove that the backups work.' }),
      tabs({
        label: 'Operations tools',
        tabs: [
          { id: 'stuck', label: 'Stuck sessions', render: () => stuckTab(ctx) },
          { id: 'evidence', label: 'Evidence files', render: () => evidenceTab(ctx) },
          { id: 'backup', label: 'Backups', render: () => backupTab() },
          { id: 'pins', label: 'Which model is used', render: () => pinsTab(ctx) },
        ],
      }),
    );
  },
});
