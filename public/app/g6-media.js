// MEASUR Proctoring frontend, Batch G6: Camera and screen streaming (FE-INT-003).
// It replaces a generated page that asked for a session id typed from memory before it would show anything, showed stream quality
// and clock readings as raw objects, asked for no "kind" or "purpose" in its live-view check although the server refuses a check without
// both (so that button only ever returned 400), and ran "tidy abandoned streams" with no preview or confirmation. G6 lists sessions so
// one can be chosen, and shows what is wrong with a session's streams in the words an administrator would use on the phone to a candidate.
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
  ms,
  act,
  segmented,
  empty,
  refCell,
  whatThisIs,
  gauge,
  groupBy,
  inDialog,
} from './g6-kit.js';
import { lineChart } from './g1-charts.js';
import { copyButton } from './g1-ui.js';

/* ───────────── wording ───────────── */
const STREAM = { primary_cam: 'Camera', secondary_cam: 'Phone camera', screen: 'Screen', mic: 'Microphone' };
const streamName = (k) => STREAM[k] || words(k);
const LEVEL = { excellent: ['ok', 'Excellent'], good: ['ok', 'Good'], fair: ['warn', 'Fair'], poor: ['bad', 'Poor'] };
const levelChip = (l) => {
  const [tone, text] = LEVEL[l] || ['neutral', words(l)];
  return chip(tone, text);
};
const REFUSAL = {
  unknown_stream_kind: 'That kind of stream does not exist.',
  unknown_session: 'There is no such session.',
  not_assigned: 'This session is not assigned to you.',
  other_institution: 'This session belongs to another institution.',
  role_not_permitted: 'Your role is not allowed to watch this kind of stream.',
  session_finished: 'The session has finished, so there is nothing live to watch.',
  purpose_required: 'A reason of at least five characters is needed, so the view can be justified later.',
  stream_not_enabled: 'This exam’s rules do not record that kind of stream.',
  not_permitted_by_policy: 'This exam’s rules do not allow watching that kind of stream live.',
};
const refusalWord = (r) => REFUSAL[r] || words(r);

const STATE_TONE = { active: 'ok', waiting: 'info', admitted: 'info', paused: 'warn', locked: 'warn', disconnected: 'warn' };

/* ───────────── one session ───────────── */
async function openSession(s) {
  const [quality, ownership, clock] = await Promise.all([
    api.get(`/v1/admin/b7/media/sessions/${encodeURIComponent(s.id)}/quality`, { quiet: true }),
    api.get(`/v1/admin/b7/media/sessions/${encodeURIComponent(s.id)}/ownership`, { quiet: true }),
    api.get(`/v1/admin/b7/media/sessions/${encodeURIComponent(s.id)}/clock`, { quiet: true }),
  ]);
  const streams = Object.entries(quality.summary || {});
  const byKind = groupBy(quality.timeline || [], (p) => p.stream_kind);
  const check = async () => {
    const done = await dialogForm({
      title: 'Can this stream be watched live?',
      description: 'Asks the same question the live board asks before it opens a stream. The answer is recorded.',
      submitLabel: 'Ask',
      initial: { kind: 'primary_cam' },
      fields: [
        { name: 'kind', label: 'Which stream', type: 'select', required: true, options: Object.entries(STREAM).map(([value, label]) => ({ value, label })) },
        { name: 'purpose', label: 'Why you want to see it', type: 'text', required: true, minLength: 5, maxLength: 200, hint: 'For example “candidate says the camera is frozen”.' },
      ],
      onSubmit: async (v) => {
        const r = await inDialog('media.check', () => api.post('/v1/admin/b7/media/live-view-check', { sessionId: s.id, kind: v.kind, purpose: v.purpose.trim() }, { quiet: true }));
        outcome.replaceChildren(
          banner({
            kind: r.allowed ? 'ok' : 'warn',
            title: r.allowed ? `You may watch the ${streamName(v.kind).toLowerCase()}` : `You may not watch the ${streamName(v.kind).toLowerCase()}`,
            body: r.allowed ? 'The check was recorded.' : r.reasons.map(refusalWord).join(' '),
            live: true,
          }),
        );
        return true;
      },
    });
    void done;
  };
  const outcome = h('div', { 'aria-live': 'polite' });
  drawer({
    title: `Streams for ${s.student_ref}`,
    description: `${s.exam_id}, session ${fmt.shortId ? fmt.shortId(s.id) : s.id}`,
    size: 'lg',
    body: h(
      'div',
      { class: 'stack stack-5' },
      h('div', { class: 'g6-actions-row' }, button({ label: 'Can this be watched live?', onClick: check })),
      outcome,
      h('h3', {}, 'How good the picture has been'),
      streams.length
        ? h(
            'div',
            { class: 'stack stack-5' },
            streams.map(([kind, q]) => {
              const pts = (byKind.get(kind) || []).map((p) => ({ x: fmt.time ? fmt.time(p.at) : p.at, y: Number(p.score) }));
              const total = q.samples || 1;
              return card({
                title: streamName(kind),
                subtitle: `${plural(q.samples, 'reading')}. Worst stretch: ${plural(q.longestPoorRun, 'poor reading')} in a row.`,
                body: h(
                  'div',
                  { class: 'stack' },
                  h('div', { class: 'cluster' }, ['excellent', 'good', 'fair', 'poor'].map((l) => (q.levels?.[l] ? h('span', { class: 'cluster' }, levelChip(l), h('span', { class: 'small' }, `${q.levels[l]} (${Math.round((100 * q.levels[l]) / total)}%)`)) : null))),
                  pts.length > 1 ? lineChart({ label: `${streamName(kind)} quality over time`, points: pts }) : null,
                ),
              });
            }),
          )
        : h('p', { class: 'muted' }, 'No quality readings have arrived for this session yet.'),
      h('h3', {}, 'Does each stream have one owner?'),
      ownership.violations?.length
        ? findings(ownership.violations, { key: 'none', tone: 'bad', title: 'Streams with a problem', describe: (v) => `${streamName(v.kind)}: ${(v.violations || []).map((x) => words(typeof x === 'string' ? x : x.code || x.kind)).join(', ')}` })
        : h('p', { class: 'g6-clean' }, ownership.rooms ? `${plural(ownership.rooms, 'open stream')} checked. Each is published by the device it belongs to.` : 'No stream is open right now.'),
      h('h3', {}, 'Do the devices agree about the time?'),
      clock.devices?.length
        ? table({
            caption: 'Clock of each device',
            columns: [
              { key: 'deviceId', label: 'Device', render: (r) => refCell(r.deviceId) },
              { key: 'offsetMs', label: 'Ahead or behind', num: true, render: (r) => (r.offsetMs == null ? '—' : `${r.offsetMs > 0 ? '+' : ''}${ms(Math.abs(r.offsetMs)).replace(/^/, r.offsetMs < 0 ? '-' : '')}`) },
              { key: 'uncertaintyMs', label: 'Give or take', num: true, render: (r) => (r.uncertaintyMs == null ? '—' : ms(r.uncertaintyMs)) },
              { key: 'level', label: 'Matters?', render: (r) => (r.level === 'large' ? chip('bad', 'Yes, over 5 seconds') : r.level === 'notable' ? chip('warn', 'A little, over 1 second') : chip('ok', 'No')) },
            ],
            rows: clock.devices,
          })
        : h('p', { class: 'muted' }, 'No clock readings yet. Devices report their clocks while streaming.'),
      note('A phone whose clock is far out makes its video line up wrongly with the camera when a reviewer replays the exam.'),
    ),
  });
}

function sessionsTab(ctx) {
  const state = { state: '' };
  const holder = h('div', {});
  const draw = () => {
    holder.replaceChildren(
      region(ctx, {
        every: 20000,
        load: () => api.get(`/v1/admin/sessions?limit=100${state.state ? `&state=${state.state}` : ''}`, { signal: ctx.signal, quiet: true }),
        isEmpty: (d) => !d.items?.length,
        emptyState: { icon: 'video', title: 'No sessions in this state', message: 'Choose another state above.' },
        render: (d) =>
          table({
            caption: 'Choose a session to look at its streams',
            filter: { placeholder: 'Find a candidate or exam', keys: ['student_ref', 'exam_id'] },
            onRowClick: (r) => openSession(r),
            columns: [
              { key: 'student_ref', label: 'Candidate', sort: true, render: (r) => h('strong', {}, r.student_ref) },
              { key: 'exam_id', label: 'Exam', sort: true },
              { key: 'state', label: 'State', render: (r) => chip(STATE_TONE[r.state] || 'neutral', words(r.state)) },
              { key: 'started_at', label: 'Started', sort: true, render: (r) => (r.started_at ? when(r.started_at) : '—') },
              { key: 'id', label: '', render: (r) => button({ label: 'Look at streams', size: 'sm', onClick: () => openSession(r) }) },
            ],
            rows: d.items,
          }),
      }),
    );
  };
  draw();
  return h('div', { class: 'stack stack-5' }, whatThisIs('Choose a session to see how good its picture has been, whether each stream has one owner, and whether the devices agree about the time.'), segmented({ label: 'Show', options: [{ value: '', label: 'All' }, { value: 'active', label: 'Writing' }, { value: 'disconnected', label: 'Offline' }, { value: 'paused', label: 'Paused' }], value: '', onChange: (v) => { state.state = v; draw(); } }), holder);
}

/* ───────────── conflicts ───────────── */
const CONFLICT = {
  same_device_two_candidates: ['One device is used by two candidates', 'A single computer or phone has been paired to more than one candidate. This is how one person sits two people’s exams, or how a phone is shared by mistake.'],
  duplicate_stream: ['The same stream is being published twice', 'Two devices claim to be the same camera. One of them is probably an old tab left open.'],
};

function conflictsTab(ctx) {
  return region(ctx, {
    every: 30000,
    load: () => api.get('/v1/admin/b7/media/conflicts', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const list = d.findings || [];
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([{ label: 'Conflicts', value: String(list.length), tone: list.length ? 'bad' : 'ok' }, ...Object.entries(d.counts || {}).map(([k, n]) => ({ label: CONFLICT[k]?.[0] || words(k), value: String(n), tone: 'warn' }))]),
        list.length
          ? h(
              'div',
              { class: 'stack' },
              list.map((f) =>
                card({
                  title: CONFLICT[f.kind]?.[0] || words(f.kind),
                  actions: [chip(f.severity === 'high' ? 'bad' : 'warn', f.severity === 'high' ? 'Serious' : words(f.severity))],
                  body: h('div', { class: 'stack' }, h('p', {}, CONFLICT[f.kind]?.[1] || ''), h('p', { class: 'small' }, `${plural(f.candidates, 'candidate')} involved. Device fingerprint: `, h('code', {}, f.fingerprint), ' ', copyButton(f.fingerprint, { label: 'Copy' })), whatThisIs('For privacy this page shows a fingerprint, not a name. Give the fingerprint to the exam officer, who can see which candidates it refers to.', { kind: 'info' })),
                }),
              ),
            )
          : card({ title: 'No conflicts', body: h('p', { class: 'g6-clean' }, 'No device is shared between candidates and no stream is claimed twice.') }),
      );
    },
  });
}

/* ───────────── phones and browsers ───────────── */
function devicesTab(ctx) {
  return region(ctx, {
    load: async () => ({ pairing: await api.get('/v1/admin/b7/media/pairing/stats', { signal: ctx.signal, quiet: true }), browsers: await api.get('/v1/admin/b7/media/browsers', { signal: ctx.signal, quiet: true }) }),
    render: ({ pairing, browsers }) => {
      const list = browsers.browsers || [];
      const used = pairing.total ? Math.round((100 * pairing.used) / pairing.total) : null;
      return h(
        'div',
        { class: 'stack stack-5' },
        card({
          title: 'Phone pairing codes',
          subtitle: 'A candidate pairs a phone as a second camera by entering a short code.',
          body: h(
            'div',
            { class: 'stack' },
            figures([
              { label: 'Codes made', value: String(pairing.total) },
              { label: 'Used', value: String(pairing.used), hint: used === null ? undefined : `${used}% of codes` },
              { label: 'Waiting to be used', value: String(pairing.open) },
              { label: 'Expired unused', value: String(pairing.expiredUnused), tone: pairing.total && pairing.expiredUnused / pairing.total > 0.3 ? 'warn' : undefined, hint: 'The candidate never entered it.' },
            ]),
            pairing.total && pairing.expiredUnused / pairing.total > 0.3 ? whatThisIs('Many codes expire unused. Candidates may be finding pairing hard, or the code may be expiring too quickly. Ask the invigilators what candidates say.', { kind: 'warn' }) : null,
          ),
        }),
        card({
          title: 'Which browsers candidates use',
          subtitle: 'From the device check every candidate does before the exam. A high “blocked” share means that browser cannot run the exam properly.',
          body: list.length
            ? table({ caption: 'Browsers seen', initialSort: { key: 'reports', dir: 'desc' }, columns: [{ key: 'browser', label: 'Browser', render: (r) => h('strong', {}, r.browser) }, { key: 'reports', label: 'Checks', num: true, sort: true }, { key: 'averageScore', label: 'How ready (out of 100)', num: true, sort: true }, { key: 'blockedPercent', label: 'Could not start', num: true, sort: true, render: (r) => chip(r.blockedPercent >= 20 ? 'bad' : r.blockedPercent >= 5 ? 'warn' : 'ok', `${r.blockedPercent}%`) }], rows: list })
            : h('p', { class: 'muted' }, 'No device check has been recorded yet.'),
        }),
      );
    },
  });
}

/* ───────────── network ───────────── */
const ICE_ISSUE = {
  no_turn: 'There is no relay server. Candidates behind a strict firewall, which includes many campus networks, cannot stream. Set up a TURN server.',
  no_stun: 'There is no server to discover public addresses. Most home networks will fail to connect.',
  insecure_turn: 'The relay is reached without encryption.',
  default_credentials: 'The relay uses a shared password that has been published online.',
};

function networkTab(ctx) {
  const out = h('div', { 'aria-live': 'polite' });
  const host = region(ctx, {
    load: () => api.get('/v1/admin/b7/media/ice-history', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const probes = d.probes || [];
      const run = async () => {
        const r = await act(() => api.post('/v1/admin/b7/media/ice-check', {}, { quiet: true }), { success: 'Checked.', reload: () => host.reload() });
        if (r && r !== true) {
          out.replaceChildren(
            card({
              title: r.validation.ok ? 'The network settings look right' : 'The network settings have problems',
              subtitle: `${r.validation.stun} discovery server(s) and ${r.validation.turn} relay server(s) are set up. ${r.reachable} of ${r.total} answered.`,
              body: r.validation.issues.length
                ? h('ul', { class: 'g6-findings' }, r.validation.issues.map((i) => h('li', { class: ['g6-finding', `g6-finding-${i.level === 'error' ? 'bad' : 'warn'}`] }, chip(i.level === 'error' ? 'bad' : 'warn', i.level === 'error' ? 'Must fix' : 'Should fix'), h('span', {}, ICE_ISSUE[i.code] || i.message))))
                : h('p', { class: 'g6-clean' }, 'Nothing to fix.'),
            }),
          );
        }
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs('For video to reach the service, a candidate’s browser has to find a path through their network. Discovery (STUN) servers help most home networks; a relay (TURN) server is needed when a firewall blocks direct connections. This tests the servers the service is set up to use.'),
        h('div', { class: 'g6-actions-row' }, button({ label: 'Test the network path now', variant: 'primary', onClick: run })),
        out,
        probes.length
          ? table({ caption: 'Earlier tests', columns: [{ key: 'at', label: 'When', sort: true, render: (r) => when(r.at) }, { key: 'url', label: 'Server', render: (r) => h('code', { class: 'g6-wrap' }, String(r.url).replace(/\/\/[^@/]*@/, '//')) }, { key: 'kind', label: 'Kind', render: (r) => (r.kind === 'turn' ? 'Relay' : 'Discovery') }, { key: 'ok', label: 'Answered?', render: (r) => (r.ok ? chip('ok', 'Yes') : chip('bad', 'No')) }, { key: 'rtt_ms', label: 'Took', num: true, render: (r) => (r.rtt_ms == null ? '—' : ms(r.rtt_ms)) }], rows: probes, initialSort: { key: 'at', dir: 'desc' } })
          : h('p', { class: 'muted' }, 'No test has been run yet.'),
      );
    },
  });
  return host;
}

/* ───────────── tidy ───────────── */
function tidyTab() {
  const out = h('div', { 'aria-live': 'polite' });
  const run = async () => {
    const ok = await confirmDialog({
      title: 'Tidy up abandoned streams?',
      consequence: 'Closes rooms nobody is using, ends viewers who stopped watching, and deletes old connection signals and quality readings. Streams that are in use are not touched. This cannot be undone.',
      confirmLabel: 'Tidy up',
    });
    if (!ok) return;
    const r = await act(() => api.post('/v1/admin/b6/media/cleanup', {}, { quiet: true }), { action: 'video.manage' });
    if (r && r !== true) {
      const total = r.sessionsTornDown + r.idleRoomsClosed + r.staleViewersEnded + r.oldSignalsPurged + r.samplesPurged;
      out.replaceChildren(
        card({
          title: total ? 'Tidied' : 'Nothing needed tidying',
          body: kv([
            ['Sessions whose streams were closed', String(r.sessionsTornDown)],
            ['Idle rooms closed', String(r.idleRoomsClosed)],
            ['Viewers who stopped watching, ended', String(r.staleViewersEnded)],
            ['Old connection signals deleted', String(r.oldSignalsPurged)],
            ['Old quality readings deleted', String(r.samplesPurged)],
          ]),
        }),
      );
    }
  };
  return h('div', { class: 'stack stack-5' }, whatThisIs('This runs by itself in the background. Use it by hand when a candidate reports that a stream will not start because the previous one is still open.'), h('div', { class: 'g6-actions-row' }, button({ label: 'Tidy up abandoned streams', variant: 'danger', onClick: run })), out);
}

route('/admin/integration/media', {
  replaces: true,
  title: 'Camera and screen streaming',
  roles: ADMIN,
  code: 'FE-INT-003',
  nav: { group: 'Integration', label: 'Camera and screen', icon: 'video', order: 3, groupOrder: 8 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Camera and screen streaming', lede: 'Whether candidates’ cameras, phones and screens are reaching the service, and what to do when they are not.' }),
      tabs({
        label: 'Streaming',
        tabs: [
          { id: 'sessions', label: 'One session', render: () => sessionsTab(ctx) },
          { id: 'conflicts', label: 'Shared devices', render: () => conflictsTab(ctx) },
          { id: 'devices', label: 'Phones and browsers', render: () => devicesTab(ctx) },
          { id: 'network', label: 'Network path', render: () => networkTab(ctx) },
          { id: 'tidy', label: 'Tidy up', render: () => tidyTab() },
        ],
      }),
    );
  },
});
