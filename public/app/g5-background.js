// MEASUR Proctoring frontend, Batch G5: background work (FE-OPS-005 job queue and FE-OPS-004 events replaced).
// The generated pages made an administrator copy a job or event id out of a table into a box before any action could run. Here
// every action sits on its row: cancel, replay, approve a replay someone else asked for, retry a poisoned event, change what a
// consumer is cleared to see. Reasons have the minimum lengths the services enforce, and the rule that an irreversible job needs
// a second person is shown rather than discovered as an error.
import { route, auth } from './g1-core.js';
import { pageHead, card, tabs, table, kv, drawer } from './g1-ui.js';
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


const JOBS = '/v1/admin/jobs';
const SCHEDULES = '/v1/admin/job-schedules';
const REPLAYS = '/v1/admin/job-replays';
const EVENTS = '/v1/admin/events';

/** The list routes return the standard page envelope: { items, page: { limit, offset, hasMore } }. */
function pager(ctx, { url, limit = 25, render, empty }) {
  const state = { offset: 0 };
  const host = panelHost(ctx, {
    every: 30000,
    load: () => api.get(`${url}${url.includes('?') ? '&' : '?'}limit=${limit}&offset=${state.offset}`, { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const prev = state.offset > 0;
      const next = d.page?.hasMore;
      return h(
        'div',
        { class: 'stack' },
        render(d.items || [], () => host.reload()),
        prev || next
          ? h(
              'div',
              { class: 'cluster between' },
              button({ label: 'Newer', size: 'sm', disabled: !prev, onClick: () => { state.offset = Math.max(0, state.offset - limit); host.reload(); } }),
              h('span', { class: 'small muted' }, `Showing ${state.offset + 1} to ${state.offset + (d.items || []).length}`),
              button({ label: 'Older', size: 'sm', disabled: !next, onClick: () => { state.offset += limit; host.reload(); } }),
            )
          : null,
      );
    },
  });
  host.resetPage = () => {
    state.offset = 0;
    host.reload();
  };
  return host;
}

/* ═════════════════════════ jobs ═════════════════════════ */
const JOB_STATUS = {
  queued: { label: 'Waiting', tone: 'pending' },
  blocked: { label: 'Waiting for another job', tone: 'pending' },
  running: { label: 'Running', tone: 'info' },
  succeeded: { label: 'Done', tone: 'passed' },
  failed: { label: 'Failed', tone: 'failed' },
  dead: { label: 'Gave up', tone: 'failed' },
  cancelled: { label: 'Cancelled', tone: 'ended' },
};
const jobStatusPill = (s) => statusPill(JOB_STATUS[s]?.tone || 'pending', JOB_STATUS[s]?.label || fmt.words(s));
const jobKind = (t) => fmt.words(String(t).replace(/[.:]/g, ' '));

const durationWords = (ms) => (ms === null || ms === undefined ? '—' : fmt.duration(ms));

function cancelJob(job, reload) {
  return askReason({
    title: job.status === 'running' ? 'Ask this job to stop?' : 'Cancel this job?',
    consequence: job.status === 'running' ? 'A running job is asked to stop and ends as cancelled when it next checks. It may finish what it is doing first.' : 'It is cancelled at once and never runs.',
    label: 'Why',
    minLength: 5,
    confirmLabel: job.status === 'running' ? 'Ask it to stop' : 'Cancel the job',
    danger: true,
  }).then((reason) => (reason ? perform('cancel_job', () => api.post(`${JOBS}/${job.id}/cancel`, { reason }), { success: (o) => (o.status === 'cancel_requested' ? 'Asked to stop.' : 'Cancelled.'), reload }) : undefined));
}

function replayJob(job, reload) {
  return askReason({
    title: 'Run this job again?',
    consequence: 'It goes back to the start of the queue with its attempts reset. If this kind of job cannot be undone, a different administrator must approve before it runs.',
    label: 'Why it should run again',
    minLength: 10,
    hint: 'At least 10 characters. Kept in the audit log.',
    confirmLabel: 'Request the replay',
  }).then((reason) =>
    reason
      ? perform('replay_job', () => api.post(`${JOBS}/${job.id}/replay`, { reason }), {
          success: (o) => (o.status === 'requeued' ? 'Back in the queue.' : `Waiting for a different administrator to approve. Reference ${fmt.shortId(o.requestId)}.`),
          reload,
        }).then((o) => {
          if (o?.status === 'awaiting_approval') setTimeout(() => showReplayRef(o.requestId), 0);
        })
      : undefined,
  );
}

function showReplayRef(id) {
  return dialogForm({
    title: 'Waiting for approval',
    description: 'This kind of job cannot be undone, so someone else has to approve the replay. Give them this reference.',
    submitLabel: 'Done',
    size: 'sm',
    intro: kv([['Replay reference', refCell(id, { label: 'Copy replay reference' })]]),
    fields: [],
    onSubmit: async () => true,
  });
}

function approveReplay(reload) {
  return dialogForm({
    title: 'Approve a replay',
    description: 'Another administrator asked to run an irreversible job again. You must be a different person from them.',
    submitLabel: 'Approve and run it',
    danger: true,
    size: 'sm',
    fields: [{ name: 'id', label: 'Replay reference', type: 'text', required: true, pattern: '^\\S+$', patternMessage: 'A reference has no spaces.', hint: 'The person who asked gets it when they request the replay.' }],
    onSubmit: async (v) => {
      await api.post(`${REPLAYS}/${encodeURIComponent(v.id.trim())}/approve`, {});
      toast('Approved. The job is back in the queue.');
      await reload();
    },
  });
}

async function showJob(job) {
  let full = job;
  try {
    full = await api.get(`${JOBS}/${job.id}`, { quiet: true });
  } catch (e) {
    toastError(e);
    return;
  }
  drawer({
    title: jobKind(full.type),
    description: 'One background job.',
    size: 'lg',
    body: h(
      'div',
      { class: 'stack stack-5' },
      kv([
        ['State', jobStatusPill(full.status)],
        ['Reference', refCell(full.id, { label: 'Copy job reference' })],
        ['Tries', `${full.attempts} of ${full.maxAttempts}`],
        ['Progress', `${full.progress}%${full.progressNote ? `. ${full.progressNote}` : ''}`],
        ['Queued', whenBoth(full.createdAt)],
        ['Runs not before', whenBoth(full.runAfter)],
        ['Started', full.startedAt ? whenBoth(full.startedAt) : '—'],
        ['Finished', full.finishedAt ? whenBoth(full.finishedAt) : '—'],
        ['Started by', personCell(full.createdBy)],
        ['Waits for', (full.dependsOn || []).length ? h('span', {}, full.dependsOn.map((d) => refCell(d))) : 'Nothing'],
      ]),
      full.lastError ? banner({ kind: 'bad', title: 'The last error', body: full.lastError, live: false }) : null,
    ),
  });
}

function jobRows(rows, reload, { dead = false } = {}) {
  return table({
    caption: dead ? 'Jobs that gave up' : 'Jobs',
    pageSize: 50,
    empty: dead ? { title: 'No job has given up', message: 'A job that fails every try is parked here so it stops using workers.' } : { title: 'No jobs match', message: 'Nothing in the queue has this state.' },
    rows,
    columns: [
      { key: 'type', label: 'Job', render: (r) => h('div', {}, h('strong', {}, jobKind(r.type)), h('p', { class: 'small muted' }, `${r.attempts ?? 0} tr${(r.attempts ?? 0) === 1 ? 'y' : 'ies'}`)) },
      { key: 'status', label: 'State', render: (r) => jobStatusPill(dead ? 'dead' : r.status) },
      dead ? { key: 'last_error', label: 'Last error', render: (r) => h('span', { class: 'g5-clamp' }, r.last_error || '—') } : { key: 'progress', label: 'Progress', num: true, render: (r) => (r.status === 'running' ? `${r.progress}%` : '—') },
      { key: dead ? 'finished_at' : 'createdAt', label: dead ? 'Gave up' : 'Queued', render: (r) => whenBoth(dead ? r.finished_at : r.createdAt) },
      {
        key: 'id',
        label: 'Actions',
        render: (r) => {
          const actions = [];
          if (!dead) actions.push(button({ label: 'Details', size: 'sm', onClick: () => showJob(r) }));
          if (['queued', 'blocked', 'running'].includes(r.status) && !dead) actions.push(button({ label: r.status === 'running' ? 'Ask to stop' : 'Cancel', size: 'sm', variant: 'danger', onClick: () => cancelJob(r, reload) }));
          if (dead || ['failed', 'cancelled', 'blocked'].includes(r.status)) actions.push(button({ label: 'Run again', size: 'sm', variant: dead ? 'primary' : 'secondary', onClick: () => replayJob(r, reload) }));
          if (dead) actions.push(button({ label: 'Details', size: 'sm', onClick: () => showJob(r) }));
          return rowActions(...actions);
        },
      },
    ],
  });
}

const FILTERS = [
  { id: 'all', label: 'All', status: '' },
  { id: 'running', label: 'Running', status: 'running' },
  { id: 'queued', label: 'Waiting', status: 'queued' },
  { id: 'failed', label: 'Failed', status: 'failed' },
  { id: 'succeeded', label: 'Done', status: 'succeeded' },
  { id: 'cancelled', label: 'Cancelled', status: 'cancelled' },
];

function queueTab(ctx) {
  const state = { status: '' };
  const holder = h('div', {});
  const chips = h('div', { class: 'cluster', role: 'group', 'aria-label': 'Show jobs that are' });
  const paint = () => {
    chips.replaceChildren(...FILTERS.map((f) => button({ label: f.label, size: 'sm', variant: f.status === state.status ? 'primary' : 'secondary', onClick: () => { state.status = f.status; paint(); } })));
    const url = `${JOBS}${state.status ? `?status=${state.status}` : ''}`;
    holder.replaceChildren(pager(ctx, { url, render: (rows, reload) => jobRows(rows, reload) }));
  };
  paint();
  return h('div', { class: 'stack stack-5' }, chips, holder);
}

function deadTab(ctx) {
  return h('div', { class: 'stack stack-5' }, whatThisIs('A job that fails every try is parked here. It no longer uses a worker, an operations alert was raised, and it stays here until you run it again or leave it.'), pager(ctx, { url: `${JOBS}/dead-letter`, render: (rows, reload) => jobRows(rows, reload, { dead: true }) }));
}

function capacityAndStuck(ctx) {
  return panelHost(ctx, {
    every: 30000,
    load: async () => {
      const [cap, stuck] = await Promise.all([api.get(`${JOBS}/capacity`, { signal: ctx.signal, quiet: true }), api.get(`${JOBS}/stuck`, { signal: ctx.signal, quiet: true })]);
      return { cap, stuck: stuck.stuck || [] };
    },
    render: ({ cap, stuck }) =>
      h(
        'div',
        { class: 'stack stack-5' },
        banner({ kind: cap.utilisation >= 90 ? 'bad' : cap.utilisation >= 70 ? 'warn' : 'ok', title: `The queue is ${cap.utilisation}% full`, body: `${cap.total} waiting, with room for ${cap.maxQueued}. When it is full, new work is refused with a request to try again later.`, live: false }),
        Object.keys(cap.byType || {}).length
          ? card({ title: 'What is waiting', body: table({ caption: 'Waiting jobs by kind', pageSize: 20, rows: Object.entries(cap.byType).map(([type, n]) => ({ type, n })), columns: [{ key: 'type', label: 'Kind', render: (r) => jobKind(r.type) }, { key: 'n', label: 'Waiting', num: true, render: (r) => String(r.n) }] }) })
          : null,
        card({
          title: 'Stuck jobs',
          subtitle: 'Running for more than three times as long as expected, or due but never picked up. Looking at this raises an operations alert for each.',
          tone: stuck.length ? 'warn' : 'ok',
          body: table({
            caption: 'Stuck jobs',
            pageSize: 20,
            empty: { title: 'Nothing is stuck' },
            rows: stuck,
            columns: [
              { key: 'type', label: 'Job', render: (r) => jobKind(r.type) },
              { key: 'kind', label: 'Problem', render: (r) => (r.kind === 'running_too_long' ? `Running for ${durationWords(r.elapsedMs)}, expected about ${durationWords(r.expectedMs)}` : `Waiting ${durationWords(r.waitedMs)} though it is ready`) },
              { key: 'id', label: 'Action', render: (r) => rowActions(button({ label: 'Details', size: 'sm', onClick: () => showJob(r) })) },
            ],
          }),
        }),
      ),
  });
}

/* ───────────── schedules ───────────── */
const EVERY = [
  { value: String(60000), label: 'Every minute' },
  { value: String(300000), label: 'Every 5 minutes' },
  { value: String(900000), label: 'Every 15 minutes' },
  { value: String(3600000), label: 'Every hour' },
  { value: String(21600000), label: 'Every 6 hours' },
  { value: String(86400000), label: 'Every day' },
  { value: String(604800000), label: 'Every week' },
];
const everyWords = (ms) => {
  const hit = EVERY.find((e) => Number(e.value) === ms);
  if (hit) return hit.label;
  if (ms % 86400000 === 0) return `Every ${ms / 86400000} days`;
  if (ms % 3600000 === 0) return `Every ${ms / 3600000} hours`;
  if (ms % 60000 === 0) return `Every ${ms / 60000} minutes`;
  return `Every ${Math.round(ms / 1000)} seconds`;
};

function schedulesTab(ctx) {
  const host = panelHost(ctx, {
    every: 60000,
    load: () => api.get(SCHEDULES, { signal: ctx.signal, quiet: true }),
    render: (d) =>
      table({
        caption: 'Recurring jobs',
        pageSize: 20,
        initialSort: { key: 'name', dir: 'asc' },
        empty: { title: 'No recurring job is registered' },
        rows: d.schedules || [],
        columns: [
          { key: 'name', label: 'Recurring job', sort: true, render: (r) => h('div', {}, h('strong', {}, r.name), h('p', { class: 'small muted' }, jobKind(r.jobType))) },
          { key: 'everyMs', label: 'How often', sort: true, render: (r) => everyWords(r.everyMs) },
          { key: 'enabled', label: 'State', render: (r) => (r.enabled ? statusPill('active', 'On') : statusPill('ended', 'Off')) },
          { key: 'nextRunAt', label: 'Next run', render: (r) => (r.enabled ? when(r.nextRunAt, { future: true }) : h('span', { class: 'faint' }, '—')) },
          { key: 'lastEnqueuedAt', label: 'Last run', render: (r) => (r.lastEnqueuedAt ? h('div', {}, when(r.lastEnqueuedAt), r.lastJobStatus ? jobStatusPill(r.lastJobStatus) : null) : h('span', { class: 'faint' }, 'Never')) },
        ],
      }),
  });
  return h('div', { class: 'stack stack-5' }, whatThisIs('Each recurring job queues one job per time slot, even if several servers are ticking at once, and a long outage produces one catch-up run, not a backlog. These are read-only here on purpose: saving a schedule through the service replaces its stored settings with what is sent, and the service does not show those settings, so an edit from this page could silently wipe them.', { kind: 'info' }), host);
}

route('/admin/platform/jobs', {
  replaces: true,
  title: 'Job queue',
  roles: ADMIN,
  code: 'FE-OPS-005',
  nav: { group: 'Platform', label: 'Job queue', icon: 'list', order: 5, groupOrder: 6 },
  render(ctx) {
    const reload = () => {};
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Job queue', lede: 'Everything the service does in the background: what is running, what gave up, what recurs, and what needs a second pair of eyes before it runs again.', actions: [button({ label: 'Approve a replay', icon: 'check-circle', onClick: () => approveReplay(reload) })] }),
      capacityAndStuck(ctx),
      tabs({
        label: 'Jobs',
        tabs: [
          { id: 'queue', label: 'Jobs', render: () => queueTab(ctx) },
          { id: 'dead', label: 'Gave up', render: () => deadTab(ctx) },
          { id: 'schedules', label: 'Recurring', render: () => schedulesTab(ctx) },
        ],
      }),
    );
  },
});

/* ═════════════════════════ events ═════════════════════════ */
const CLEARANCE = [
  { value: 'public', label: 'Public events only', hint: 'Nothing about individual people.' },
  { value: 'internal', label: 'Internal events', hint: 'Operational detail, including public events.' },
  { value: 'restricted', label: 'Restricted events', hint: 'Includes incidents. Everything it can receive.' },
];
const clearanceWords = (v) => (CLEARANCE.find((c) => c.value === v) || { label: fmt.words(v) }).label;
const eventType = (t) => fmt.words(String(t).replace(/[.]/g, ' '));

function traceEvent(id) {
  return api
    .get(`${EVENTS}/${encodeURIComponent(id)}`, { quiet: true })
    .then((d) => {
      const e = d.event;
      drawer({
        title: eventType(e.type),
        description: 'Where this event came from and who received it.',
        size: 'lg',
        body: h(
          'div',
          { class: 'stack stack-5' },
          kv([
            ['Reference', refCell(e.id, { label: 'Copy event reference' })],
            ['Sent by', e.producer],
            ['How sensitive', fmt.words(e.sensitivity)],
            ['Happened', whenBoth(e.occurredAt)],
            ['Published', whenBoth(e.publishedAt)],
            ['Position in its stream', `${e.partitionKey}, number ${e.seq}`],
            ['Request it came from', e.correlationId ? refCell(e.correlationId, { label: 'Copy request reference' }) : '—'],
            ['Route', e.source?.route || '—'],
          ]),
          table({
            caption: 'Who received it',
            pageSize: 20,
            empty: { title: 'No consumer was due to receive it', message: 'Either nobody subscribes to this kind of event, or none is cleared for its sensitivity.' },
            rows: d.deliveries || [],
            columns: [
              { key: 'consumer', label: 'Consumer', render: (r) => h('strong', {}, fmt.words(r.consumer)) },
              { key: 'status', label: 'State', render: (r) => statusPill(r.status === 'delivered' ? 'passed' : r.status === 'dead' ? 'failed' : 'pending', fmt.words(r.status)) },
              { key: 'attempts', label: 'Tries', num: true, render: (r) => String(r.attempts) },
              { key: 'delivered_at', label: 'Delivered', render: (r) => (r.delivered_at ? when(r.delivered_at) : '—') },
              { key: 'last_error', label: 'Last error', render: (r) => r.last_error || h('span', { class: 'faint' }, '—') },
            ],
          }),
        ),
      });
    })
    .catch(toastError);
}

function replayEvent(row, reload) {
  return dialogForm({
    title: 'Deliver this event again',
    description: `${eventType(row.type)} to ${fmt.words(row.consumer)}. The consumer’s record of having handled it is cleared on purpose, so the effect happens again.`,
    submitLabel: 'Deliver it again',
    danger: true,
    fields: [{ name: 'reason', label: 'Why', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 300, hint: 'At least 10 characters. Kept in the audit log.' }],
    onSubmit: async (v) => {
      const out = await perform('replay_event', () => api.post(`${EVENTS}/${encodeURIComponent(row.event_id)}/replay`, { consumer: row.consumer, reason: v.reason }), { success: 'Queued for delivery again.' });
      if (out === undefined) throw new Error('It was not queued again.');
      await reload();
    },
  });
}

function deadEventsTab(ctx) {
  return h(
    'div',
    { class: 'stack stack-5' },
    whatThisIs('A message that can never succeed for one consumer is parked here for that consumer only. Later events in the same stream are not held up behind it.'),
    pager(ctx, {
      url: `${EVENTS}/dead`,
      render: (rows, reload) =>
        table({
          caption: 'Events a consumer gave up on',
          pageSize: 50,
          empty: { title: 'No event is parked', message: 'Every event reached every consumer that was due to get it.' },
          rows,
          columns: [
            { key: 'type', label: 'Event', render: (r) => h('div', {}, h('strong', {}, eventType(r.type)), refCell(r.event_id, { label: 'Copy event reference' })) },
            { key: 'consumer', label: 'Consumer', render: (r) => fmt.words(r.consumer) },
            { key: 'attempts', label: 'Tries', num: true, render: (r) => String(r.attempts) },
            { key: 'last_error', label: 'Why it failed', render: (r) => h('span', { class: 'g5-clamp' }, r.last_error || '—') },
            { key: 'id', label: 'Actions', render: (r) => rowActions(button({ label: 'Deliver again', size: 'sm', variant: 'primary', onClick: () => replayEvent(r, reload) }), button({ label: 'Trace', size: 'sm', onClick: () => traceEvent(r.event_id) })) },
          ],
        }),
    }),
  );
}

function editClearance(c, reload) {
  return dialogForm({
    title: `What ${fmt.words(c.name).toLowerCase()} may see`,
    description: `It subscribes to ${c.eventTypes.length} kind${c.eventTypes.length === 1 ? '' : 's'} of event. Raising its clearance lets it receive more sensitive ones.`,
    submitLabel: 'Save',
    initial: { maxSensitivity: c.maxSensitivity },
    fields: [{ name: 'maxSensitivity', label: 'Clearance', type: 'radio', required: true, options: CLEARANCE }],
    onSubmit: async (v) => {
      await api.put(`${EVENTS}/consumers/${encodeURIComponent(c.name)}/clearance`, { maxSensitivity: v.maxSensitivity });
      toast('Saved.');
      await reload();
    },
  });
}

function consumersTab(ctx) {
  const host = panelHost(ctx, {
    every: 30000,
    load: async () => {
      const [cons, lag] = await Promise.all([api.get(`${EVENTS}/consumers`, { signal: ctx.signal, quiet: true }), api.get(`${EVENTS}/lag`, { signal: ctx.signal, quiet: true })]);
      const lagBy = Object.fromEntries((Array.isArray(lag) ? lag : lag.consumers || []).map((l) => [l.consumer, l]));
      return { consumers: (cons.consumers || []).map((c) => ({ ...c, lag: lagBy[c.name] || null })) };
    },
    render: (d) =>
      table({
        caption: 'Event consumers',
        pageSize: 20,
        initialSort: { key: 'name', dir: 'asc' },
        empty: { title: 'No consumer is registered' },
        rows: d.consumers,
        columns: [
          { key: 'name', label: 'Consumer', sort: true, render: (r) => h('div', {}, h('strong', {}, fmt.words(r.name)), h('p', { class: 'small muted' }, r.eventTypes.map(eventType).join(', ') || 'Nothing')) },
          { key: 'maxSensitivity', label: 'May see', sort: true, render: (r) => clearanceWords(r.maxSensitivity) },
          { key: 'enabled', label: 'State', render: (r) => (r.enabled ? statusPill('active', 'On') : statusPill('ended', 'Off')) },
          { key: 'lag', label: 'Keeping up', render: (r) => (r.lag ? h('div', {}, statusPill(r.lag.status === 'ok' ? 'passed' : 'warning', r.lag.status === 'ok' ? 'Keeping up' : 'Behind'), h('p', { class: 'small muted' }, `${r.lag.pending} waiting${r.lag.pending ? `, oldest ${durationWords(r.lag.oldestPendingAgeSec * 1000)}` : ''}${r.lag.dead ? `, ${r.lag.dead} gave up` : ''}`)) : h('span', { class: 'faint' }, '—')) },
          { key: 'name2', label: 'Action', render: (r) => rowActions(button({ label: 'Change clearance', size: 'sm', onClick: () => editClearance(r, () => host.reload()) })) },
        ],
      }),
  });
  return h('div', { class: 'stack stack-5' }, whatThisIs('A consumer only receives an event if it subscribes to that kind and its clearance covers the event’s sensitivity. Changing clearance takes effect for events published from now on.'), host);
}

function healthTab(ctx) {
  const host = panelHost(ctx, {
    every: 20000,
    load: async () => {
      const [metrics, schemas] = await Promise.all([api.get(`${EVENTS}/metrics`, { signal: ctx.signal, quiet: true }), api.get(`${EVENTS}/schemas`, { signal: ctx.signal, quiet: true })]);
      return { metrics, schemas: schemas.schemas || [] };
    },
    render: ({ metrics, schemas }) => {
      const lat = metrics.latencyMs || {};
      return h(
        'div',
        { class: 'stack stack-5' },
        h('p', { class: 'small muted' }, 'Counted since the service last started.'),
        figures([
          { label: 'Published', value: fmt.number(metrics.published) },
          { label: 'Delivered', value: fmt.number(metrics.delivered) },
          { label: 'Retried', value: fmt.number(metrics.retried), tone: metrics.retried ? 'warn' : '' },
          { label: 'Gave up', value: fmt.number(metrics.dead), tone: metrics.dead ? 'bad' : '' },
          { label: 'Duplicates ignored', value: fmt.number(metrics.deduplicated) },
          { label: 'Typical delivery time', value: lat.p50 === null || lat.p50 === undefined ? '—' : `${Math.round(lat.p50)} ms`, hint: lat.p95 === null || lat.p95 === undefined ? '' : `Slowest 1 in 20: ${Math.round(lat.p95)} ms` },
        ]),
        card({
          title: 'The kinds of event that exist',
          subtitle: 'An event that does not match its shape is refused before it is stored.',
          body: table({
            caption: 'Event kinds',
            pageSize: 20,
            rows: schemas.map((s) => (typeof s === 'string' ? { type: s } : s)),
            empty: { title: 'No event kinds are registered' },
            columns: [
              { key: 'type', label: 'Kind', render: (r) => eventType(r.type) },
              { key: 'version', label: 'Version', num: true, render: (r) => (r.version === undefined ? '—' : String(r.version)) },
              { key: 'sensitivity', label: 'How sensitive', render: (r) => (r.sensitivity ? fmt.words(r.sensitivity) : '—') },
              { key: 'required', label: 'Always carries', render: (r) => (r.required ? Object.keys(r.required).map(fmt.words).join(', ') : '—') },
            ],
          }),
        }),
      );
    },
  });
  return host;
}

function runDispatch(reload) {
  return confirmThen(
    { title: 'Deliver waiting events now?', consequence: 'Runs one delivery pass straight away instead of waiting for the next. It is safe to run while the service is busy.', confirmLabel: 'Deliver now' },
    () => perform('dispatch_events', () => api.post(`${EVENTS}/dispatch`, {}), { success: 'Delivery pass done.', reload }),
  );
}

function reconcile(setResult) {
  return dialogForm({
    title: 'Look for events that went missing',
    description: 'Compares sessions and incidents with the events that announced them. A finished session should have a “submitted” event and every incident an “opened” event.',
    submitLabel: 'Look for them',
    initial: { sinceDays: 7 },
    fields: [
      { name: 'sinceDays', label: 'How many days back', type: 'number', min: 1, max: 90, required: true },
      { name: 'repair', label: 'Publish the missing ones', type: 'checkbox', required: false, hint: 'Leave this off to look first. Repairs are published as coming from the reconciler.' },
    ],
    onSubmit: async (v) => {
      const out = await api.post(`${EVENTS}/reconcile`, { sinceDays: Number(v.sinceDays), repair: !!v.repair });
      setResult(out, !!v.repair);
    },
  });
}

function purgeEvents(reload) {
  return confirmThen(
    { title: 'Delete old events?', consequence: 'Events delivered more than 30 days ago are deleted. Events that someone gave up on are kept for 180 days so they can be investigated.', confirmLabel: 'Delete old events', danger: true },
    () => perform('purge_events', () => api.post(`${EVENTS}/purge`, {}), { success: (o) => `Deleted ${fmt.number(o.deleted)} events.`, reload }),
  );
}

function toolsTab() {
  const resultHost = h('div', {});
  const show = (out, repaired) =>
    resultHost.replaceChildren(
      card({
        title: (out.missingEvents || []).length ? `${out.missingEvents.length} event${out.missingEvents.length === 1 ? ' is' : 's are'} missing` : 'No event is missing',
        subtitle: `Looked back to ${fmt.dateTime(out.checkedSince)}.`,
        tone: (out.missingEvents || []).length ? 'warn' : 'ok',
        body: h(
          'div',
          { class: 'stack' },
          repaired ? banner({ kind: 'ok', title: `${out.repaired} published`, live: false }) : null,
          (out.missingEvents || []).length ? table({ caption: 'Missing events', pageSize: 20, rows: out.missingEvents, columns: [{ key: 'type', label: 'Missing', render: (r) => eventType(r.type) }, { key: 'ref', label: 'For', render: (r) => refCell(r.ref) }] }) : null,
        ),
      }),
    );
  return h(
    'div',
    { class: 'stack stack-5' },
    h('div', { class: 'cluster' }, button({ label: 'Deliver waiting events now', icon: 'send', onClick: () => runDispatch(() => {}) }), button({ label: 'Look for missing events', icon: 'search', onClick: () => reconcile(show) }), button({ label: 'Delete old events', icon: 'trash', variant: 'danger', onClick: () => purgeEvents(() => {}) })),
    whatThisIs('These run on their own on a schedule. Run them here when you are investigating, or after a restore.'),
    resultHost,
  );
}

function traceTab() {
  const input = h('input', { class: 'input', type: 'text', 'aria-label': 'Event reference', placeholder: 'Paste an event reference', autocomplete: 'off' });
  const go = () => {
    const id = input.value.trim();
    if (id) traceEvent(id);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') go();
  });
  return card({ title: 'Trace one event', subtitle: 'See where it came from and which consumers received it. References are shown on parked events and in audit entries.', body: h('div', { class: 'cluster' }, input, button({ label: 'Trace it', variant: 'primary', onClick: go })) });
}

route('/admin/platform/events', {
  replaces: true,
  title: 'Events',
  roles: ADMIN,
  code: 'FE-OPS-004',
  nav: { group: 'Platform', label: 'Events', icon: 'activity', order: 4, groupOrder: 6 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Events', lede: 'The messages the service sends to its own parts and to the portal: who is keeping up, what was given up on, and the tools to put things right.' }),
      tabs({
        label: 'Events',
        tabs: [
          { id: 'consumers', label: 'Consumers', render: () => consumersTab(ctx) },
          { id: 'dead', label: 'Given up on', render: () => deadEventsTab(ctx) },
          { id: 'health', label: 'Health', render: () => healthTab(ctx) },
          { id: 'trace', label: 'Trace one', render: () => traceTab() },
          { id: 'tools', label: 'Tools', render: () => toolsTab() },
        ],
      }),
    );
  },
});

export { auth, when, toastError };
