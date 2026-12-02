// MEASUR Proctoring frontend, Batch G3: the working queues of the desk.
// FE-DSK-234 group interruption, 236 connection drop heat strip, 238 answer templates, 242 handover read-and-accept,
// 249 wall bandwidth guard, and the personal pages that make the other features usable: my bookmarks (222), my mentions (223),
// my breaks (266) and desk preferences (201).
import { h, route, api, fmt, mount, poll, local, download, toCsv, auth } from './g1-core.js';
import {
  pageHead,
  card,
  chip,
  button,
  banner,
  empty,
  tabs,
  table,
  tag,
  toast,
  toastError,
  progress,
  segmented,
  switchControl,
  modal,
  promptDialog,
  confirmDialog,
  heatStrip,
  stat,
  searchBox,
  icon,
} from './g1-ui.js';
import {
  D,
  sessionHref,
  examPicker,
  plural,
  ago,
  minutesWords,
  muted,
  facts,
  reasonDialog,
  countConfirm,
  connectionChip,
  stateWord,
  deskPrefs,
  loadDeskPrefs,
  saveDeskPrefs,
  severityChip,
  withLoading,
} from './g3-kit.js';

/* ───────── FE-DSK-234 group interruption ───────── */
function groupEvents(ctx) {
  const host = h('div', {});
  const listHost = h('div', {});
  const formHost = h('div', {});
  const picked = new Set();
  let causes = [];
  let tiles = [];
  let cause = '';
  let note = '';

  const listView = withLoading(
    listHost,
    () => api.get(`${D}/group-interruptions`, { signal: ctx.signal, quiet: true }),
    (d) =>
      d.items.length
        ? table({
            caption: 'Group events',
            columns: [
              { key: 'startedAt', label: 'Started', render: (r) => fmt.dateTime(r.startedAt) },
              { key: 'label', label: 'Cause' },
              { key: 'members', label: 'Candidates', num: true },
              { key: 'note', label: 'Note' },
              {
                key: 'open',
                label: 'State',
                render: (r) =>
                  r.open
                    ? chip('warn', `Open for ${minutesWords(r.openMinutes)}`)
                    : chip('neutral', `Closed ${ago(r.endedAt)}`),
              },
              {
                key: 'act',
                label: '',
                render: (r) =>
                  r.open
                    ? button({
                        label: 'End it',
                        size: 'sm',
                        variant: 'primary',
                        onClick: () => close(r),
                      })
                    : null,
              },
            ],
            rows: d.items,
          })
        : muted('No group events yet.'),
    { signal: ctx.signal },
  );

  async function close(r) {
    const res = await reasonDialog({
      title: 'End this group event?',
      intro: `It has been open for ${minutesWords(r.openMinutes)}. Ending it closes the interruption for all ${r.members} candidates together. Time credit is decided separately.`,
      noteLabel: 'What was done? (optional)',
      requireReason: false,
      confirmLabel: 'End the event',
    });
    if (!res) return;
    try {
      const out = await api.post(`${D}/group-interruptions/${r.id}/close`, {
        note: res.note || undefined,
      });
      toast(`Closed for ${plural(out.closed, 'candidate')}.`);
      listView.reload();
    } catch (e) {
      toastError(e);
    }
  }

  const picker = examPicker({ signal: ctx.signal, onChange: () => loadTiles() });

  async function loadTiles() {
    const examId = picker.value();
    if (!examId) return;
    try {
      const d = await api.get(`${D}/board`, {
        query: { examId, limit: 500 },
        signal: ctx.signal,
        quiet: true,
      });
      tiles = d.items;
      picked.clear();
      paintForm();
    } catch (e) {
      if (e?.name !== 'AbortError') toastError(e);
    }
  }

  function paintForm() {
    const causeSelect = h(
      'select',
      {
        class: 'select',
        'aria-label': 'What caused it',
        onChange: (e) => {
          cause = e.target.value;
        },
      },
      h('option', { value: '' }, 'What caused it?'),
      causes.map((c) => h('option', { value: c.code, selected: cause === c.code }, c.label)),
    );
    const noteInput = h('input', {
      class: 'input',
      type: 'text',
      maxlength: 300,
      value: note,
      'aria-label': 'A short note',
      placeholder: 'A short note (required if the cause is "another cause")',
      onInput: (e) => {
        note = e.target.value;
      },
    });
    const countText = h('span', { class: 'small', role: 'status' }, `${picked.size} selected`);
    const boxes = tiles.map((t) => {
      const box = h('input', {
        type: 'checkbox',
        checked: picked.has(t.sessionId),
        'aria-label': `Include ${t.studentRef}`,
        onChange: () => {
          box.checked ? picked.add(t.sessionId) : picked.delete(t.sessionId);
          countText.textContent = `${picked.size} selected`;
        },
      });
      return h(
        'label',
        { class: 'checkbox g3-pick' },
        box,
        h(
          'span',
          {},
          h('strong', {}, t.studentRef),
          ' ',
          h('span', { class: 'small muted' }, stateWord(t.state)),
        ),
      );
    });
    mount(
      formHost,
      card({
        title: 'Record one cause for many candidates',
        subtitle:
          'Use this when the same thing interrupted several people at once, such as a power cut. It opens one interruption on each chosen candidate and links them.',
        body: h(
          'div',
          { class: 'stack stack-3' },
          h('div', { class: 'cluster' }, picker.el, causeSelect),
          noteInput,
          h(
            'div',
            { class: 'cluster' },
            button({
              label: 'Select everyone shown',
              size: 'sm',
              onClick: () => {
                tiles.forEach((t) => picked.add(t.sessionId));
                paintForm();
              },
            }),
            button({
              label: 'Select those with a lost connection',
              size: 'sm',
              onClick: () => {
                tiles
                  .filter((t) => t.connectionClass === 'lost')
                  .forEach((t) => picked.add(t.sessionId));
                paintForm();
              },
            }),
            button({
              label: 'Clear',
              size: 'sm',
              variant: 'tertiary',
              onClick: () => {
                picked.clear();
                paintForm();
              },
            }),
            countText,
          ),
          tiles.length
            ? h('div', { class: 'g3-pick-grid' }, boxes)
            : muted('Nobody is sitting this exam right now.'),
          button({
            label: 'Record the group event…',
            variant: 'primary',
            icon: 'alert-triangle',
            disabled: !tiles.length,
            onClick: async () => {
              if (!cause) {
                toast('Choose a cause first.', { kind: 'warn' });
                return;
              }
              if (picked.size < 2) {
                toast(
                  'Choose at least two candidates. For one candidate use an ordinary interruption.',
                  { kind: 'warn' },
                );
                return;
              }
              const ok = await countConfirm({
                title: 'Record this group event?',
                consequence:
                  'An interruption starts on each chosen candidate now. It stays open until you end the event.',
                count: picked.size,
                confirmLabel: 'Record it',
              });
              if (!ok) return;
              try {
                const r = await api.post(`${D}/exams/${picker.value()}/group-interruptions`, {
                  sessionIds: [...picked],
                  cause,
                  note: note || undefined,
                });
                toast(`Recorded for ${plural(r.members, 'candidate')}: ${r.label}.`);
                picked.clear();
                note = '';
                listView.reload();
                paintForm();
              } catch (e) {
                toastError(e);
              }
            },
          }),
        ),
      }),
    );
  }

  api.get(`${D}/interruption-causes`, { signal: ctx.signal, quiet: true }).then((d) => {
    causes = d.items;
    picker.ready.then(loadTiles);
  });
  return h(
    'div',
    { class: 'stack stack-5' },
    formHost,
    card({ title: 'Group events', body: listHost }),
  );
}

route('/desk/interruptions', {
  title: 'Interruptions',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-234',
  replaces: true,
  nav: { group: 'Live desk', label: 'Interruptions', icon: 'zap', order: 8 },
  render(ctx) {
    const queue = h('div', {});
    const qView = withLoading(
      queue,
      () => api.get('/v1/b8/desk/interruptions', { signal: ctx.signal, quiet: true }),
      (d) =>
        d.count
          ? table({
              caption: 'Open interruptions and technical problems',
              columns: [
                { key: 'studentRef', label: 'Candidate', sort: true },
                { key: 'summary', label: 'What' },
                { key: 'kind', label: 'Kind', render: (r) => tag(fmt.words(r.kind)) },
                {
                  key: 'waitingMs',
                  label: 'For',
                  num: true,
                  sort: true,
                  render: (r) => fmt.duration(r.waitingMs),
                },
                {
                  key: 'open',
                  label: '',
                  render: (r) =>
                    button({ label: 'Open', size: 'sm', href: sessionHref(r.sessionId) }),
                },
              ],
              rows: d.items,
            })
          : empty({
              icon: 'check-circle',
              title: 'Nothing is interrupted',
              message: 'Problems with connections, devices and pause requests show here.',
            }),
      { signal: ctx.signal },
    );
    poll(() => qView.reload(), 8000, { signal: ctx.signal, immediate: false });
    const t = tabs({
      persist: 'interruptions',
      label: 'Interruption sections',
      active: 'queue',
      tabs: [
        { id: 'queue', label: 'Needs attention', render: () => queue },
        { id: 'group', label: 'Group events', render: () => groupEvents(ctx) },
      ],
    });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Interruptions',
        lede: 'Technical problems and pauses that need you, and one place to record a cause that hit many candidates at once.',
      }),
      t,
    );
  },
});

/* ───────── FE-DSK-236 connections with the drop heat strip ───────── */
route('/desk/connections', {
  title: 'Connections',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-236',
  replaces: true,
  nav: { group: 'Live desk', label: 'Connections', icon: 'wifi', order: 9 },
  render(ctx) {
    const stripHost = h('div', {});
    const listHost = h('div', {});
    let bucket = 5;
    const picker = examPicker({ signal: ctx.signal, onChange: () => stripView?.reload() });
    let stripView;
    const paintStrip = () => {
      stripView = withLoading(
        stripHost,
        async () => {
          await picker.ready;
          if (!picker.value())
            return { buckets: [], total: 0, worst: null, sessionsWatched: 0, noExam: true };
          return api.get(`${D}/exams/${picker.value()}/drop-strip`, {
            query: { bucket },
            signal: ctx.signal,
            quiet: true,
          });
        },
        (d) => {
          if (d.noExam) return empty({ icon: 'calendar', title: 'No exam chosen' });
          if (!d.buckets.length)
            return empty({
              icon: 'wifi',
              title: 'No connection drops',
              message: 'Nothing has been recorded for this exam yet.',
            });
          const strip = d.buckets.map((b) => b.candidates);
          return h(
            'div',
            { class: 'stack stack-3' },
            d.worst && d.worst.sharedCause
              ? banner({
                  kind: 'warn',
                  title: 'Many candidates dropped at the same time',
                  body: `${d.worst.candidates} candidates (${d.worst.share}% of those you can see) lost their connection around ${fmt.time(d.worst.from)}. That points to a shared cause, not to the candidates. Consider recording a group event.`,
                  actions: [
                    button({
                      label: 'Record a group event',
                      href: '#/desk/interruptions?tab=group',
                    }),
                  ],
                })
              : null,
            h(
              'p',
              { class: 'small muted' },
              `${plural(d.total, 'drop')} across ${plural(d.sessionsWatched, 'candidate')}, in ${bucket}-minute blocks. Darker means more candidates dropped in that block.`,
            ),
            heatStrip({ values: strip, label: 'Candidates who dropped, block by block' }),
            h(
              'div',
              { class: 'cluster between small muted' },
              h('span', {}, fmt.time(d.buckets[0].from)),
              h('span', {}, fmt.time(d.buckets[d.buckets.length - 1].from)),
            ),
          );
        },
        { signal: ctx.signal },
      );
    };
    paintStrip();
    const size = segmented({
      label: 'Block size',
      value: String(bucket),
      options: [
        { value: '1', label: '1 min' },
        { value: '5', label: '5 min' },
        { value: '10', label: '10 min' },
        { value: '15', label: '15 min' },
      ],
      onChange: (v) => {
        bucket = Number(v);
        stripView.reload();
      },
    });
    const listView = withLoading(
      listHost,
      () => api.get('/v1/b8/desk/connections', { signal: ctx.signal, quiet: true }),
      (d) =>
        h(
          'div',
          { class: 'stack stack-3' },
          h(
            'div',
            { class: 'cluster' },
            chip('ok', `${d.summary.good} good`),
            chip('warn', `${d.summary.fair} fair`),
            chip('bad', `${d.summary.poor} poor`),
            chip('neutral', `${d.summary.unknown} not known`),
          ),
          table({
            caption: 'Connection health by candidate',
            initialSort: { key: 'grade', dir: 'asc' },
            columns: [
              { key: 'studentRef', label: 'Candidate', sort: true },
              {
                key: 'grade',
                label: 'Connection',
                render: (r) =>
                  chip(
                    { good: 'ok', fair: 'warn', poor: 'bad' }[r.grade] || 'neutral',
                    fmt.words(r.grade),
                  ),
              },
              { key: 'rttMs', label: 'Delay (ms)', num: true, sort: true },
              { key: 'lossPct', label: 'Loss (%)', num: true, sort: true },
              {
                key: 'lostStreams',
                label: 'Feeds lost',
                render: (r) =>
                  r.lostStreams?.length ? r.lostStreams.map(fmt.words).join(', ') : '—',
              },
              {
                key: 'open',
                label: '',
                render: (r) =>
                  button({ label: 'Open', size: 'sm', href: sessionHref(r.sessionId) }),
              },
            ],
            rows: d.items,
          }),
        ),
      { signal: ctx.signal },
    );
    poll(() => listView.reload(), 10000, { signal: ctx.signal, immediate: false });
    poll(() => stripView.reload(), 30000, { signal: ctx.signal, immediate: false });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Connections',
        lede: 'See whether a problem belongs to one candidate or to everyone.',
        actions: picker.el,
      }),
      card({ title: 'When did connections drop?', actions: [size], body: stripHost }),
      card({ title: 'Candidate by candidate', body: listHost }),
    );
  },
});

/* ───────── FE-DSK-238 candidate questions with answer templates ───────── */
async function answerDrawer(thread, onSent) {
  let lang = 'en';
  let chosen = null;
  const area = h('textarea', {
    class: 'textarea',
    rows: 5,
    maxlength: 1500,
    'aria-label': 'Your answer',
  });
  const hint = h(
    'p',
    { class: 'small muted', role: 'status' },
    'Pick a ready-made answer, or write your own.',
  );
  const listHost = h('div', {});
  const suggestHost = h('div', {});
  const dlg = modal({
    title: `Answer ${thread.studentRef || 'the candidate'}`,
    side: true,
    size: 'lg',
    body: h(
      'div',
      { class: 'stack stack-4' },
      h('p', {}, h('strong', {}, thread.subject || 'A question')),
      suggestHost,
      listHost,
      area,
      hint,
    ),
    actions: [
      button({
        label: 'Send and close the question',
        variant: 'primary',
        icon: 'send',
        onClick: () => send(true),
      }),
      button({ label: 'Send and keep it open', onClick: () => send(false) }),
    ],
  });

  async function send(close) {
    const text = area.value.trim();
    if (text.length < 3) {
      toast('Write or choose an answer first.', { kind: 'warn' });
      return;
    }
    try {
      if (chosen)
        await api.post(`${D}/threads/${thread.id}/answer-template`, {
          templateKey: chosen.key,
          lang,
          body: text === chosen.text ? null : text,
          close,
        });
      else await api.post(`/v1/g2/desk/threads/${thread.id}/answer`, { body: text, close });
      toast('Answer sent.');
      dlg.close();
      onSent?.();
    } catch (e) {
      toastError(e);
    }
  }
  function pick(t) {
    chosen = t;
    area.value = t.text;
    hint.textContent =
      lang === 'sw'
        ? 'This Kiswahili wording has not been checked by a translator. Read it before you send.'
        : 'You can change the words before you send.';
    area.focus();
  }
  async function paintList() {
    try {
      const all = await api.get(`${D}/answer-templates`, { query: { lang } });
      const topics = {};
      for (const i of all.items) (topics[i.topic] ||= []).push(i);
      mount(
        listHost,
        h(
          'div',
          { class: 'cluster between' },
          h('h4', {}, 'Ready-made answers'),
          segmented({
            label: 'Language',
            value: lang,
            options: [
              { value: 'en', label: 'English' },
              { value: 'sw', label: 'Kiswahili' },
            ],
            onChange: (v) => {
              lang = v;
              chosen = null;
              paintList();
            },
          }),
        ),
        h(
          'div',
          { class: 'stack stack-3' },
          Object.entries(topics).map(([topic, list]) =>
            h(
              'details',
              {},
              h('summary', {}, topic),
              h(
                'ul',
                { class: 'g3-template-list' },
                list.map((t) =>
                  h('li', {}, button({ label: t.question, size: 'sm', onClick: () => pick(t) })),
                ),
              ),
            ),
          ),
        ),
      );
    } catch (e) {
      mount(
        listHost,
        banner({ kind: 'bad', title: 'The ready-made answers did not load', body: e.message }),
      );
    }
  }
  paintList();
  try {
    const s = await api.get(`${D}/threads/${thread.id}/answer-suggestions`);
    lang = s.lang;
    if (s.items.length)
      mount(
        suggestHost,
        banner({
          kind: 'info',
          title: 'These may fit',
          body: h(
            'div',
            { class: 'cluster' },
            s.items.map((t) => button({ label: t.question, size: 'sm', onClick: () => pick(t) })),
          ),
        }),
      );
    paintList();
  } catch {
    /* suggestions are optional */
  }
}

route('/desk/help-requests', {
  title: 'Candidate questions',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-238',
  replaces: true,
  nav: {
    group: 'Live desk',
    label: 'Candidate questions',
    icon: 'message',
    order: 11,
    badge: () =>
      api.get('/v1/g2/desk/threads', { quiet: true }).then((d) => (d.items || []).length),
  },
  render(ctx) {
    const host = h('div', {});
    const view = withLoading(
      host,
      () => api.get('/v1/g2/desk/threads', { signal: ctx.signal, quiet: true }),
      (d) =>
        d.items.length
          ? h(
              'div',
              { class: 'stack stack-3' },
              d.items.map((t) =>
                card({
                  title: t.subject || 'A question',
                  subtitle: `${t.studentRef || ''} · waiting ${minutesWords(Math.round((t.waitingMs || 0) / 60000))}`,
                  actions: [
                    chip(t.kind === 'emergency' ? 'bad' : 'info', fmt.words(t.kind || 'question')),
                  ],
                  body: h(
                    'div',
                    { class: 'stack stack-3' },
                    ...(t.messages || [])
                      .slice(-3)
                      .map((m) =>
                        h(
                          'p',
                          { class: 'small' },
                          h(
                            'strong',
                            {},
                            `${m.authorRole === 'candidate' ? 'Candidate' : 'Staff'}: `,
                          ),
                          m.body,
                        ),
                      ),
                    h(
                      'div',
                      { class: 'cluster' },
                      button({
                        label: 'Answer…',
                        variant: 'primary',
                        onClick: () => answerDrawer(t, () => view.reload()),
                      }),
                      t.sessionId
                        ? button({ label: 'Open the session', href: sessionHref(t.sessionId) })
                        : null,
                    ),
                  ),
                }),
              ),
            )
          : empty({
              icon: 'message',
              title: 'No questions waiting',
              message: 'When a candidate asks something, it appears here.',
            }),
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 6000, { signal: ctx.signal, immediate: false });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Candidate questions',
        lede: 'Answer in your own words or start from a ready-made answer. You can change it before you send. Do not explain or interpret exam questions.',
      }),
      host,
    );
  },
});

/* ───────── FE-DSK-242 handover read-and-accept ───────── */
route('/desk/handover', {
  title: 'Handover',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-242',
  replaces: true,
  nav: {
    group: 'Live desk',
    label: 'Handover',
    icon: 'users',
    order: 12,
    badge: () => api.get(`${D}/handovers`, { quiet: true }).then((d) => d.toAccept),
  },
  render(ctx) {
    const inbox = h('div', {});
    const view = withLoading(
      inbox,
      () => api.get(`${D}/handovers`, { signal: ctx.signal, quiet: true }),
      (d) => {
        const stateChip = (r) =>
          chip(
            { waiting: 'warn', read: 'info', accepted: 'ok' }[r.state],
            { waiting: 'Not opened yet', read: 'Read, not accepted', accepted: 'Accepted' }[
              r.state
            ],
          );
        return h(
          'div',
          { class: 'stack stack-5' },
          card({
            title: 'Handed to you',
            subtitle: d.toAccept
              ? `${plural(d.toAccept, 'handover')} waiting for you to read and accept.`
              : 'Nothing is waiting for you.',
            body: d.incoming.length
              ? table({
                  caption: 'Handovers to you',
                  columns: [
                    { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) },
                    { key: 'from', label: 'From' },
                    { key: 'sessions', label: 'Sessions', num: true },
                    { key: 'openAlerts', label: 'Open alerts', num: true },
                    { key: 'state', label: 'State', render: stateChip },
                    {
                      key: 'act',
                      label: '',
                      render: (r) =>
                        button({
                          label: r.state === 'accepted' ? 'View' : 'Read and accept',
                          size: 'sm',
                          variant: r.state === 'accepted' ? 'secondary' : 'primary',
                          onClick: () => open(r),
                        }),
                    },
                  ],
                  rows: d.incoming,
                })
              : muted('No handovers yet.'),
          }),
          card({
            title: 'Handed by you',
            subtitle: 'You can see whether the other person has read and accepted it.',
            body: d.outgoing.length
              ? table({
                  caption: 'Handovers from you',
                  dense: true,
                  columns: [
                    { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) },
                    { key: 'to', label: 'To' },
                    { key: 'sessions', label: 'Sessions', num: true },
                    { key: 'state', label: 'State', render: stateChip },
                    {
                      key: 'waitingMinutes',
                      label: 'Waiting',
                      render: (r) =>
                        r.waitingMinutes === null ? '—' : minutesWords(r.waitingMinutes),
                    },
                  ],
                  rows: d.outgoing,
                })
              : muted('You have not handed anything over.'),
          }),
        );
      },
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 10000, { signal: ctx.signal, immediate: false });

    async function open(r) {
      let d;
      try {
        d = await api.get(`${D}/handovers/${r.id}`);
      } catch (e) {
        toastError(e);
        return;
      }
      const dlg = modal({
        title: `Handover from ${d.from}`,
        side: true,
        size: 'lg',
        body: h(
          'div',
          { class: 'stack stack-4' },
          h('blockquote', { class: 'g3-preview' }, d.note),
          facts([
            ['Open alerts', String(d.openAlerts)],
            ['Pause requests waiting', String(d.pendingPause)],
            ['Sessions', String(d.sessions.length)],
          ]),
          h(
            'ul',
            { class: 'g3-name-list' },
            d.sessions.map((s) =>
              h(
                'li',
                {},
                h(
                  'a',
                  { href: sessionHref(s.sessionId), onClick: () => dlg.close() },
                  s.studentRef,
                ),
                ` ${stateWord(s.state)}`,
              ),
            ),
          ),
          d.accepted
            ? banner({ kind: 'ok', title: 'You accepted this', body: fmt.dateTime(d.acceptedAt) })
            : null,
        ),
        actions: d.accepted
          ? [button({ label: 'Close', onClick: () => dlg.close() })]
          : [
              button({ label: 'Not yet', onClick: () => dlg.close() }),
              button({
                label: 'I have read this and accept',
                variant: 'primary',
                onClick: async () => {
                  const note = await promptDialog({
                    title: 'Anything to say back?',
                    label: 'A short note (optional)',
                    required: false,
                    confirmLabel: 'Accept',
                  });
                  if (note === null || note === undefined) return;
                  try {
                    await api.post(`${D}/handovers/${r.id}/accept`, { note: note || undefined });
                    toast('Accepted.');
                    dlg.close();
                    view.reload();
                  } catch (e) {
                    toastError(e);
                  }
                },
              }),
            ],
      });
      view.reload();
    }

    const to = h('input', {
      class: 'input',
      type: 'text',
      maxlength: 60,
      'aria-label': 'Who is taking over',
      placeholder: 'Their user name',
    });
    const note = h('textarea', {
      class: 'textarea',
      rows: 5,
      maxlength: 1500,
      'aria-label': 'Handover note',
      placeholder: 'What is open, what to watch, and anything the next person must know.',
    });
    // The handover rules need the note to say what is open, so start it with the real counts.
    api
      .get('/v1/b8/desk/dashboard', { signal: ctx.signal, quiet: true })
      .then((d) => {
        if (!note.value)
          note.value = `Open alerts: ${d.openAlerts ?? 0}. Pause requests waiting: ${d.pendingPauseRequests ?? 0}.\nWatch: `;
      })
      .catch(() => {});
    const picker = examPicker({
      signal: ctx.signal,
      allowAny: true,
      label: 'Only this exam (optional)',
    });
    const compose = card({
      title: 'Hand over my sessions',
      subtitle:
        'Your live sessions move to the other person now. They then read and accept the note.',
      body: h(
        'div',
        { class: 'stack stack-3' },
        h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'To'), to),
        h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'Exam'), picker.el),
        h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'Note'), note),
        button({
          label: 'Hand over',
          variant: 'primary',
          icon: 'arrow-right',
          onClick: async () => {
            const ok = await confirmDialog({
              title: `Hand your sessions to ${to.value || 'them'}?`,
              consequence: 'Your sessions move to them immediately. Tell them in person as well.',
              confirmLabel: 'Hand over',
            });
            if (!ok) return;
            try {
              const r = await api.post(`${D}/handovers`, {
                to: to.value.trim(),
                examId: picker.value() || null,
                note: note.value,
              });
              toast(`${plural(r.transferred?.length || 0, 'session')} handed over.`);
              note.value = '';
              view.reload();
            } catch (e) {
              toastError(e);
            }
          },
        }),
      ),
    });
    const canHandOver = auth.hasRole('supervisor');
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Handover',
        lede: 'A handover is not finished until the next person has read it and accepted it.',
      }),
      inbox,
      canHandOver
        ? compose
        : banner({
            kind: 'info',
            title: 'Handing your sessions over',
            body: 'A supervisor hands sessions over. If you need to leave your desk, ask your supervisor or use the break plan.',
          }),
    );
  },
});

/* ───────── FE-DSK-249 camera wall with a bandwidth guard ───────── */
route('/desk/wall', {
  title: 'Camera wall',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-249',
  replaces: true,
  nav: { group: 'Live desk', label: 'Camera wall', icon: 'video', order: 7 },
  render(ctx) {
    const measured =
      typeof navigator !== 'undefined' && navigator.connection?.downlink
        ? Math.round(navigator.connection.downlink * 1000 * 0.7)
        : null;
    let budget = local.get('g3.wallBudget', measured || 4000);
    let tiers = [];
    const host = h('div', {});
    const view = withLoading(
      host,
      async () => {
        if (!tiers.length)
          tiers = (await api.get(`${D}/wall-tiers`, { signal: ctx.signal, quiet: true })).items;
        return api.get(`${D}/wall-plan`, {
          query: { downlinkKbps: budget, maxTiles: 16 },
          signal: ctx.signal,
          quiet: true,
        });
      },
      (p) =>
        h(
          'div',
          { class: 'stack stack-4' },
          p.guard === 'tight'
            ? banner({ kind: 'warn', title: 'Your connection is nearly full', body: p.suggestion })
            : null,
          p.overBudget
            ? banner({
                kind: 'bad',
                title: 'The wall is asking for more than your connection can carry',
                body: 'Lower some tiles or raise the connection setting.',
              })
            : null,
          progress({
            value: p.usedKbps,
            max: Math.max(1, p.downlinkKbps),
            label: `Using ${p.usedKbps} of ${p.downlinkKbps} kbps. ${p.headroomKbps} left.`,
            tone: p.guard === 'tight' ? 'warn' : undefined,
          }),
          p.tiles.length
            ? h(
                'div',
                { class: 'grid g3-wall-grid' },
                p.tiles.map((t) =>
                  h(
                    'figure',
                    { class: ['g3-wall-tile', `tile-${t.band}`] },
                    h('video', {
                      class: 'g3-wall-video',
                      dataset: { liveFeed: 'webcam', sessionId: t.sessionId, quality: t.quality },
                      autoplay: true,
                      muted: true,
                      playsinline: true,
                    }),
                    h(
                      'figcaption',
                      { class: 'stack stack-2' },
                      h(
                        'div',
                        { class: 'cluster between' },
                        h('a', { href: sessionHref(t.sessionId) }, h('strong', {}, t.studentRef)),
                        chip(
                          { critical: 'bad', attention: 'warn', normal: 'ok' }[t.band],
                          fmt.words(t.band),
                        ),
                      ),
                      h(
                        'label',
                        { class: 'cluster cluster-2 small' },
                        'Quality',
                        h(
                          'select',
                          {
                            class: 'select',
                            'aria-label': `Quality for ${t.studentRef}`,
                            onChange: async (e) => {
                              try {
                                await api.put(`${D}/wall-tiles/${t.sessionId}`, {
                                  quality: e.target.value,
                                });
                                view.reload();
                              } catch (err) {
                                toastError(err);
                              }
                            },
                          },
                          tiers.map((x) =>
                            h(
                              'option',
                              { value: x.tier, selected: x.tier === t.quality },
                              `${fmt.words(x.tier)} (${x.kbps} kbps)`,
                            ),
                          ),
                        ),
                      ),
                      t.refused ? h('p', { class: 'small muted' }, t.refused) : null,
                      t.overridden ? tag('Changed by you') : null,
                    ),
                  ),
                ),
              )
            : empty({
                icon: 'video',
                title: 'No camera tiles to show',
                message: 'Only candidates whose exam allows live viewing can be shown.',
              }),
          p.notShown.length
            ? h(
                'p',
                { class: 'small muted' },
                `${plural(p.notShown.length, 'candidate')} not shown: ${[...new Set(p.notShown.map((n) => (n.reason === 'live_view_not_enabled_by_policy' ? 'their exam does not allow live viewing' : 'no room in your connection')))].join(' and ')}.`,
              )
            : null,
          h(
            'div',
            { class: 'cluster' },
            button({
              label: 'Reset my tile choices',
              onClick: async () => {
                await api.del(`${D}/wall-tiles`);
                view.reload();
              },
            }),
          ),
        ),
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 12000, { signal: ctx.signal, immediate: false });
    const budgetSelect = h(
      'select',
      {
        class: 'select',
        'aria-label': 'Your connection speed',
        onChange: (e) => {
          budget = Number(e.target.value);
          local.set('g3.wallBudget', budget);
          view.reload();
        },
      },
      [1000, 2000, 4000, 8000, 16000, 32000]
        .concat(
          measured && ![1000, 2000, 4000, 8000, 16000, 32000].includes(measured) ? [measured] : [],
        )
        .sort((a, b) => a - b)
        .map((k) =>
          h(
            'option',
            { value: k, selected: k === budget },
            `${k >= 1000 ? `${k / 1000} Mbps` : `${k} kbps`}${k === measured ? ' (measured)' : ''}`,
          ),
        ),
    );
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Camera wall',
        lede: 'Candidates most in need of you are shown first, at a quality that fits your connection. Opening a tile records why you watched.',
        actions: h('label', { class: 'cluster cluster-2 small' }, 'My connection', budgetSelect),
      }),
      host,
    );
  },
});

/* ───────── FE-DSK-222 my bookmarks ───────── */
route('/desk/bookmarks', {
  title: 'Marked moments',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-222',
  nav: { group: 'Live desk', label: 'Marked moments', icon: 'bookmark', order: 13 },
  render(ctx) {
    const state = { tag: '', mine: false, search: '' };
    const host = h('div', {});
    const view = withLoading(
      host,
      () =>
        api.get(`${D}/bookmarks`, {
          query: {
            tag: state.tag || undefined,
            mine: state.mine ? '1' : undefined,
            search: state.search || undefined,
            limit: 100,
          },
          signal: ctx.signal,
          quiet: true,
        }),
      (d) => {
        const tagOptions = [
          { value: '', label: 'Any tag' },
          ...d.tags.map((t) => ({ value: t.code, label: `${t.label} (${d.counts[t.code] || 0})` })),
        ];
        return h(
          'div',
          { class: 'stack stack-4' },
          h(
            'div',
            { class: 'cluster' },
            h(
              'select',
              {
                class: 'select',
                'aria-label': 'Tag',
                onChange: (e) => {
                  state.tag = e.target.value;
                  view.reload();
                },
              },
              tagOptions.map((o) =>
                h('option', { value: o.value, selected: state.tag === o.value }, o.label),
              ),
            ),
            switchControl({
              label: 'Only mine',
              checked: state.mine,
              onChange: (on) => {
                state.mine = on;
                view.reload();
              },
            }),
            button({
              label: 'Download as a spreadsheet file',
              icon: 'download',
              onClick: () =>
                download(
                  'marked-moments.csv',
                  toCsv(d.items, [
                    { key: 'studentRef', label: 'Candidate' },
                    { key: 'examId', label: 'Exam' },
                    { key: 'label', label: 'Label' },
                    { key: 'note', label: 'Note' },
                    { key: 'tag', label: 'Tag' },
                    { key: 'author', label: 'Marked by' },
                    { key: 'at', label: 'When' },
                  ]),
                  'text/csv;charset=utf-8',
                ),
            }),
          ),
          table({
            caption: 'Marked moments across your sessions',
            columns: [
              {
                key: 'at',
                label: 'When',
                num: true,
                sort: true,
                render: (r) => fmt.dateTime(r.at),
              },
              { key: 'studentRef', label: 'Candidate', sort: true },
              { key: 'label', label: 'Label' },
              { key: 'note', label: 'Note' },
              {
                key: 'tag',
                label: 'Tag',
                render: (r) => (r.tag ? tag(fmt.words(r.tag)) : h('span', { class: 'faint' }, '—')),
              },
              { key: 'eventWords', label: 'Points at' },
              {
                key: 'open',
                label: '',
                render: (r) =>
                  button({ label: 'Open', size: 'sm', href: `${sessionHref(r.sessionId)}` }),
              },
            ],
            rows: d.items,
            empty: {
              icon: 'bookmark',
              title: 'Nothing marked',
              message: 'Mark a moment on a session and it is listed here.',
            },
          }),
        );
      },
      { signal: ctx.signal },
    );
    const search = searchBox({
      placeholder: 'Find in labels and notes',
      label: 'Find a marked moment',
      onInput: (v) => {
        state.search = v;
        view.reload();
      },
    });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Marked moments',
        lede: 'Everything marked on the sessions you can see, whoever marked it.',
        actions: search,
      }),
      host,
    );
  },
});

/* ───────── FE-DSK-223 my mentions ───────── */
route('/desk/mentions', {
  title: 'Mentions',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-223',
  nav: {
    group: 'Live desk',
    label: 'Mentions',
    icon: 'hash',
    order: 15,
    badge: () =>
      api.get(`${D}/mentions`, { query: { unread: '1' }, quiet: true }).then((d) => d.unread),
  },
  render(ctx) {
    const host = h('div', {});
    const view = withLoading(
      host,
      () => api.get(`${D}/mentions`, { signal: ctx.signal, quiet: true }),
      (d) =>
        d.items.length
          ? h(
              'div',
              { class: 'stack stack-3' },
              d.items.map((m) =>
                card({
                  title: `${m.from} mentioned you`,
                  subtitle: `${m.studentRef} · ${ago(m.at)}`,
                  actions: [m.readAt ? chip('neutral', 'Read') : chip('warn', 'New')],
                  body: h(
                    'div',
                    { class: 'stack stack-3' },
                    h('p', {}, m.text),
                    h(
                      'div',
                      { class: 'cluster' },
                      button({
                        label: 'Open the session',
                        href: sessionHref(m.sessionId),
                        onClick: () => api.post(`${D}/mentions/${m.id}/read`).catch(() => {}),
                      }),
                      m.readAt
                        ? null
                        : button({
                            label: 'Mark as read',
                            onClick: async () => {
                              await api.post(`${D}/mentions/${m.id}/read`);
                              view.reload();
                            },
                          }),
                    ),
                  ),
                }),
              ),
            )
          : empty({
              icon: 'hash',
              title: 'Nobody has mentioned you',
              message: 'When a colleague writes @yourname in a shared note, it appears here.',
            }),
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 15000, { signal: ctx.signal, immediate: false });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Mentions', lede: 'Notes where a colleague asked for you.' }),
      host,
    );
  },
});

/* ───────── FE-DSK-266 my breaks ───────── */
route('/desk/cover', {
  title: 'My breaks',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-266',
  nav: { group: 'Live desk', label: 'My breaks', icon: 'calendar', order: 16 },
  render(ctx) {
    const host = h('div', {});
    const view = withLoading(
      host,
      () => api.get(`${D}/cover/mine`, { signal: ctx.signal, quiet: true }),
      (d) =>
        d.items.length
          ? table({
              caption: 'Breaks you are on, or covering',
              columns: [
                { key: 'startsAt', label: 'Starts', render: (r) => fmt.dateTime(r.startsAt) },
                { key: 'minutes', label: 'Length', num: true, render: (r) => `${r.minutes} min` },
                {
                  key: 'role',
                  label: 'You',
                  render: (r) =>
                    r.role === 'covering'
                      ? chip('info', `Covering ${r.invigilator}`)
                      : chip(
                          'neutral',
                          r.coverBy
                            ? `On a break, ${r.coverBy} covers`
                            : 'On a break, nobody covers yet',
                        ),
                },
                { key: 'status', label: 'Status', render: (r) => tag(fmt.words(r.status)) },
                {
                  key: 'in',
                  label: 'Starts in',
                  render: (r) =>
                    r.startsInMinutes ? minutesWords(r.startsInMinutes) : 'Now or past',
                },
                {
                  key: 'act',
                  label: '',
                  render: (r) =>
                    r.role === 'on_break' && r.status === 'covered'
                      ? button({
                          label: 'I am going now',
                          size: 'sm',
                          variant: 'primary',
                          onClick: async () => {
                            try {
                              await api.post(`${D}/cover/${r.id}/status`, { status: 'taken' });
                              view.reload();
                            } catch (e) {
                              toastError(e);
                            }
                          },
                        })
                      : null,
                },
              ],
              rows: d.items,
            })
          : empty({
              icon: 'calendar',
              title: 'No breaks planned for you',
              message: 'Your supervisor plans breaks and who covers them.',
            }),
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 20000, { signal: ctx.signal, immediate: false });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'My breaks',
        lede: 'When you cover someone, you watch their sessions as well as yours until they are back.',
      }),
      host,
    );
  },
});

/* ───────── FE-DSK-201 desk preferences ───────── */
route('/desk/preferences', {
  title: 'Desk settings',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-201',
  nav: { group: 'Live desk', label: 'Desk settings', icon: 'sliders', order: 17 },
  render(ctx) {
    const host = h('div', {});
    const draw = async () => {
      const p = await loadDeskPrefs({ signal: ctx.signal, force: true });
      mount(
        host,
        card({
          title: 'How the board looks and sounds',
          subtitle: 'These follow you to any computer you sign in on.',
          body: h(
            'div',
            { class: 'stack stack-4' },
            h(
              'div',
              { class: 'field' },
              h('span', { class: 'field-label' }, 'Tile size'),
              segmented({
                label: 'Tile size',
                value: p.density,
                options: [
                  { value: 'compact', label: 'Compact' },
                  { value: 'comfortable', label: 'Comfortable' },
                  { value: 'large', label: 'Large' },
                ],
                onChange: (v) => saveDeskPrefs({ density: v }),
              }),
            ),
            switchControl({
              label: 'Play a sound when a tile turns red',
              checked: p.sound,
              hint: 'Browsers allow sound only after you have pressed a key or clicked on the page.',
              onChange: (on) => saveDeskPrefs({ sound: on }),
            }),
            switchControl({
              label: 'Flash the screen edge when a tile turns red',
              checked: p.flash,
              onChange: (on) => saveDeskPrefs({ flash: on }),
            }),
            h(
              'div',
              { class: 'cluster' },
              button({
                label: 'Try the sound',
                onClick: async () => {
                  const { playCue } = await import('./g3-kit.js');
                  if (!(await playCue()))
                    toast('The browser blocked the sound. Press a key on this page first.', {
                      kind: 'warn',
                    });
                },
              }),
              button({
                label: 'Announce every red tile again',
                onClick: async () => {
                  await api.post(`${D}/attention/reset`);
                  toast('The board will announce every red tile again.');
                },
              }),
              button({
                label: 'Put everything back to the usual',
                variant: 'tertiary',
                onClick: async () => {
                  await api.del(`${D}/prefs`);
                  draw();
                  toast('Back to the usual settings.');
                },
              }),
            ),
          ),
        }),
      );
    };
    draw();
    const views = h('div', {});
    const viewsView = withLoading(
      views,
      () => api.get(`${D}/views`, { signal: ctx.signal, quiet: true }),
      (d) =>
        d.items.length
          ? table({
              caption: 'Your saved board views',
              columns: [
                { key: 'name', label: 'Name' },
                {
                  key: 'config',
                  label: 'What it keeps',
                  render: (r) =>
                    Object.entries(r.config)
                      .map(([k, v]) => `${fmt.words(k)}: ${v}`)
                      .join(', '),
                },
                {
                  key: 'isDefault',
                  label: 'Opens first',
                  render: (r) => (r.isDefault ? chip('ok', 'Yes') : null),
                },
                {
                  key: 'act',
                  label: '',
                  render: (r) =>
                    h(
                      'div',
                      { class: 'cluster cluster-2' },
                      r.isDefault
                        ? button({
                            label: 'Stop opening first',
                            size: 'sm',
                            onClick: async () => {
                              await api.del(`${D}/views-default`);
                              viewsView.reload();
                            },
                          })
                        : button({
                            label: 'Open first',
                            size: 'sm',
                            onClick: async () => {
                              await api.post(`${D}/views/${r.id}/default`);
                              viewsView.reload();
                            },
                          }),
                      button({
                        label: 'Delete',
                        size: 'sm',
                        variant: 'tertiary',
                        onClick: async () => {
                          if (
                            await confirmDialog({
                              title: `Delete "${r.name}"?`,
                              consequence: 'Only the saved view is removed.',
                              confirmLabel: 'Delete',
                              danger: true,
                            })
                          ) {
                            await api.del(`${D}/views/${r.id}`);
                            viewsView.reload();
                          }
                        },
                      }),
                    ),
                },
              ],
              rows: d.items,
            })
          : muted(
              'You have no saved views. Set filters on the live board and choose "Save this view".',
            ),
      { signal: ctx.signal },
    );
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Desk settings',
        lede: 'Choices about your own desk. They never change what other people see.',
      }),
      host,
      card({ title: 'Saved board views', body: views }),
    );
  },
});
