// Batch G2: the candidate's home and account pages. FE-CAN-161 to 166, plus the session hub, the help page and the feedback entry.
import {
  h,
  route,
  api,
  navigate,
  fmt,
  mount,
  poll,
  auth,
  bus,
  explainError,
  svg,
} from './g1-core.js';
import { icon } from './g1-icons.js';
import {
  button,
  banner,
  card,
  chip,
  toast,
  toastError,
  confirmDialog,
  announce,
  statusChip,
} from './g1-ui.js';
import {
  G2,
  sessionApi,
  pathTo,
  withLoading,
  candidatePrefs,
  loadCandidatePrefs,
  saveCandidatePrefs,
  sectionCard,
  minutesWords,
  clockText,
  threadView,
} from './g2-kit.js';

const B8 = '/v1/b8/me';
const heading = (eyebrow, title, lede) =>
  h(
    'header',
    { class: 'page-head' },
    h(
      'div',
      {},
      h('p', { class: 'eyebrow' }, eyebrow),
      h('h1', { id: 'g1-page-title', class: 'display focus-target', tabindex: '-1' }, title),
      lede ? h('p', { class: 'lede' }, lede) : null,
    ),
  );
const wrap = (...kids) => h('div', { class: 'stack stack-5' }, ...kids);

/* ───────────── FE-CAN-163: the progress ring ───────────── */
export function ring(percent, { size = 64, label } = {}) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const done = Math.max(0, Math.min(100, percent));
  const el = svg(
    'svg',
    {
      class: 'ring',
      width: size,
      height: size,
      viewBox: `0 0 ${size} ${size}`,
      role: 'img',
      'aria-label': label || `${done} percent ready`,
    },
    svg('circle', {
      class: 'ring-track',
      cx: size / 2,
      cy: size / 2,
      r,
      fill: 'none',
      'stroke-width': 6,
    }),
    svg('circle', {
      class: 'ring-fill',
      cx: size / 2,
      cy: size / 2,
      r,
      fill: 'none',
      'stroke-width': 6,
      'stroke-linecap': 'round',
      'stroke-dasharray': `${(c * done) / 100} ${c}`,
      transform: `rotate(-90 ${size / 2} ${size / 2})`,
    }),
    svg(
      'text',
      {
        class: 'ring-text',
        x: '50%',
        y: '50%',
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
      },
      `${done}%`,
    ),
  );
  return el;
}

/* ───────────── FE-CAN-162: multi-exam home ───────────── */
const GROUPS = [
  ['now', 'Happening now'],
  ['ready', 'Ready to start'],
  ['upcoming', 'Coming up'],
  ['past', 'Finished'],
];

function examTile(item) {
  const open =
    item.group === 'now'
      ? pathTo(item.sessionId, 'exam')
      : item.group === 'past'
        ? pathTo(item.sessionId, 'done')
        : `/candidate/session/${item.sessionId}`;
  const ready = item.percent === 100 && item.group !== 'past';
  return h(
    'article',
    { class: `exam-tile exam-${item.group}` },
    h(
      'div',
      { class: 'exam-tile-ring' },
      item.group === 'past' ? icon('check-circle', { size: 40 }) : ring(item.percent ?? 0),
    ),
    h(
      'div',
      { class: 'exam-tile-body stack stack-2' },
      h('h3', { class: 'h3' }, item.exam),
      h(
        'p',
        { class: 'small muted' },
        `${fmt.dateTime(item.opensAt)} · ${minutesWords(item.durationMinutes)}${item.attempt > 1 ? ` · attempt ${item.attempt}` : ''}`,
      ),
      h(
        'div',
        { class: 'cluster' },
        h('span', { class: 'chip chip-neutral' }, fmt.words(item.state)),
        item.group === 'upcoming' && item.opensInMs
          ? h('span', { class: 'small muted' }, `opens in ${fmt.duration(item.opensInMs)}`)
          : null,
      ),
      item.next
        ? h('p', { class: 'strong' }, `Next: ${item.next.label}`)
        : ready
          ? h('p', { class: 'ok-text' }, 'Everything is ready')
          : null,
    ),
    h(
      'div',
      { class: 'exam-tile-go' },
      h(
        'a',
        {
          class: `btn ${item.group === 'now' || item.next ? 'btn-primary' : 'btn-secondary'}`,
          href: `#${item.next?.path || open}`,
        },
        item.group === 'now'
          ? 'Return to your exam'
          : item.group === 'past'
            ? 'See your receipt'
            : item.next
              ? 'Continue'
              : 'Open',
      ),
      item.group === 'past'
        ? h('a', { class: 'small', href: `#/candidate/attempt/${item.sessionId}` }, 'What happened')
        : null,
    ),
  );
}

route('/candidate', {
  title: 'Home',
  roles: ['candidate'],
  code: 'FE-CAN-162',
  replaces: true,
  nav: { group: 'My exams', label: 'Home', icon: 'home', order: 1, groupOrder: 1 },
  render(ctx) {
    const host = h('div', { class: 'stack stack-5' });
    const unstarted = h('div', {});
    loadCandidatePrefs({ signal: ctx.signal })
      .then(() => {
        if (!candidatePrefs.get('tourDone') && !sessionStorage.getItem('g2.tour.offered')) {
          sessionStorage.setItem('g2.tour.offered', '1');
          mount(
            tour,
            banner({
              kind: 'info',
              title: 'New here?',
              body: 'Take a two-minute tour of what is on this site.',
              actions: [
                h(
                  'a',
                  { class: 'btn btn-primary btn-sm', href: '#/candidate/tour' },
                  'Start the tour',
                ),
                button({
                  label: 'Not now',
                  size: 'sm',
                  onClick: () =>
                    api
                      .post(`${G2}/tour`, { step: 0, done: true })
                      .then(() => mount(tour, h('span', {}))),
                }),
              ],
            }),
          );
        }
      })
      .catch(() => {});
    const tour = h('div', {});
    const draw = (d) => {
      if (!d.items.length) return null;
      return h(
        'div',
        { class: 'stack stack-5' },
        GROUPS.map(([key, label]) => {
          const list = d.items.filter((i) => i.group === key);
          return list.length
            ? h(
                'section',
                { class: 'stack stack-3', 'aria-labelledby': `grp-${key}` },
                h(
                  'h2',
                  { class: 'h3', id: `grp-${key}` },
                  `${label} `,
                  h('span', { class: 'muted' }, `(${list.length})`),
                ),
                h('div', { class: 'tile-col' }, list.map(examTile)),
              )
            : null;
        }),
      );
    };
    const load = withLoading(
      host,
      () => api.get(`${G2}/home`, { signal: ctx.signal }),
      (d) => draw(d) || h('span', {}),
      { signal: ctx.signal },
    );
    withLoading(
      unstarted,
      async () => {
        const dash = await api.get(`${B8}/dashboard`, { signal: ctx.signal, quiet: true });
        return (dash.items || []).filter((i) => !i.sessionId);
      },
      (items) =>
        items.length
          ? sectionCard(
              'Exams waiting for you to start',
              h(
                'div',
                { class: 'stack stack-3' },
                items.map((i) =>
                  h(
                    'div',
                    { class: 'cluster between' },
                    h(
                      'div',
                      {},
                      h('strong', {}, i.title),
                      h(
                        'p',
                        { class: 'small muted' },
                        `${fmt.dateTime(i.opensAt)} · ${minutesWords(i.durationMinutes)}`,
                      ),
                    ),
                    button({
                      label: 'Get ready',
                      variant: 'primary',
                      onClick: async () => {
                        try {
                          const r = await api.post(
                            `/v1/exams/${encodeURIComponent(i.examId)}/enter`,
                          );
                          navigate(`/candidate/session/${r.sessionId}`);
                        } catch (e) {
                          toastError(e);
                        }
                      },
                    }),
                  ),
                ),
              ),
            )
          : h('span', {}),
      { signal: ctx.signal },
    );
    poll(() => load(), 45000, { signal: ctx.signal, immediate: false });
    return wrap(
      heading(
        'Your exams',
        `Hello, ${auth.studentRef?.() || 'there'}`,
        'Each exam shows how ready you are and the one thing to do next.',
      ),
      tour,
      host,
      unstarted,
    );
  },
});

/* ───────────── the exam hub: where the preparation steps are gathered ───────────── */
route('/candidate/session/:sid', {
  title: 'Get ready',
  roles: ['candidate'],
  code: 'FE-CAN-163',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    withLoading(
      host,
      async () => {
        const [prep, status] = await Promise.all([
          api.get(`${sessionApi(sid)}/prep`, { signal: ctx.signal }),
          api
            .get(`${B8}/sessions/${sid}/status`, { signal: ctx.signal, quiet: true })
            .catch(() => null),
        ]);
        return { prep, status };
      },
      ({ prep, status }) => {
        if (status && ['active', 'paused', 'disconnected'].includes(status.state))
          return banner({
            kind: 'info',
            title: 'Your exam is running',
            body: 'Go back to it now.',
            actions: [
              h(
                'a',
                { class: 'btn btn-primary btn-sm', href: `#${pathTo(sid, 'exam')}` },
                'Return to your exam',
              ),
            ],
          });
        if (status && ['submitted', 'closed', 'terminated'].includes(status.state))
          return banner({
            kind: 'ok',
            title: 'This exam is finished',
            actions: [
              h(
                'a',
                { class: 'btn btn-primary btn-sm', href: `#${pathTo(sid, 'done')}` },
                'See your receipt',
              ),
            ],
          });
        return h(
          'div',
          { class: 'stack stack-5' },
          h(
            'div',
            { class: 'hub-top card card-pad' },
            ring(prep.percent, { size: 96 }),
            h(
              'div',
              { class: 'stack stack-2' },
              h('h2', { class: 'h2' }, prep.next ? 'Here is what is left' : 'You are ready'),
              prep.next
                ? h(
                    'a',
                    { class: 'btn btn-primary btn-lg', href: `#${prep.next.path}` },
                    `Next: ${prep.next.label}`,
                  )
                : h(
                    'a',
                    { class: 'btn btn-primary btn-lg', href: `#${pathTo(sid, 'waiting')}` },
                    'Go to the waiting room',
                  ),
            ),
          ),
          h(
            'ol',
            { class: 'hub-steps' },
            prep.steps
              .filter((s) => s.applies !== false)
              .map((s) =>
                h(
                  'li',
                  { class: `hub-step ${s.done ? 'is-done' : ''}` },
                  icon(s.done ? 'check-circle' : 'clock', { size: 20 }),
                  h('a', { href: `#${s.path}` }, s.label),
                  s.done ? chip('covered', 'Done') : chip('waiting', 'To do'),
                ),
              ),
          ),
        );
      },
      { signal: ctx.signal },
    );
    return wrap(heading('Getting ready', 'Get ready for your exam'), host);
  },
});

/* ───────────── FE-CAN-161: an attempt in plain words ───────────── */
route('/candidate/attempt/:sid', {
  title: 'My attempt',
  roles: ['candidate'],
  code: 'FE-CAN-161',
  sample: { path: '/candidate/attempt/$SESSION_ID' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    withLoading(
      host,
      async () => {
        const [tl, receipt] = await Promise.all([
          api.get(`${sessionApi(sid)}/timeline`, { signal: ctx.signal }),
          api
            .get(`${B8}/sessions/${sid}/receipt`, { signal: ctx.signal, quiet: true })
            .catch(() => null),
        ]);
        return { tl, receipt };
      },
      ({ tl, receipt }) =>
        wrap(
          banner({ kind: 'info', title: 'This is a plain list of what happened', body: tl.note }),
          receipt
            ? card({
                title: 'Receipt',
                body: h(
                  'dl',
                  { class: 'kv' },
                  h('dt', {}, 'Exam'),
                  h('dd', {}, receipt.exam),
                  h('dt', {}, 'Receipt code'),
                  h('dd', { class: 'mono' }, receipt.receiptCode),
                  h('dt', {}, 'Submitted'),
                  h('dd', {}, fmt.dateTime(receipt.submittedAt)),
                  h('dt', {}, 'Answers received'),
                  h('dd', {}, String(receipt.answerCount)),
                ),
              })
            : null,
          sectionCard(
            'What happened',
            tl.items.length
              ? h(
                  'ol',
                  { class: 'moments' },
                  tl.items.map((i) =>
                    h(
                      'li',
                      { class: i.kind === 'technical' ? 'is-technical' : '' },
                      h('span', { class: 'mono small' }, fmt.dateTime(i.at)),
                      h('span', {}, i.what, i.count > 1 ? ` (${i.count} times)` : ''),
                    ),
                  ),
                )
              : h('p', { class: 'muted' }, 'Nothing to show yet.'),
          ),
          h(
            'div',
            { class: 'cluster' },
            h('a', { class: 'btn btn-secondary', href: '#/candidate/history' }, 'All my attempts'),
            h(
              'a',
              { class: 'btn btn-secondary', href: '#/candidate/privacy/access-log' },
              'Who looked at my recordings',
            ),
          ),
        ),
      { signal: ctx.signal },
    );
    return wrap(
      heading('My attempt', 'What happened in this exam', 'In order, in plain words.'),
      host,
    );
  },
});

/* ───────────── FE-CAN-164: notifications ───────────── */
const KIND_ICON = {
  reply: 'message',
  message: 'message',
  break: 'pause',
  deadline: 'clock',
  exam: 'calendar',
};
route('/candidate/notifications', {
  title: 'Notifications',
  roles: ['candidate'],
  code: 'FE-CAN-164',
  nav: { group: 'Support', label: 'Notifications', icon: 'bell', order: 9 },
  render(ctx) {
    const host = h('div', { class: 'stack stack-4' });
    let unreadOnly = false;
    const draw = (d, { reload }) => {
      const items = d.items.filter((n) => (unreadOnly ? !n.read : true));
      const seg = h(
        'div',
        { class: 'seg seg-small', role: 'group', 'aria-label': 'Show' },
        [
          [false, `All ${d.items.length}`],
          [true, `Unread ${d.unread}`],
        ].map(([v, label]) =>
          h(
            'button',
            {
              type: 'button',
              class: `seg-btn ${unreadOnly === v ? 'is-on' : ''}`,
              'aria-pressed': String(unreadOnly === v),
              onClick: () => {
                unreadOnly = v;
                mount(host, draw(d, { reload }));
              },
            },
            label,
          ),
        ),
      );
      return h(
        'div',
        { class: 'stack stack-4' },
        h(
          'div',
          { class: 'cluster between' },
          seg,
          d.unread
            ? button({
                label: 'Mark all as read',
                size: 'sm',
                onClick: async () => {
                  try {
                    await api.post(`${G2}/notifications/read-all`, {});
                    bus.emit('g2-notifications', 0);
                    reload();
                  } catch (e) {
                    toastError(e);
                  }
                },
              })
            : null,
        ),
        items.length
          ? h(
              'ul',
              { class: 'notes' },
              items.map((n) =>
                h(
                  'li',
                  { class: `note ${n.read ? '' : 'is-unread'}` },
                  icon(KIND_ICON[n.kind] || 'bell', { size: 20 }),
                  h(
                    'div',
                    { class: 'stack stack-1 grow' },
                    h('strong', {}, n.title),
                    h('span', {}, n.body),
                    h('span', { class: 'small muted' }, fmt.dateTime(n.at)),
                  ),
                  h(
                    'div',
                    { class: 'cluster' },
                    n.link
                      ? h(
                          'a',
                          {
                            class: 'btn btn-secondary btn-sm',
                            href: n.link,
                            onClick: () => {
                              api
                                .post(`${G2}/notifications/${n.id}/read`, {}, { quiet: true })
                                .catch(() => {});
                            },
                          },
                          'Open',
                        )
                      : null,
                    !n.read
                      ? button({
                          label: 'Mark read',
                          size: 'sm',
                          onClick: async () => {
                            try {
                              await api.post(`${G2}/notifications/${n.id}/read`, {});
                              reload();
                            } catch (e) {
                              toastError(e);
                            }
                          },
                        })
                      : null,
                  ),
                ),
              ),
            )
          : h(
              'p',
              { class: 'muted' },
              unreadOnly
                ? 'Nothing unread.'
                : 'No notifications yet. Messages from staff, break answers and deadlines will appear here.',
            ),
      );
    };
    withLoading(host, () => api.get(`${G2}/notifications`, { signal: ctx.signal }), draw, {
      signal: ctx.signal,
    });
    poll(
      async () => {
        try {
          const d = await api.get(`${G2}/notifications`, { quiet: true });
          mount(host, draw(d, { reload: () => ctx.refresh() }));
          bus.emit('g2-notifications', d.unread);
        } catch {
          /* keep */
        }
      },
      30000,
      { signal: ctx.signal, immediate: false },
    );
    return wrap(
      heading(
        'Support',
        'Notifications',
        'Messages from staff, answers to your requests and deadlines.',
      ),
      host,
    );
  },
});

/* ───────────── FE-CAN-165: contact preferences ───────────── */
route('/candidate/contact-preferences', {
  title: 'How we contact you',
  roles: ['candidate'],
  code: 'FE-CAN-165',
  nav: { group: 'Support', label: 'Contact preferences', icon: 'settings', order: 13 },
  render(ctx) {
    const host = h('div', { class: 'stack stack-5' });
    loadCandidatePrefs({ signal: ctx.signal, force: true })
      .then(() => {
        const p = candidatePrefs;
        const method = (value, label, hint) =>
          h(
            'label',
            { class: 'radio-row' },
            h('input', {
              type: 'radio',
              'aria-label': label,
              name: 'method',
              value,
              checked: p.get('contactMethod') === value,
            }),
            h('span', {}, h('strong', {}, label), h('span', { class: 'small muted block' }, hint)),
          );
        const email = h('input', {
          class: 'input',
          type: 'email',
          id: 'cp-email',
          value: p.get('contactEmail') || '',
          autocomplete: 'email',
          placeholder: 'name@example.com',
        });
        const phone = h('input', {
          class: 'input',
          type: 'tel',
          id: 'cp-phone',
          value: p.get('contactPhone') || '',
          autocomplete: 'tel',
          placeholder: '+254 712 345 678',
        });
        const deadlines = h('input', {
          type: 'checkbox',
          id: 'cp-d',
          checked: p.get('notifyDeadlines'),
        });
        const messages = h('input', {
          type: 'checkbox',
          id: 'cp-m',
          checked: p.get('notifyMessages'),
        });
        const form = h(
          'form',
          {
            class: 'stack stack-5',
            novalidate: true,
            onSubmit: async (ev) => {
              ev.preventDefault();
              const chosen = form.querySelector('input[name=method]:checked')?.value || 'portal';
              try {
                await saveCandidatePrefs({
                  contactMethod: chosen,
                  contactEmail: email.value,
                  contactPhone: phone.value,
                  notifyDeadlines: deadlines.checked,
                  notifyMessages: messages.checked,
                });
                toast('Saved.');
                announce('Preferences saved');
              } catch (e) {
                toastError(e);
              }
            },
          },
          card({
            title: 'How should we reach you?',
            body: h(
              'div',
              { class: 'stack stack-3' },
              method('email', 'Email', 'Reminders and replies go to your email address.'),
              method('sms', 'Text message', 'Short reminders go to your phone.'),
              method(
                'portal',
                'Only in the portal',
                'You will see everything here and nothing is sent.',
              ),
            ),
          }),
          card({
            title: 'Where',
            body: h(
              'div',
              { class: 'stack stack-3' },
              h('label', { class: 'field-label', for: 'cp-email' }, 'Email address', email),
              h('label', { class: 'field-label', for: 'cp-phone' }, 'Phone number', phone),
            ),
          }),
          card({
            title: 'What to tell you about',
            body: h(
              'div',
              { class: 'stack stack-2' },
              h(
                'label',
                { class: 'check-row', for: 'cp-d' },
                deadlines,
                h('span', {}, 'Exam times and deadlines'),
              ),
              h(
                'label',
                { class: 'check-row', for: 'cp-m' },
                messages,
                h('span', {}, 'Replies and messages from staff'),
              ),
            ),
          }),
          button({ label: 'Save', variant: 'primary', type: 'submit', icon: 'check' }),
        );
        mount(host, form);
      })
      .catch((e) =>
        mount(
          host,
          banner({ kind: 'bad', title: 'This did not load', body: explainError(e).message }),
        ),
      );
    return wrap(
      heading(
        'Support',
        'How we contact you',
        'Choose how you hear from us. Exam-day messages always appear in the exam.',
      ),
      host,
    );
  },
});

/* ───────────── FE-CAN-166: trusted person ───────────── */
route('/candidate/emergency-contact', {
  title: 'Trusted person',
  roles: ['candidate'],
  code: 'FE-CAN-166',
  nav: { group: 'Support', label: 'Trusted person', icon: 'heart', order: 14 },
  render(ctx) {
    const host = h('div', { class: 'stack stack-5' });
    const draw = (c, reads) => {
      const name = h('input', {
        class: 'input',
        id: 'tp-name',
        value: c.name || '',
        autocomplete: 'off',
      });
      const rel = h('input', {
        class: 'input',
        id: 'tp-rel',
        value: c.relationship || '',
        placeholder: 'For example: sister',
      });
      const phone = h('input', {
        class: 'input',
        id: 'tp-phone',
        type: 'tel',
        value: c.phone || '',
      });
      const email = h('input', {
        class: 'input',
        id: 'tp-email',
        type: 'email',
        value: c.email || '',
      });
      const consent = h('input', { type: 'checkbox', id: 'tp-c', checked: c.consent });
      const save = button({
        label: c.saved ? 'Update' : 'Save',
        variant: 'primary',
        icon: 'check',
        onClick: async () => {
          try {
            await api.put(`${G2}/trusted-person`, {
              name: name.value,
              relationship: rel.value,
              phone: phone.value,
              email: email.value,
              consent: consent.checked,
            });
            toast('Saved.');
            announce('Saved');
            load();
          } catch (e) {
            toastError(e);
          }
        },
      });
      mount(
        host,
        banner({
          kind: 'info',
          title: 'What this is for',
          body: 'If your exam is cut short in an emergency and staff cannot reach you, they may contact this person. Staff must give a reason each time, and you can see every time it was used below.',
          live: false,
        }),
        card({
          title: 'Someone we can call',
          body: h(
            'div',
            { class: 'stack stack-3' },
            h('label', { class: 'field-label', for: 'tp-name' }, 'Name', name),
            h('label', { class: 'field-label', for: 'tp-rel' }, 'Who they are to you', rel),
            h('label', { class: 'field-label', for: 'tp-phone' }, 'Phone', phone),
            h('label', { class: 'field-label', for: 'tp-email' }, 'Email (optional)', email),
            h(
              'label',
              { class: 'check-row', for: 'tp-c' },
              consent,
              h('span', {}, 'This person knows I named them and agrees to be contacted.'),
            ),
            h(
              'div',
              { class: 'cluster' },
              save,
              c.saved
                ? button({
                    label: 'Remove them',
                    onClick: async () => {
                      const ok = await confirmDialog({
                        title: 'Remove your trusted person?',
                        consequence: 'Staff will not be able to contact anyone for you.',
                        confirmLabel: 'Remove',
                        danger: true,
                      });
                      if (ok) {
                        try {
                          await api.del(`${G2}/trusted-person`);
                          toast('Removed.');
                          load();
                        } catch (e) {
                          toastError(e);
                        }
                      }
                    },
                  })
                : null,
            ),
          ),
        }),
        sectionCard(
          'When staff looked at this',
          reads.items.length
            ? h(
                'ul',
                { class: 'plain-list' },
                reads.items.map((r) =>
                  h(
                    'li',
                    { class: 'stack stack-1' },
                    h('strong', {}, fmt.dateTime(r.at)),
                    h('span', {}, r.reason),
                  ),
                ),
              )
            : h('p', { class: 'muted' }, 'Staff have never looked at it.'),
        ),
      );
    };
    const load = async () => {
      try {
        const [c, reads] = await Promise.all([
          api.get(`${G2}/trusted-person`, { signal: ctx.signal }),
          api.get(`${G2}/trusted-person/reads`, { signal: ctx.signal }),
        ]);
        draw(c, reads);
      } catch (e) {
        mount(
          host,
          banner({ kind: 'bad', title: 'This did not load', body: explainError(e).message }),
        );
      }
    };
    load();
    return wrap(
      heading('Support', 'Trusted person', 'One person staff may contact in an emergency.'),
      host,
    );
  },
});

/* ───────────── the help page for one exam ───────────── */
route('/candidate/session/:sid/help', {
  title: 'Get help',
  roles: ['candidate'],
  code: 'FE-CAN-133',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID/help' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const threads = h('div', {});
    const q = h('input', {
      class: 'input',
      type: 'search',
      'aria-label': 'Search for help',
      placeholder: 'Search, for example “camera black”',
    });
    const results = h('div', { class: 'stack stack-2' });
    let timer = null;
    q.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!q.value.trim()) {
          mount(results, h('span', {}));
          return;
        }
        try {
          const r = await api.get(
            `${G2}/faq?q=${encodeURIComponent(q.value)}&lang=${candidatePrefs.get('lang')}`,
            { quiet: true },
          );
          mount(
            results,
            r.items.length
              ? r.items
                  .slice(0, 5)
                  .map((f) =>
                    h(
                      'details',
                      { class: 'card card-pad' },
                      h('summary', { class: 'strong' }, f.question),
                      h('p', {}, f.answer),
                    ),
                  )
              : h('p', { class: 'muted' }, 'No match. Ask a person below.'),
          );
        } catch {
          /* keep */
        }
      }, 300);
    });
    const subject = h('input', {
      class: 'input',
      maxlength: 120,
      'aria-label': 'What is it about',
    });
    const body = h('textarea', {
      class: 'textarea',
      rows: 4,
      maxlength: 1500,
      'aria-label': 'Your message',
    });
    const loadThreads = () =>
      withLoading(
        threads,
        () => api.get(`${sessionApi(sid)}/threads`, { signal: ctx.signal }),
        (d) =>
          d.items.length
            ? sectionCard(
                'Your conversations',
                d.items.map((t) =>
                  h(
                    'div',
                    { class: 'card card-pad stack stack-3' },
                    h(
                      'div',
                      { class: 'cluster between' },
                      h('strong', {}, t.subject),
                      chip(t.status === 'open' ? 'waiting' : 'covered', fmt.words(t.status)),
                    ),
                    threadView({
                      thread: t,
                      disabled: t.status === 'closed',
                      onRead: (x) => {
                        if (x.unread)
                          api
                            .post(`${sessionApi(sid)}/threads/${t.id}/read`, {}, { quiet: true })
                            .catch(() => {});
                      },
                      onReply: (b) =>
                        api.post(`${sessionApi(sid)}/threads/${t.id}/reply`, { body: b }),
                    }),
                  ),
                ),
              )
            : h('span', {}),
        { signal: ctx.signal },
      );
    mount(
      host,
      sectionCard('Search for an answer', q, results),
      sectionCard(
        'Ask a person',
        h(
          'div',
          { class: 'stack stack-3' },
          h('label', { class: 'field-label' }, 'What is it about?', subject),
          h('label', { class: 'field-label' }, 'Your message', body),
          button({
            label: 'Send',
            variant: 'primary',
            icon: 'send',
            onClick: async () => {
              try {
                await api.post(`${sessionApi(sid)}/threads`, {
                  kind: 'problem',
                  subject: subject.value,
                  body: body.value,
                });
                toast('Sent. A reply will appear here.');
                subject.value = '';
                body.value = '';
                loadThreads();
              } catch (e) {
                toastError(e);
              }
            },
          }),
        ),
      ),
      threads,
      h(
        'div',
        { class: 'cluster' },
        h(
          'a',
          { class: 'btn btn-secondary', href: `#/candidate/session/${sid}` },
          'Back to getting ready',
        ),
        h(
          'a',
          { class: 'btn btn-secondary', href: '#/candidate/faq' },
          'All questions and answers',
        ),
      ),
    );
    loadThreads();
    return wrap(
      heading(
        'Help',
        'Get help with this exam',
        'Search first. If you still need a person, write to them here.',
      ),
      host,
    );
  },
});

/* ───────────── FE-CAN-176: feedback entry ───────────── */
route('/candidate/feedback', {
  title: 'Feedback',
  roles: ['candidate'],
  code: 'FE-CAN-176',
  nav: { group: 'Support', label: 'Feedback', icon: 'thumbs-up', order: 15 },
  render(ctx) {
    const host = h('div', { class: 'stack stack-4' });
    withLoading(
      host,
      () => api.get(`${G2}/home`, { signal: ctx.signal }),
      (d) => {
        const past = d.items.filter((i) => i.group === 'past');
        return past.length
          ? h(
              'ul',
              { class: 'plain-list' },
              past.map((i) =>
                h(
                  'li',
                  { class: 'cluster between' },
                  h(
                    'div',
                    {},
                    h('strong', {}, i.exam),
                    h('p', { class: 'small muted' }, fmt.dateTime(i.opensAt)),
                  ),
                  h(
                    'a',
                    { class: 'btn btn-secondary', href: `#${pathTo(i.sessionId, 'done')}` },
                    'Give feedback',
                  ),
                ),
              ),
            )
          : h('p', { class: 'muted' }, 'When you finish an exam you can tell us how it went.');
      },
      { signal: ctx.signal },
    );
    return wrap(
      heading('Support', 'Tell us how it went', 'Short, and it helps the next candidate.'),
      host,
    );
  },
});

void statusChip;
void clockText;
void bus;
