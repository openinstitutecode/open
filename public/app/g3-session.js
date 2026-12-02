// MEASUR Proctoring frontend, Batch G3: one candidate session as seen from the desk (look side).
// FE-DSK-212 overview cards, 213 timeline filters and jump, 214 risk in words, 215 integrity panel, 216 reason-gated evidence,
// 217 screen view and 218 second-camera view. The acting side (talk, notes, pause, escalate) is in g3-session-act.js.
import { h, route, api, fmt, mount, poll } from './g1-core.js';
import {
  pageHead,
  card,
  chip,
  statusChip,
  button,
  banner,
  empty,
  tabs,
  table,
  modal,
  countdown,
  breadcrumbs,
  readable,
  stat,
  tag,
  icon,
  segmented,
  heatStrip,
  kv,
} from './g1-ui.js';
import {
  D,
  sessionHref,
  bandChip,
  connectionChip,
  severityChip,
  stateWord,
  facts,
  checkList,
  reasonDialog,
  plural,
  ago,
  minutesWords,
  muted,
  SEVERITY_KIND,
  toastError,
  toast,
  withLoading,
} from './g3-kit.js';
import { arrangementsCard, pinButton } from './g3-session-extras.js';
import { talkTab, notesTab, checklistTab, actTab, pauseCard } from './g3-session-act.js';

const base = (sid) => `/v1/b8/desk/sessions/${sid}`;

/* ───────── FE-DSK-212 overview cards ───────── */
function overviewCards(sid, ctx) {
  const host = h('div', {});
  const view = withLoading(
    host,
    () => api.get(`${D}/sessions/${sid}/cards`, { signal: ctx.signal, quiet: true }),
    (c) => {
      const idKind = { ok: 'ok', waiting: 'warn', problem: 'bad' }[c.identity.state] || 'neutral';
      const timeLeft = c.clock.timeLeftMs;
      const identityCard = card({
        title: 'Who is this?',
        actions: [
          chip(
            idKind,
            {
              ok: 'Identity checked',
              waiting: 'Identity not checked',
              problem: 'Identity problem',
            }[c.identity.state] || 'Unknown',
          ),
        ],
        body: facts([
          ['Candidate', c.studentRef],
          ['Attempt', `Number ${c.attemptNo}`],
          ['How it was checked', c.identity.method ? fmt.words(c.identity.method) : '—'],
          ['Checked by', c.identity.reviewer || (c.identity.method ? 'The system' : '—')],
          ['When', c.identity.checkedAt ? fmt.dateTime(c.identity.checkedAt) : '—'],
          [
            'Arrangements',
            c.arrangements.length
              ? c.arrangements.map((a) => fmt.words(a.kind)).join(', ')
              : 'None',
          ],
        ]),
      });
      const equipCard = card({
        title: 'What are they using?',
        actions: [
          c.equipment.preflight === false
            ? chip('bad', 'Device check failed')
            : c.equipment.preflight
              ? chip('ok', 'Device check passed')
              : chip('neutral', 'No device check'),
        ],
        body: h(
          'div',
          { class: 'stack stack-3' },
          c.equipment.userAgent
            ? h('p', { class: 'small g3-wrap' }, c.equipment.userAgent)
            : muted('The browser did not say what it is.'),
          c.equipment.battery
            ? h(
                'p',
                { class: 'small' },
                `Battery ${c.equipment.battery.level}%${c.equipment.battery.charging ? ', charging' : ', not charging'}`,
              )
            : null,
          c.equipment.streams.length
            ? h(
                'ul',
                { class: 'g3-streams' },
                c.equipment.streams.map((s) =>
                  h(
                    'li',
                    {},
                    chip(
                      { live: 'ok', lost: 'bad', expected: 'warn' }[s.state] || 'neutral',
                      `${fmt.words(s.kind)}: ${s.state === 'live' ? 'sending' : s.state === 'lost' ? `lost${s.lostSinceMinutes !== null ? ` ${minutesWords(s.lostSinceMinutes)} ago` : ''}` : 'not sending yet'}`,
                    ),
                  ),
                ),
              )
            : muted('No camera, microphone or screen feeds yet.'),
        ),
      });
      const net = c.connection.network;
      const lineCard = card({
        title: 'How is the connection?',
        actions: [connectionChip(c.connection.class)],
        body: facts([
          [
            'Last heard from',
            c.connection.heartbeatAgeSeconds === null
              ? 'Never'
              : `${c.connection.heartbeatAgeSeconds} s ago`,
          ],
          [
            'Feeds lost now',
            c.connection.lostStreams.length
              ? c.connection.lostStreams.map(fmt.words).join(', ')
              : 'None',
          ],
          ['Drops in this session', String(c.connection.dropsRecorded)],
          ['Last drop', c.connection.lastDropAt ? ago(c.connection.lastDropAt) : '—'],
          net
            ? [
                'Network test',
                `${fmt.words(net.verdict)} (${net.medianMs} ms, ${net.lossPct.toFixed(1)}% loss)`,
              ]
            : ['Network test', 'Not run'],
        ]),
      });
      const clockCard = card({
        title: 'Where are they in the exam?',
        actions: [statusChip('session', c.state)],
        body: h(
          'div',
          { class: 'stack stack-3' },
          typeof timeLeft === 'number' && ['active', 'disconnected'].includes(c.state)
            ? h(
                'div',
                {},
                h('span', { class: 'small muted' }, 'Time left '),
                countdown(Date.now() + timeLeft, { class: 'num strong' }),
              )
            : typeof timeLeft === 'number'
              ? h(
                  'p',
                  {},
                  h('span', { class: 'small muted' }, 'Time left '),
                  h('strong', { class: 'num' }, fmt.duration(timeLeft)),
                  c.state === 'paused'
                    ? h('span', { class: 'small muted' }, ' (stopped while paused)')
                    : null,
                )
              : muted('The exam has not started.'),
          facts([
            ['Started', c.clock.startedAt ? fmt.dateTime(c.clock.startedAt) : '—'],
            ['Ends', c.clock.deadlineAt ? fmt.dateTime(c.clock.deadlineAt) : '—'],
            ['Times paused', String(c.clock.pausedCount)],
            ['Paused in all', c.clock.pausedTotalMs ? fmt.duration(c.clock.pausedTotalMs) : '—'],
            c.clock.extraMinutes ? ['Extra time', `${c.clock.extraMinutes} min`] : null,
          ]),
        ),
      });
      return h('div', { class: 'grid g3-card-grid' }, identityCard, equipCard, lineCard, clockCard);
    },
    { signal: ctx.signal, skeletonLines: 3 },
  );
  poll(() => view.reload(), 12000, { signal: ctx.signal, immediate: false });
  return host;
}

/* ───────── FE-DSK-214 risk in words ───────── */
function riskWords(sid, ctx) {
  const host = h('div', {});
  withLoading(
    host,
    () => api.get(`${D}/sessions/${sid}/risk-words`, { signal: ctx.signal }),
    (d) => {
      const item = (i) =>
        h(
          'div',
          { class: 'g3-indicator stack stack-2' },
          h(
            'div',
            { class: 'cluster between' },
            h('strong', {}, i.topic),
            h(
              'div',
              { class: 'cluster cluster-2' },
              chip(i.needsLook ? 'warn' : 'info', i.needsLook ? 'Worth a look' : 'Open'),
              i.status !== 'open' ? tag(fmt.words(i.status)) : null,
            ),
          ),
          h('p', {}, i.sentence),
          h(
            'dl',
            { class: 'g3-facts g3-facts-wide' },
            h('dt', {}, 'What it does not mean'),
            h('dd', {}, i.doesNotMean),
            h('dt', {}, 'What to do first'),
            h('dd', {}, i.firstStep),
          ),
          i.facts.length
            ? h(
                'ul',
                { class: 'small muted' },
                i.facts.map((f) => h('li', {}, f)),
              )
            : null,
        );
      return card({
        title: 'Why this session is flagged',
        subtitle: d.reminder,
        body: h(
          'div',
          { class: 'stack stack-4' },
          h('p', { class: 'lede' }, d.headline),
          d.needsLook.length
            ? h(
                'div',
                { class: 'stack stack-3' },
                h('h4', {}, 'Worth a look now'),
                d.needsLook.map(item),
              )
            : null,
          d.alsoOpen.length
            ? h('div', { class: 'stack stack-3' }, h('h4', {}, 'Also open'), d.alsoOpen.map(item))
            : null,
          d.alreadyLookedAt.length
            ? h(
                'details',
                {},
                h(
                  'summary',
                  {},
                  `${plural(d.alreadyLookedAt.length, 'indicator')} already looked at`,
                ),
                h('div', { class: 'stack stack-3 mt-3' }, d.alreadyLookedAt.map(item)),
              )
            : null,
        ),
      });
    },
    { signal: ctx.signal, skeletonLines: 3 },
  );
  return host;
}

/* ───────── FE-DSK-215 integrity panel ───────── */
function integrityPanel(sid, ctx) {
  const host = h('div', {});
  const kind = { ok: 'ok', unknown: 'neutral', watch: 'warn', problem: 'bad' };
  const word = { ok: 'Fine', unknown: 'Not known yet', watch: 'Keep an eye', problem: 'Problem' };
  withLoading(
    host,
    () => api.get(`${D}/sessions/${sid}/integrity-panel`, { signal: ctx.signal }),
    (d) =>
      card({
        title: 'Is the record trustworthy?',
        actions: [chip(kind[d.overall], word[d.overall])],
        body: h(
          'div',
          { class: 'grid g3-card-grid' },
          section('Device clock', d.clock, [
            ['Samples', String(d.clock.samples)],
            [
              'Largest gap',
              d.clock.worstGapSeconds === null ? '—' : `${d.clock.worstGapSeconds} s`,
            ],
          ]),
          section('Signs of tampering', d.tamper, [
            ['Record check', fmt.words(d.tamper.recordState)],
            ['Events checked', d.tamper.eventsChecked ?? '—'],
            ['Evidence files checked', String(d.tamper.evidenceChecked)],
            ['Evidence files that failed', String(d.tamper.evidenceFailed)],
            ...d.tamper.signs.slice(0, 4).map((s) => [fmt.words(s.type), ago(s.at)]),
          ]),
          section('Uploads', d.upload, [
            ['Sealed', String(d.upload.sealed)],
            ['Still arriving', String(d.upload.uploading)],
            ['Behind by', d.upload.behindBytes ? fmt.bytes(d.upload.behindBytes) : '—'],
            [
              'Since last sealed',
              d.upload.minutesSinceLastSealed === null
                ? '—'
                : `${d.upload.minutesSinceLastSealed} min`,
            ],
          ]),
        ),
      }),
    { signal: ctx.signal, skeletonLines: 3 },
  );
  function section(title, s, rows) {
    return h(
      'div',
      { class: 'stack stack-3 g3-integrity' },
      h(
        'div',
        { class: 'cluster between' },
        h('h4', {}, title),
        chip(kind[s.state], word[s.state]),
      ),
      h('p', { class: 'small' }, s.sentence),
      facts(rows),
    );
  }
  return host;
}

/* ───────── FE-DSK-213 timeline with filters and jump ───────── */
const TL_CATS = [
  ['event', 'Events'],
  ['alert', 'Alerts'],
  ['warning', 'Messages'],
  ['pause', 'Pauses'],
  ['interruption', 'Interruptions'],
  ['note', 'Notes'],
  ['transition', 'State changes'],
];
const SEV_ORDER = ['info', 'low', 'medium', 'high', 'critical'];

export function timelineTab(sid, ctx, { onPick } = {}) {
  const state = {
    categories: new Set(TL_CATS.map((c) => c[0])),
    severity: '',
    search: '',
    around: '',
    from: '',
    to: '',
  };
  const picked = new Set();
  const host = h('div', {});
  const list = h('div', {});
  const controls = h('div', { class: 'stack stack-3' });
  let data = null;
  let view;

  const query = () => ({
    categories: [...state.categories].join(',') || undefined,
    severity: state.severity || undefined,
    search: state.search || undefined,
    around: state.around || undefined,
    from: state.from || undefined,
    to: state.to || undefined,
    window: 30,
  });

  function paintControls() {
    mount(
      controls,
      h(
        'div',
        { class: 'cluster', role: 'group', 'aria-label': 'Kinds of entry' },
        TL_CATS.map(([id, label]) => {
          const on = state.categories.has(id);
          const n = data?.categories?.[id];
          return button({
            label: `${label}${n !== undefined ? ` (${n})` : ''}`,
            size: 'sm',
            variant: on ? 'primary' : 'secondary',
            'aria-pressed': String(on),
            onClick: () => {
              on ? state.categories.delete(id) : state.categories.add(id);
              view.reload();
            },
          });
        }),
      ),
      h(
        'div',
        { class: 'cluster' },
        h(
          'label',
          { class: 'cluster cluster-2 small' },
          'At least',
          h(
            'select',
            {
              class: 'select',
              'aria-label': 'Lowest severity to show',
              onChange: (e) => {
                state.severity = e.target.value;
                view.reload();
              },
            },
            h('option', { value: '' }, 'any severity'),
            SEV_ORDER.slice(1).map((s) =>
              h('option', { value: s, selected: state.severity === s }, fmt.words(s)),
            ),
          ),
        ),
        h('input', {
          class: 'input g3-search',
          type: 'search',
          placeholder: 'Search the timeline',
          'aria-label': 'Search the timeline',
          value: state.search,
          onChange: (e) => {
            state.search = e.target.value.trim();
            view.reload();
          },
        }),
        h(
          'label',
          { class: 'cluster cluster-2 small' },
          'Jump to',
          h('input', {
            class: 'input g3-minutes',
            type: 'text',
            inputmode: 'numeric',
            placeholder: 'minutes in, e.g. 45',
            'aria-label': 'Jump to this many minutes after the start',
            value: state.around.replace(/^\+/, ''),
            onChange: (e) => {
              const v = e.target.value.trim();
              state.around = v ? `+${v.replace(/\D/g, '')}` : '';
              view.reload();
            },
          }),
        ),
        button({
          label: 'Show everything',
          size: 'sm',
          variant: 'tertiary',
          onClick: () => {
            state.severity = '';
            state.search = '';
            state.around = '';
            state.categories = new Set(TL_CATS.map((c) => c[0]));
            view.reload();
          },
        }),
      ),
    );
  }

  view = withLoading(
    list,
    async () => {
      data = await api.get(`${D}/sessions/${sid}/timeline`, {
        query: query(),
        signal: ctx.signal,
        quiet: true,
      });
      paintControls();
      return data;
    },
    (d) => {
      if (!d.total)
        return empty({
          icon: 'activity',
          title: 'Nothing recorded yet',
          message: 'Entries appear as the session goes on.',
        });
      return h(
        'div',
        { class: 'stack stack-4' },
        d.strip.length
          ? h(
              'div',
              { class: 'stack stack-2' },
              h(
                'p',
                { class: 'small muted' },
                `Activity across ${minutesWords(d.spanMinutes)}. Each block is five minutes.`,
              ),
              heatStrip({
                values: d.strip.map((b) => b.count),
                label: 'Activity over the session',
              }),
            )
          : null,
        h(
          'p',
          { class: 'small muted', role: 'status' },
          d.shown === d.total
            ? `${plural(d.total, 'entry', 'entries')}.`
            : `Showing ${d.shown} of ${d.total}.`,
          d.truncated ? ' Older entries are not loaded.' : '',
        ),
        onPick
          ? h(
              'p',
              { class: 'small' },
              'Tick the moments you want to point to, then use "Raise an incident" on the next tab.',
            )
          : null,
        table({
          caption: 'Session timeline',
          dense: true,
          rowClass: (r) => (d.items[d.nearestIndex] === r ? 'g3-row-hit' : ''),
          columns: [
            ...(onPick
              ? [
                  {
                    key: 'pick',
                    label: 'Use',
                    render: (r) =>
                      r.category === 'event' || r.category === 'alert'
                        ? h('input', {
                            type: 'checkbox',
                            'aria-label': `Use ${r.plain}`,
                            checked: picked.has(r.id),
                            onChange: (e) => {
                              e.target.checked ? picked.add(r.id) : picked.delete(r.id);
                              onPick([...picked], d.items);
                            },
                          })
                        : null,
                  },
                ]
              : []),
            {
              key: 'at',
              label: 'When',
              num: true,
              value: (r) => r.at,
              render: (r) =>
                h(
                  'span',
                  {},
                  fmt.time(r.at),
                  r.offsetMinutes !== null
                    ? h('span', { class: 'small muted' }, ` (${r.offsetMinutes} min in)`)
                    : null,
                ),
            },
            { key: 'plain', label: 'What happened' },
            { key: 'category', label: 'Kind', render: (r) => tag(fmt.words(r.category)) },
            {
              key: 'severity',
              label: 'Severity',
              render: (r) =>
                r.severity && r.severity !== 'info'
                  ? severityChip(r.severity)
                  : h('span', { class: 'faint' }, '—'),
            },
          ],
          rows: d.items,
        }),
      );
    },
    { signal: ctx.signal, skeletonLines: 4 },
  );
  mount(host, controls, list);
  paintControls();
  host.picked = () => [...picked];
  return host;
}

/* ───────── FE-DSK-216 evidence with a reason ───────── */
function decodeBytes(bytes) {
  if (!bytes) return null;
  if (typeof bytes === 'string') {
    const bin = atob(bytes);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }
  if (bytes.type === 'Buffer' && Array.isArray(bytes.data)) return Uint8Array.from(bytes.data);
  return null;
}

export function evidenceTab(sid, ctx) {
  const host = h('div', {});
  const trail = h('div', {});
  const reasonsPromise = api
    .get(`${D}/evidence-reasons`, { signal: ctx.signal, quiet: true })
    .then((d) => d.items)
    .catch(() => []);
  const view = withLoading(
    host,
    () => api.get(`${base(sid)}/evidence`, { signal: ctx.signal }),
    (d) =>
      table({
        caption: 'Evidence for this session',
        columns: [
          { key: 'kind', label: 'Kind', render: (r) => fmt.words(r.kind || r.type || 'file') },
          {
            key: 'at',
            label: 'Recorded',
            num: true,
            value: (r) => r.at || r.createdAt,
            render: (r) => fmt.dateTime(r.at || r.createdAt),
          },
          {
            key: 'sealed',
            label: 'Sealed',
            render: (r) =>
              chip(
                r.state === 'sealed' || r.sealed ? 'ok' : 'warn',
                r.state === 'sealed' || r.sealed ? 'Sealed' : 'Not sealed yet',
              ),
          },
          {
            key: 'open',
            label: '',
            render: (r) =>
              button({
                label: 'Open with a reason',
                size: 'sm',
                icon: 'eye',
                onClick: () => open(r),
              }),
          },
        ],
        rows: d.items || [],
        empty: {
          icon: 'folder',
          title: 'No evidence yet',
          message: 'Evidence appears here as it is saved and sealed.',
        },
      }),
    { signal: ctx.signal },
  );

  async function open(row) {
    const reasons = await reasonsPromise;
    const res = await reasonDialog({
      title: 'Why are you opening this?',
      intro:
        'Evidence is private. Opening it is recorded with your reason, and supervisors can see who opened what.',
      reasons: reasons.map((r) => ({ value: r.code, label: r.label })),
      noteRequiredFor: ['other'],
      minNote: 10,
      confirmLabel: 'Open the evidence',
    });
    if (!res) return;
    try {
      const r = await api.post(`${D}/sessions/${sid}/evidence/${row.id || row.evidenceId}/open`, {
        reasonCode: res.reason,
        note: res.note || undefined,
      });
      show(r);
      trailView.reload();
    } catch (e) {
      toastError(e);
    }
  }
  function show(r) {
    const bytes = decodeBytes(r.bytes);
    let media = null;
    if (bytes && r.mime) {
      const url = URL.createObjectURL(new Blob([bytes], { type: r.mime }));
      media = r.mime.startsWith('image/')
        ? h('img', { class: 'g3-evidence-media', src: url, alt: 'Evidence image' })
        : r.mime.startsWith('video/')
          ? h('video', { class: 'g3-evidence-media', src: url, controls: true })
          : r.mime.startsWith('audio/')
            ? h('audio', { src: url, controls: true })
            : h('a', { href: url, download: `evidence-${r.evidenceId}` }, 'Download the file');
    }
    modal({
      title: 'Evidence',
      size: 'lg',
      body: h(
        'div',
        { class: 'stack stack-3' },
        h(
          'p',
          { class: 'small' },
          `Opened for: ${r.reason.label}. You have opened evidence ${r.openedThisHour} of ${r.hourlyLimit} times this hour.`,
        ),
        media || readable({ mime: r.mime, note: 'This file type cannot be shown here.' }),
        h('p', { class: 'small muted' }, `Watermark: ${r.watermark}`),
      ),
      actions: [{ label: 'Close', variant: 'primary' }],
    });
  }
  const trailView = withLoading(
    trail,
    () => api.get(`${D}/sessions/${sid}/evidence-trail`, { signal: ctx.signal, quiet: true }),
    (d) =>
      d.items.length
        ? table({
            caption: `Who opened evidence here (${d.scope === 'everyone' ? 'everyone' : 'only you'})`,
            dense: true,
            columns: [
              { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) },
              { key: 'by', label: 'Who' },
              { key: 'reason', label: 'Reason' },
              { key: 'note', label: 'Note' },
            ],
            rows: d.items,
          })
        : muted('Nobody has opened evidence for this session yet.'),
    { signal: ctx.signal },
  );
  return h(
    'div',
    { class: 'stack stack-5' },
    host,
    card({ title: 'Who opened evidence here', body: trail }),
  );
}

/* ───────── FE-DSK-217 and 218 live views ───────── */
export function liveViewTab(sid, ctx, kind) {
  const label = kind === 'screen' ? 'screen' : 'second camera';
  const host = h('div', {});
  let timer = null;
  const view = withLoading(
    host,
    () => api.get(`${D}/sessions/${sid}/live/${kind}`, { signal: ctx.signal, quiet: true }),
    (s) => {
      const panel = s.panel;
      const ok = s.policy.ok && s.permitted;
      const feed = panel.feed || { state: 'none' };
      const health = panel.health;
      const facts1 =
        kind === 'screen'
          ? facts([
              ['Feed', fmt.words(feed.state)],
              [
                'Share lost',
                `${panel.shareLosses.count} times, ${fmt.duration(panel.shareLosses.totalMs)} in all`,
              ],
              [
                'Lost right now',
                panel.shareLosses.open
                  ? `${fmt.words(panel.shareLosses.open.reason)} for ${fmt.duration(panel.shareLosses.open.sinceMs)}`
                  : 'No',
              ],
              [
                'Recent window changes',
                panel.recentFocusEvents.length
                  ? panel.recentFocusEvents
                      .map((e) => `${fmt.words(e.type)} ${ago(e.at)}`)
                      .join('; ')
                  : 'None',
              ],
            ])
          : facts([
              ['Policy', fmt.words(panel.policy)],
              ['Connected', panel.connected ? 'Yes' : 'No'],
              [
                'Device',
                panel.device ? `${panel.device.label} (${fmt.words(panel.device.kind)})` : '—',
              ],
              ['Feed', fmt.words(feed.state)],
              ['Earlier devices', String(panel.previousDevices)],
            ]);
      const grant = s.grant;
      const viewer = h('div', { class: 'g3-live', dataset: { kind } });
      if (grant) {
        viewer.append(
          h(
            'div',
            {
              class: 'g3-live-stage',
              role: 'img',
              'aria-label': `Live ${label} of this candidate`,
            },
            h('video', {
              class: 'g3-live-video',
              dataset: { liveFeed: kind, sessionId: sid },
              autoplay: true,
              muted: true,
              playsinline: true,
            }),
            h(
              'p',
              { class: 'small muted g3-live-note' },
              "Connecting to the live feed. If nothing appears, the candidate's feed may be lost.",
            ),
          ),
          h(
            'div',
            { class: 'cluster between' },
            h(
              'div',
              {},
              h('span', { class: 'small muted' }, 'Permission ends in '),
              countdown(Date.now() + grant.secondsLeft * 1000, {
                class: 'num strong',
                onDone: () => view.reload(),
              }),
            ),
            button({
              label: `Stop watching`,
              variant: 'secondary',
              icon: 'eye-off',
              onClick: async () => {
                await api.post(`${D}/live/${grant.id}/end`);
                view.reload();
              },
            }),
          ),
        );
      }
      return h(
        'div',
        { class: 'stack stack-4' },
        !s.policy.ok
          ? banner({ kind: 'info', title: `The ${label} cannot be watched`, body: s.policy.why })
          : null,
        !s.permitted && s.policy.ok
          ? banner({
              kind: 'info',
              title: 'Your role cannot watch this',
              body: 'Ask a supervisor if you need to look.',
            })
          : null,
        health && health !== 'ok' && health !== 'not_required'
          ? banner({
              kind: health === 'bad' ? 'bad' : 'warn',
              title: `The ${label} has a problem`,
              body: (panel.issues || []).join('. ') || 'The feed is not healthy.',
            })
          : null,
        card({ title: `The candidate's ${label}`, body: facts1 }),
        grant
          ? viewer
          : card({
              title: `Watch the ${label} live`,
              subtitle: `You get ${s.grantMinutes} minutes at a time. Every view is recorded with your reason, and the candidate's exam is marked as watched.`,
              body: button({
                label: `Watch the ${label}…`,
                variant: 'primary',
                icon: 'eye',
                disabled: !ok,
                onClick: () => request(),
              }),
            }),
        h('details', {}, h('summary', {}, 'Who has watched this'), historyBox()),
      );
    },
    { signal: ctx.signal, skeletonLines: 3 },
  );

  function historyBox() {
    const box = h('div', { class: 'mt-3' });
    withLoading(
      box,
      () => api.get(`${D}/sessions/${sid}/live-history`, { signal: ctx.signal, quiet: true }),
      (d) =>
        d.items.filter((i) => i.kind === kind).length
          ? table({
              caption: 'Viewing history',
              dense: true,
              columns: [
                { key: 'startedAt', label: 'Started', render: (r) => fmt.dateTime(r.startedAt) },
                { key: 'by', label: 'Who' },
                { key: 'reason', label: 'Reason' },
                {
                  key: 'endedAt',
                  label: 'Ended',
                  render: (r) => (r.endedAt ? fmt.time(r.endedAt) : 'Time ran out or still open'),
                },
              ],
              rows: d.items.filter((i) => i.kind === kind),
            })
          : muted('Nobody has watched it yet.'),
      { signal: ctx.signal },
    );
    return box;
  }
  async function request() {
    const res = await reasonDialog({
      title: `Watch the ${label}?`,
      intro: 'The candidate can be told they are being watched. Only watch when you have a reason.',
      reasons: [
        { value: 'Checking an alert', label: 'I am checking an alert' },
        { value: 'The candidate asked for help', label: 'The candidate asked for help' },
        { value: 'Technical problem', label: 'A technical problem' },
        { value: 'other', label: 'Another reason (explain)' },
      ],
      noteRequiredFor: ['other'],
      minNote: 5,
      confirmLabel: 'Start watching',
    });
    if (!res) return;
    const reason =
      res.reason === 'other' ? res.note : `${res.reason}${res.note ? `: ${res.note}` : ''}`;
    try {
      await api.post(`${D}/sessions/${sid}/live`, { kind, reason });
      view.reload();
    } catch (e) {
      toastError(e);
    }
  }
  return host;
}

/* ───────── the page ───────── */
route('/desk/session/:sid', {
  title: 'Session',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-212',
  replaces: true,
  sample: { path: '/desk/session/$SESSION_ID' },
  render(ctx) {
    const sid = ctx.params.sid;
    const head = h('div', {});
    const t = tabs({
      label: 'Session sections',
      persist: `desk.session.${sid}`,
      tabs: [
        {
          id: 'overview',
          label: 'Overview',
          render: () =>
            h(
              'div',
              { class: 'stack stack-5' },
              overviewCards(sid, ctx),
              arrangementsCard(sid, ctx),
              riskWords(sid, ctx),
              integrityPanel(sid, ctx),
              pauseCard(sid, ctx),
            ),
        },
        { id: 'timeline', label: 'Timeline', render: () => timelineTab(sid, ctx) },
        { id: 'evidence', label: 'Evidence', render: () => evidenceTab(sid, ctx) },
        { id: 'screen', label: 'Screen', render: () => liveViewTab(sid, ctx, 'screen') },
        { id: 'second', label: 'Second camera', render: () => liveViewTab(sid, ctx, 'secondary') },
        { id: 'talk', label: 'Talk to candidate', render: () => talkTab(sid, ctx) },
        { id: 'notes', label: 'Notes and marks', render: () => notesTab(sid, ctx) },
        { id: 'checklist', label: 'Checklist', render: () => checklistTab(sid, ctx) },
        { id: 'act', label: 'Raise or hand up', render: () => actTab(sid, ctx) },
      ],
    });
    const paintHead = () =>
      withLoading(
        head,
        () => api.get(`${D}/sessions/${sid}/cards`, { signal: ctx.signal, quiet: true }),
        (c) =>
          h(
            'div',
            { class: 'cluster between' },
            h(
              'div',
              { class: 'cluster' },
              h('h2', {}, c.studentRef),
              statusChip('session', c.state),
              connectionChip(c.connection.class),
              c.identity.state === 'problem' ? chip('bad', 'Identity problem') : null,
              pinButton(sid),
            ),
            typeof c.clock.timeLeftMs === 'number' && c.state === 'active'
              ? h(
                  'div',
                  {},
                  h('span', { class: 'small muted' }, 'Time left '),
                  countdown(Date.now() + c.clock.timeLeftMs, { class: 'num strong' }),
                )
              : null,
          ),
        { signal: ctx.signal, skeletonLines: 1, isEmpty: () => false },
      );
    paintHead();
    poll(() => paintHead(), 30000, { signal: ctx.signal, immediate: false });
    return h(
      'div',
      { class: 'stack stack-5' },
      breadcrumbs([{ label: 'Live board', href: '#/desk/board' }, { label: 'Session' }]),
      pageHead({
        title: 'Session',
        lede: 'Look first, ask the candidate, and only then act. Nothing on this page is a verdict.',
      }),
      head,
      t.el || t,
    );
  },
});
