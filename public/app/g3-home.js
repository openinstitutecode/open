// MEASUR Proctoring frontend, Batch G3: the invigilator's home page and the keyboard help.
// The home page gathers the small personal queues the other G3 pages add (handovers, mentions, snoozed alerts, my breaks, candidate
// questions) beside the G1 dashboard, so nothing waiting for a person is hidden behind a menu.
import { h, route, api, fmt, mount, poll, navigate } from './g1-core.js';
import { pageHead, card, stat, banner, button, modal, chip, tag } from './g1-ui.js';
import {
  announce,
  D,
  sessionHref,
  plural,
  ago,
  minutesWords,
  muted,
  loadDeskPrefs,
  bandChip,
  withLoading,
} from './g3-kit.js';

/** Runs a request and returns a fallback when it fails, so one broken list never blanks the page. */
const soft = (promise, fallback) => promise.catch(() => fallback);

route('/desk', {
  title: 'Desk',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-201',
  replaces: true,
  nav: { group: 'Live desk', label: 'Overview', icon: 'home', order: 1, groupOrder: 1 },
  render(ctx) {
    const body = h('div', { class: 'stack stack-5' });
    const waitingHost = h('div', {});

    const view = withLoading(
      body,
      async () => {
        await loadDeskPrefs({ signal: ctx.signal });
        const [dash, board, handovers, mentions, snoozed, cover, questions, pins] =
          await Promise.all([
            soft(api.get('/v1/b8/desk/dashboard', { signal: ctx.signal, quiet: true }), {}),
            soft(
              api.get(`${D}/board`, {
                query: { band: 'critical,attention', sort: 'priority', limit: 8 },
                signal: ctx.signal,
                quiet: true,
              }),
              { items: [] },
            ),
            soft(api.get(`${D}/handovers`, { signal: ctx.signal, quiet: true }), {
              toAccept: 0,
              incoming: [],
            }),
            soft(
              api.get(`${D}/mentions`, { query: { unread: '1' }, signal: ctx.signal, quiet: true }),
              { unread: 0, items: [] },
            ),
            soft(api.get(`${D}/snoozed`, { signal: ctx.signal, quiet: true }), { items: [] }),
            soft(api.get(`${D}/cover/mine`, { signal: ctx.signal, quiet: true }), { items: [] }),
            soft(api.get('/v1/g2/desk/threads', { signal: ctx.signal, quiet: true }), {
              items: [],
            }),
            soft(api.get(`${D}/pins`, { signal: ctx.signal, quiet: true }), { items: [] }),
          ]);
        return { dash, board, handovers, mentions, snoozed, cover, questions, pins };
      },
      (d) => {
        const waiting = [];
        if (d.handovers.toAccept)
          waiting.push({
            icon: 'users',
            text: `${plural(d.handovers.toAccept, 'handover')} to read and accept`,
            href: '#/desk/handover',
            kind: 'warn',
          });
        if (d.mentions.unread)
          waiting.push({
            icon: 'hash',
            text: `${plural(d.mentions.unread, 'note')} where a colleague mentioned you`,
            href: '#/desk/mentions',
            kind: 'info',
          });
        if (d.questions.items.length)
          waiting.push({
            icon: 'message',
            text: `${plural(d.questions.items.length, 'candidate question')} waiting`,
            href: '#/desk/help-requests',
            kind: 'warn',
          });
        const soon = d.snoozed.items.filter((s) => s.secondsLeft < 120);
        if (soon.length)
          waiting.push({
            icon: 'clock',
            text: `${plural(soon.length, 'snoozed alert')} coming back within two minutes`,
            href: '#/desk/snoozed',
            kind: 'info',
          });
        const nextBreak = d.cover.items.find((c) => c.startsInMinutes <= 15);
        if (nextBreak) {
          waiting.push({
            icon: 'calendar',
            text:
              nextBreak.role === 'covering'
                ? `You cover ${nextBreak.invigilator} in ${minutesWords(nextBreak.startsInMinutes) || 'a moment'}`
                : `Your break starts in ${minutesWords(nextBreak.startsInMinutes) || 'a moment'}${nextBreak.coverBy ? `, ${nextBreak.coverBy} covers` : ', nobody covers yet'}`,
            href: '#/desk/cover',
            kind: nextBreak.role === 'on_break' && !nextBreak.coverBy ? 'bad' : 'info',
          });
        }
        announce(
          waiting.length
            ? `${plural(waiting.length, 'thing')} waiting for you.`
            : 'Nothing is waiting for you.',
        );
        const dash = d.dash;
        return h(
          'div',
          { class: 'stack stack-5' },
          waiting.length
            ? h(
                'div',
                { class: 'stack stack-2' },
                waiting.map((w) =>
                  banner({
                    kind: w.kind,
                    title: w.text,
                    actions: [button({ label: 'Open', href: w.href })],
                  }),
                ),
              )
            : banner({
                kind: 'ok',
                title: 'Nothing is waiting on you',
                body: 'Handovers, mentions, questions and breaks all show here when they need you.',
              }),
          h(
            'div',
            { class: 'grid grid-4' },
            stat({ label: 'Sessions you watch', value: dash.sessions ?? '—' }),
            stat({
              label: 'Open alerts',
              value: dash.openAlerts ?? '—',
              tone: dash.openAlerts ? 'warn' : undefined,
              onClick: () => navigate('/desk/alerts'),
            }),
            stat({
              label: 'Pause requests waiting',
              value: dash.pendingPauseRequests ?? '—',
              tone: dash.pendingPauseRequests ? 'warn' : undefined,
            }),
            stat({
              label: 'Lost connection',
              value: dash.heartbeatLost ?? '—',
              tone: dash.heartbeatLost ? 'bad' : undefined,
            }),
          ),
          d.board.items.length
            ? card({
                title: 'Look at these first',
                subtitle: 'Ordered by how much each one needs a person',
                actions: [
                  button({ label: 'Open the live board', size: 'sm', href: '#/desk/board' }),
                ],
                body: h(
                  'ul',
                  { class: 'g3-alert-list' },
                  d.board.items.map((t) =>
                    h(
                      'li',
                      { class: 'g3-alert-row' },
                      h(
                        'div',
                        { class: 'g3-alert-main' },
                        h('strong', {}, t.studentRef),
                        h(
                          'span',
                          { class: 'small muted' },
                          ` ${t.why.join(', ') || 'worth a look'}`,
                        ),
                      ),
                      h(
                        'div',
                        { class: 'cluster cluster-2' },
                        bandChip(t.band),
                        button({
                          label: 'Open',
                          size: 'sm',
                          variant: 'primary',
                          href: sessionHref(t.sessionId),
                        }),
                      ),
                    ),
                  ),
                ),
              })
            : banner({
                kind: 'ok',
                title: 'Nothing needs you right now',
                body: 'We will show anything that does, here and on the board.',
              }),
          d.pins.items.length
            ? card({
                title: 'Sessions you are watching',
                subtitle: 'You chose to keep an eye on these. Only you see this list.',
                body: h(
                  'ul',
                  { class: 'g3-alert-list' },
                  d.pins.items.map((x) =>
                    h(
                      'li',
                      { class: 'g3-alert-row' },
                      h(
                        'div',
                        { class: 'g3-alert-main' },
                        h('strong', {}, x.studentRef),
                        x.note ? h('span', { class: 'small muted' }, ` ${x.note}`) : null,
                      ),
                      button({ label: 'Open', size: 'sm', href: sessionHref(x.sessionId) }),
                    ),
                  ),
                ),
              })
            : null,
          card({
            title: 'Quick links',
            body: h(
              'div',
              { class: 'cluster' },
              button({ label: 'Live board', icon: 'grid', href: '#/desk/board' }),
              button({ label: 'Waiting room', icon: 'clock', href: '#/desk/waiting' }),
              button({ label: 'Alerts', icon: 'bell', href: '#/desk/alerts' }),
              button({ label: 'What each alert means', icon: 'book', href: '#/desk/alert-guide' }),
              button({ label: 'Keyboard help', icon: 'keyboard', onClick: () => showShortcuts() }),
            ),
          }),
        );
      },
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 15000, { signal: ctx.signal, immediate: false });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Your desk',
        lede: 'Sessions you are watching, and the few things that need a person.',
        actions: [
          button({
            label: 'Open live board',
            variant: 'primary',
            icon: 'grid',
            href: '#/desk/board',
          }),
        ],
      }),
      waitingHost,
      body,
    );
  },
});

/* ───────── keyboard help ───────── */
const SHORTCUTS = [
  [
    'Live board',
    [
      ['Arrow keys, or j and k', 'Move between tiles'],
      ['Home and End', 'Go to the first and last tile'],
      ['Enter', 'Open the tile you are on'],
      ['/', 'Find a candidate'],
      ['v', 'Open your saved views'],
      ['f', 'Full screen on or off'],
    ],
  ],
  [
    'Anywhere on the desk',
    [
      ['?', 'Show this help'],
      ['Esc', 'Close a panel or dialog'],
      ['Tab and Shift+Tab', 'Move between controls'],
    ],
  ],
];

export function showShortcuts() {
  const dlg = modal({
    title: 'Keyboard help',
    size: 'sm',
    body: h(
      'div',
      { class: 'stack stack-4' },
      SHORTCUTS.map(([group, rows]) =>
        h(
          'section',
          { class: 'stack stack-2' },
          h('h3', {}, group),
          h(
            'dl',
            { class: 'g3-facts' },
            rows.flatMap(([keys, what]) => [h('dt', {}, h('kbd', {}, keys)), h('dd', {}, what)]),
          ),
        ),
      ),
    ),
    actions: [button({ label: 'Close', variant: 'primary', onClick: () => dlg.close() })],
  });
}

if (typeof document !== 'undefined' && !window.__g3ShortcutsBound) {
  window.__g3ShortcutsBound = true;
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== '?' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.target.closest?.('input, textarea, select, [contenteditable]')) return;
    if (!location.hash.startsWith('#/desk')) return;
    if (document.body.classList.contains('has-overlay')) return;
    ev.preventDefault();
    showShortcuts();
  });
}
