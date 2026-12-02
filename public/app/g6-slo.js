// MEASUR Proctoring frontend, Batch G6: Service levels (FE-INT-006).
// It replaces a generated page whose "Change a promise" form asked for a target "from 0 to 1" in steps of 0.001. The server takes a
// target as a percentage (99.5 means 99.5%) for every promise except the speed promise, which is in milliseconds, and refuses
// anything of 0 or less or above 100, so someone entering 0.995 as the form invited would have set a target of under one percent,
// which can never be breached. This page asks in the unit each promise really uses, shows how much of each promise has been
// spent, and shows the speed of every address and how the service is shedding load, which the generated page listed as raw rows.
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
  ADMIN,
  when,
  figures,
  perform,
  inDialog,
  dialogForm,
  region,
  note,
  words,
  plural,
  ms,
  percent,
  act,
  whatThisIs,
  gauge,
  progress,
  announce,
} from './g6-kit.js';
import { barChart } from './g1-charts.js';

const PROMISE = {
  availability: { name: 'The service is reachable', unit: '%', detail: 'Share of checks where the service answered.' },
  submission_success: { name: 'Submitted exams are accepted', unit: '%', detail: 'Share of submissions that were stored without a problem.' },
  evidence_upload_success: { name: 'Evidence uploads finish', unit: '%', detail: 'Share of video and screen uploads that completed.' },
  notification_delivery: { name: 'Messages reach people', unit: '%', detail: 'Share of emails and texts that were delivered.' },
  outbox_delivery: { name: 'Results reach the school portal', unit: '%', detail: 'Share of events sent to other systems that arrived.' },
  api_success: { name: 'Requests are answered without error', unit: '%', detail: 'Share of requests that did not fail on the service’s side.' },
  api_latency_p95_ms: { name: 'Answers come back quickly', unit: 'ms', detail: 'Nineteen answers in twenty are at least this quick.' },
};
const promiseName = (s) => PROMISE[s]?.name || words(s);

const STATUS = {
  met: ['ok', 'Kept'],
  at_risk: ['warn', 'At risk'],
  breached: ['bad', 'Broken'],
  no_data: ['neutral', 'No data yet'],
};
const statusChip = (s) => {
  const [tone, text] = STATUS[s] || ['neutral', words(s)];
  return chip(tone, text);
};

const fmtValue = (sli, v) => (v == null ? '—' : sli === 'api_latency_p95_ms' ? ms(v) : `${Number(v).toFixed(Number(v) >= 99.9 ? 2 : 1)}%`);

async function changePromise(o, onDone) {
  const isMs = o.sli === 'api_latency_p95_ms';
  const done = await dialogForm({
    title: `Change: ${promiseName(o.sli)}`,
    description: isMs ? 'The promise is about how quick answers are, in milliseconds. A lower number is a stricter promise.' : 'The promise is a percentage. 99.5 means that 995 in every 1,000 must go well. A higher number is a stricter promise.',
    submitLabel: 'Save the promise',
    initial: { target: String(o.target), windowDays: String(o.windowDays) },
    fields: [
      isMs
        ? { name: 'target', label: 'Slowest acceptable answer (milliseconds)', type: 'number', required: true, min: 50, max: 10000, step: 10, hint: 'For example 800.' }
        : { name: 'target', label: 'Target (percent)', type: 'number', required: true, min: 50, max: 100, step: 0.01, hint: 'Between 50 and 100, for example 99.5. Not a fraction like 0.995.' },
      { name: 'windowDays', label: 'Measured over the last (days)', type: 'number', required: true, min: 1, max: 90, step: 1, hint: 'A longer window forgives a bad day; a shorter one reacts faster.' },
    ],
    onSubmit: async (v) => {
      const target = Number(v.target);
      if (!isMs && target < 50) throw new Error('A target below 50% is not a promise. Enter a percentage such as 99.5.');
      await inDialog('ops.manage', () => api.put(`/v1/admin/b7/slos/${encodeURIComponent(o.sli)}`, { target, windowDays: Number(v.windowDays) }, { quiet: true }));
      return true;
    },
  });
  if (done) {
    toast('Saved.');
    announce('The promise was saved.');
    await onDone();
  }
}

function promisesTab(ctx) {
  const host = region(ctx, {
    every: 60000,
    load: () => api.get('/v1/admin/b7/slos', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const os = d.objectives || [];
      return h(
        'div',
        { class: 'stack stack-5' },
        d.breached?.length ? banner({ kind: 'bad', title: `${plural(d.breached.length, 'promise')} broken`, body: d.breached.map(promiseName).join('; '), live: false }) : null,
        d.atRisk?.length ? banner({ kind: 'warn', title: `${plural(d.atRisk.length, 'promise')} close to being broken`, body: `${d.atRisk.map(promiseName).join('; ')}. Little room is left for a bad day.`, live: false }) : null,
        figures([
          { label: 'Promises', value: String(os.length) },
          { label: 'Kept', value: String(os.filter((o) => o.status === 'met').length), tone: 'ok' },
          { label: 'At risk', value: String(os.filter((o) => o.status === 'at_risk').length), tone: os.some((o) => o.status === 'at_risk') ? 'warn' : undefined },
          { label: 'Broken', value: String(os.filter((o) => o.status === 'breached').length), tone: os.some((o) => o.status === 'breached') ? 'bad' : 'ok' },
          { label: 'No data yet', value: String(os.filter((o) => o.status === 'no_data').length) },
        ]),
        whatThisIs('Each promise says how well the service must do over a recent period. The “room left” bar is the share of failures the promise still allows. When it runs out the promise is broken.'),
        h(
          'div',
          { class: 'g6-promises' },
          os.map((o) => {
            const isMs = o.sli === 'api_latency_p95_ms';
            return card({
              title: promiseName(o.sli),
              subtitle: PROMISE[o.sli]?.detail,
              actions: [statusChip(o.status)],
              body: h(
                'div',
                { class: 'stack' },
                h('div', { class: 'g6-promise-nums' }, h('div', {}, h('span', { class: 'small muted' }, 'Now'), h('strong', { class: 'g6-big' }, fmtValue(o.sli, o.value))), h('div', {}, h('span', { class: 'small muted' }, isMs ? 'Must be no slower than' : 'Must be at least'), h('strong', { class: 'g6-big' }, fmtValue(o.sli, o.target)))),
                !isMs && o.budgetRemainingPercent != null ? h('div', {}, h('p', { class: 'small' }, `Room left for failures: ${o.budgetRemainingPercent}%`), progress({ value: Math.max(0, Math.min(100, o.budgetRemainingPercent)), max: 100, label: `Room left for failures: ${o.budgetRemainingPercent}%`, tone: o.budgetRemainingPercent < 20 ? 'bad' : o.budgetRemainingPercent < 50 ? 'warn' : undefined })) : null,
                o.counts?.total ? h('p', { class: 'small muted' }, `${fmt.number(o.counts.good)} of ${fmt.number(o.counts.total)} went well over the last ${plural(o.windowDays, 'day')}.`) : h('p', { class: 'small muted' }, o.status === 'no_data' ? `Nothing has been measured yet. It will be judged over the last ${plural(o.windowDays, 'day')}.` : `Measured over the last ${plural(o.windowDays, 'day')}.`),
                button({ label: 'Change the promise', size: 'sm', onClick: () => changePromise(o, () => host.reload()) }),
              ),
            });
          }),
        ),
      );
    },
  });
  return host;
}

function measureTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/admin/b7/slis', { signal: ctx.signal, quiet: true }),
    render: (d) =>
      h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs('These are the raw measurements the promises are checked against, over the last 30 days.'),
        table({
          caption: 'What is measured',
          columns: [
            { key: 'name', label: 'Measure', render: (r) => h('strong', {}, promiseName(r.name)) },
            { key: 'value', label: 'Value', num: true, render: (r) => fmtValue(r.name, r.value) },
            { key: 'good', label: 'Went well', num: true, render: (r) => (r.name === 'api_latency_p95_ms' ? '—' : fmt.number(r.good)) },
            { key: 'total', label: 'Counted', num: true, render: (r) => (r.name === 'api_latency_p95_ms' ? '—' : fmt.number(r.total)) },
          ],
          rows: d.indicators || [],
        }),
      ),
  });
}

function speedTab(ctx) {
  return region(ctx, {
    every: 30000,
    load: async () => {
      const [lat, shed] = await Promise.all([api.get('/v1/admin/b6/latency', { signal: ctx.signal, quiet: true }), api.get('/v1/admin/b6/load-shedding', { signal: ctx.signal, quiet: true })]);
      return { lat, shed };
    },
    render: ({ lat, shed }) => {
      const routes = (lat.routes || []).slice();
      const slow = routes.filter((r) => r.p95 > 800);
      const failing = routes.filter((r) => r.errorRatePct >= 5 && r.count >= 5);
      const top = routes.slice().sort((a, b) => b.p95 - a.p95).slice(0, 10);
      const shedTotal = (shed.shed?.background || 0) + (shed.shed?.standard || 0);
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Addresses measured', value: String(routes.length) },
          { label: 'Slower than 800 ms', value: String(slow.length), tone: slow.length ? 'warn' : 'ok', hint: 'Nineteen answers in twenty are quicker than the number shown.' },
          { label: 'Failing often', value: String(failing.length), tone: failing.length ? 'bad' : 'ok', hint: '5% or more of answers are errors.' },
          { label: 'Requests turned away', value: String(shedTotal), tone: shedTotal ? 'warn' : 'ok', hint: 'To protect exams when the service is very busy.' },
        ]),
        card({
          title: 'Is the service turning work away?',
          subtitle: 'When it is very busy it stops the least important work first so exam traffic is never slowed.',
          body: h(
            'div',
            { class: 'stack' },
            gauge({ label: 'Requests being answered now', value: shed.inflight, max: shed.limits?.standard || 1, warnAt: 0.6, badAt: 0.85, hint: `Ordinary work is turned away above ${shed.limits?.standard}.` }),
            h('p', { class: 'small muted' }, `Turned away since start: ${plural(shed.shed?.background || 0, 'background request')} and ${plural(shed.shed?.standard || 0, 'ordinary request')}. Exam traffic is never turned away.`),
          ),
        }),
        top.length ? card({ title: 'The ten slowest addresses', subtitle: 'Nineteen answers in twenty come back faster than this. Milliseconds.', body: barChart({ label: 'Slowest addresses', unit: ' ms', horizontal: true, data: top.map((r) => ({ label: r.route.length > 28 ? `…${r.route.slice(-27)}` : r.route, value: r.p95 })) }) }) : null,
        table({
          caption: 'Speed of every address',
          filter: { placeholder: 'Find an address', keys: ['route'] },
          exportName: 'latency',
          pageSize: 25,
          initialSort: { key: 'p95', dir: 'desc' },
          columns: [
            { key: 'route', label: 'Address', sort: true, render: (r) => h('code', { class: 'g6-wrap' }, r.route) },
            { key: 'count', label: 'Answers', num: true, sort: true },
            { key: 'p50', label: 'Typical', num: true, sort: true, render: (r) => ms(r.p50) },
            { key: 'p95', label: 'Slow end', num: true, sort: true, render: (r) => (r.p95 > 800 ? chip('warn', ms(r.p95)) : ms(r.p95)) },
            { key: 'maxMs', label: 'Worst', num: true, sort: true, render: (r) => ms(r.maxMs) },
            { key: 'errorRatePct', label: 'Errors', num: true, sort: true, render: (r) => (r.errors ? chip(r.errorRatePct >= 5 ? 'bad' : 'warn', `${r.errors} (${r.errorRatePct}%)`) : '0') },
          ],
          rows: routes,
        }),
      );
    },
  });
}

route('/admin/integration/service-levels', {
  replaces: true,
  title: 'Service levels',
  roles: ADMIN,
  code: 'FE-INT-006',
  nav: { group: 'Integration', label: 'Service levels', icon: 'activity', order: 6, groupOrder: 8 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Service levels', lede: 'What the service has promised, whether it is keeping the promise, and how quick every address is.' }),
      tabs({
        label: 'Service levels',
        tabs: [
          { id: 'promises', label: 'Promises', render: () => promisesTab(ctx) },
          { id: 'speed', label: 'Speed and load', render: () => speedTab(ctx) },
          { id: 'measures', label: 'What is measured', render: () => measureTab(ctx) },
        ],
      }),
    );
  },
});
