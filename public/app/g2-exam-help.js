// Batch G2: the help dock inside the exam. FE-CAN-131 to 136, 140 and 141.
// Warnings, messages from staff, the "I have a problem" sheet, questions to the invigilator, pause and extension requests,
// the emergency button and break requests. Each opens in a side drawer so the question stays on screen.
import { h, api, fmt, mount, poll, explainError } from './g1-core.js';
import { icon } from './g1-icons.js';
import {
  button,
  banner,
  chip,
  toast,
  toastError,
  modal,
  confirmDialog,
  announce,
} from './g1-ui.js';
import { G2, sessionApi, threadView, clockText, minutesWords, withLoading } from './g2-kit.js';

const ME = (sid) => sessionApi(sid);
const B8 = (sid) => `/v1/b8/me/sessions/${sid}`;

/** After a drawer redraws itself, keyboard focus must stay inside it, or Escape and Tab stop working for the person using them. */
function keepFocus(host) {
  if (host.contains(document.activeElement) && document.activeElement !== host) return;
  host.querySelector('button, input, textarea, select, a[href]')?.focus();
}

const badge = (n) =>
  n > 0 ? h('span', { class: 'badge', 'aria-label': `${n} new` }, String(n)) : null;

/**
 * Builds everything the exam page needs for help: banners for warnings, a toolbar of buttons, and a host for panels.
 * Returns { banners, toolbar, panels }. Polling stops through onCleanup.
 */
export function createHelpDock({ sid, client, signal, onCleanup, paused }) {
  const banners = h('div', { class: 'stack stack-3', 'aria-live': 'polite' });
  const toolbarHost = h('div', { class: 'cluster dock-toolbar' });
  const panels = h('div', { class: 'stack stack-3' });
  const counters = { messages: 0, requests: 0, breakOpen: null };
  const seenWarnings = new Set();

  /* ───── FE-CAN-131: warnings are messages to act on, never verdicts ───── */
  async function refreshWarnings() {
    const w = await api.get(`${B8(sid)}/warnings`, { signal, quiet: true });
    for (const item of (w.items || []).filter((x) => !x.acknowledgedAt)) {
      if (seenWarnings.has(item.id)) continue;
      seenWarnings.add(item.id);
      const text = item.text || item.message;
      const el = banner({
        kind: 'warn',
        title: 'A message from your invigilator',
        body: text,
        live: true,
        actions: [
          button({
            label: 'I have read this',
            size: 'sm',
            variant: 'primary',
            onClick: async () => {
              try {
                await api.post(`${B8(sid)}/warnings/${item.id}/acknowledge`, {});
                el.remove();
                announce('Thank you');
              } catch (e) {
                toastError(e);
              }
            },
          }),
        ],
      });
      el.append(
        h(
          'p',
          { class: 'small muted' },
          'This is a request to change something. It is not a finding and nothing has been decided.',
        ),
      );
      banners.append(el);
      announce(text, 'assertive');
    }
  }
  poll(refreshWarnings, 5000, { signal });

  /* ───── FE-CAN-132, 134: messages from staff and your own questions ───── */
  let messagesDrawer = null;
  async function loadThreads(kinds) {
    const all = await Promise.all(
      kinds.map((k) => api.get(`${ME(sid)}/threads?kind=${k}`, { signal, quiet: true })),
    );
    return all
      .flatMap((r) => r.items)
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }
  async function refreshUnread() {
    try {
      const r = await api.get(`${ME(sid)}/threads/unread`, { signal, quiet: true });
      if (r.unread > counters.messages) announce('You have a new message from staff.');
      counters.messages = r.unread;
      drawToolbar();
    } catch {
      /* next time */
    }
  }
  poll(refreshUnread, 8000, { signal });

  function threadCard(t) {
    return h(
      'div',
      { class: 'card card-pad stack stack-3' },
      h(
        'div',
        { class: 'cluster between' },
        h('strong', {}, t.subject),
        t.kind === 'staff'
          ? chip('info', 'From staff')
          : chip(
              t.status === 'open' ? 'waiting' : 'covered',
              t.status === 'open'
                ? 'Waiting for a reply'
                : t.status === 'closed'
                  ? 'Closed'
                  : 'Answered',
            ),
      ),
      threadView({
        thread: t,
        disabled: t.status === 'closed',
        onRead: (x) => {
          if (x.unread)
            api
              .post(`${ME(sid)}/threads/${t.id}/read`, {}, { quiet: true })
              .then(refreshUnread)
              .catch(() => {});
        },
        onReply: (body) => api.post(`${ME(sid)}/threads/${t.id}/reply`, { body }),
      }),
    );
  }

  function openMessages() {
    const body = h('div', { class: 'stack stack-4' });
    const load = () => {
      if (
        body.contains(document.activeElement) &&
        ['TEXTAREA', 'INPUT'].includes(document.activeElement.tagName) &&
        document.activeElement.value
      )
        return; // do not wipe what someone is typing
      return withLoading(
        body,
        () => loadThreads(['staff', 'question']),
        (list) => {
          for (const t of list)
            if (t.unread)
              api.post(`${ME(sid)}/threads/${t.id}/read`, {}, { quiet: true }).catch(() => {});
          counters.messages = 0;
          drawToolbar();
          return h(
            'div',
            { class: 'stack stack-4' },
            list.length
              ? list.map(threadCard)
              : h(
                  'p',
                  { class: 'muted' },
                  'No messages yet. When an invigilator writes to you, it appears here.',
                ),
            button({
              label: 'Ask the invigilator a question',
              icon: 'message',
              onClick: () => {
                messagesDrawer?.close();
                openAsk();
              },
            }),
          );
        },
      );
    };
    messagesDrawer = modal({ title: 'Messages', side: true, size: 'lg', body, actions: [] });
    load();
    const t = setInterval(load, 12000);
    onCleanup(() => clearInterval(t));
    messagesDrawer.onClose = () => clearInterval(t);
  }

  function openAsk() {
    const subject = h('input', {
      class: 'input',
      type: 'text',
      maxlength: 120,
      'aria-label': 'What is it about',
      placeholder: 'For example: Question 3 wording',
    });
    const text = h('textarea', {
      class: 'textarea',
      rows: 4,
      maxlength: 1500,
      'aria-label': 'Your question',
    });
    const m = modal({
      title: 'Ask the invigilator',
      side: true,
      size: 'md',
      body: h(
        'div',
        { class: 'stack stack-3' },
        h(
          'p',
          { class: 'muted' },
          'Ask about wording, rules or what is allowed. The invigilator cannot give you answers or hints.',
        ),
        h('label', { class: 'field-label' }, 'What is it about?', subject),
        h('label', { class: 'field-label' }, 'Your question', text),
      ),
      actions: [
        button({ label: 'Cancel', onClick: () => m.close() }),
        button({
          label: 'Send',
          variant: 'primary',
          icon: 'send',
          onClick: async () => {
            try {
              await api.post(`${ME(sid)}/threads`, {
                kind: 'question',
                subject: subject.value,
                body: text.value,
              });
              m.close();
              toast('Sent. The reply will appear in Messages.');
              refreshUnread();
            } catch (e) {
              toastError(e);
            }
          },
        }),
      ],
    });
  }

  /* ───── FE-CAN-133: the problem sheet ───── */
  async function openProblem() {
    const body = h('div', { class: 'stack stack-4' });
    const cat = await api.get(`${G2}/problem-catalogue`, { signal });
    let chosen = null;
    const detail = h('textarea', {
      class: 'textarea',
      rows: 4,
      maxlength: 600,
      'aria-label': 'What happened',
    });
    const selfHost = h('div', { class: 'stack stack-2' });
    const sendBtn = button({
      label: 'Tell the invigilator',
      variant: 'primary',
      icon: 'send',
      disabled: true,
      onClick: async () => {
        try {
          const r = await api.post(`${ME(sid)}/problem`, {
            category: chosen.key,
            detail: detail.value,
          });
          m.close();
          toast(r.message);
          counters.requests += 1;
          drawToolbar();
          announce('Your problem was sent');
        } catch (e) {
          toastError(e);
        }
      },
    });
    const pick = (c) => {
      chosen = c;
      sendBtn.setDisabled(false);
      mount(
        selfHost,
        c.self.length
          ? h(
              'div',
              { class: 'card card-pad card-soft stack stack-2' },
              h('p', { class: 'strong' }, 'Try this first'),
              h(
                'ul',
                { class: 'bullets' },
                c.self.map((s) => h('li', {}, s)),
              ),
              h(
                'p',
                { class: 'small muted' },
                'If that does not fix it, tell the invigilator below.',
              ),
            )
          : h('p', { class: 'muted' }, 'Tell the invigilator what is happening.'),
      );
      body
        .querySelectorAll('.prob-btn')
        .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.key === c.key)));
    };
    mount(
      body,
      h(
        'p',
        { class: 'muted' },
        'Choose what is closest. Your answers are safe while you do this, and your clock keeps running unless an invigilator pauses it.',
      ),
      h(
        'div',
        { class: 'prob-grid' },
        cat.items.map((c) =>
          h(
            'button',
            {
              type: 'button',
              class: 'prob-btn',
              'data-key': c.key,
              'aria-pressed': 'false',
              onClick: () => pick(c),
            },
            c.title,
          ),
        ),
      ),
      selfHost,
      h('label', { class: 'field-label' }, 'What happened (at least 10 characters)', detail),
      sendBtn,
    );
    const m = modal({ title: 'I have a problem', side: true, size: 'md', body, actions: [] });
  }

  /* ───── FE-CAN-135, 136: pause and extension requests with status ───── */
  async function requestsFor(kinds) {
    const r = await api.get(`${B8(sid)}/requests`, { signal, quiet: true });
    return (r.items || []).filter((x) => kinds.includes(x.kind));
  }
  const statusLine = (x) =>
    x.status === 'answered' || x.status === 'accepted' || x.status === 'approved'
      ? chip('covered', fmt.words(x.status))
      : x.status === 'declined'
        ? chip('missing', 'Declined')
        : chip('waiting', 'Waiting');

  function openPause() {
    const kind = h(
      'select',
      { class: 'select', 'aria-label': 'Type of pause' },
      ['technical', 'accessibility', 'welfare'].map((k) =>
        h(
          'option',
          { value: k },
          {
            technical: 'Technical problem',
            accessibility: 'Accessibility need',
            welfare: 'Welfare or health',
          }[k],
        ),
      ),
    );
    const reason = h('textarea', {
      class: 'textarea',
      rows: 3,
      maxlength: 500,
      'aria-label': 'Reason',
    });
    const list = h('div', { class: 'stack stack-2' });
    const loadList = async () => {
      try {
        const items = await requestsFor(['pause']);
        mount(
          list,
          items.length
            ? h(
                'ul',
                { class: 'plain-list' },
                items.map((x) =>
                  h(
                    'li',
                    { class: 'cluster between' },
                    h(
                      'span',
                      {},
                      `${fmt.words(x.detail || 'Pause')} · ${fmt.time(x.at || x.createdAt)}`,
                    ),
                    statusLine(x),
                  ),
                ),
              )
            : h('p', { class: 'small muted' }, 'No pause requests yet.'),
        );
      } catch {
        /* shown next time */
      }
    };
    const m = modal({
      title: 'Ask for a pause',
      side: true,
      size: 'md',
      body: h(
        'div',
        { class: 'stack stack-3' },
        banner({
          kind: 'info',
          title: 'How a pause works',
          body: 'Your clock may keep running until an invigilator accepts. An accepted pause stops it.',
          live: false,
        }),
        h('label', { class: 'field-label' }, 'Type of pause', kind),
        h('label', { class: 'field-label' }, 'Reason', reason),
        h('h3', { class: 'h4' }, 'Your pause requests'),
        list,
      ),
      actions: [
        button({ label: 'Close', onClick: () => m.close() }),
        button({
          label: 'Ask for a pause',
          variant: 'primary',
          onClick: async () => {
            try {
              await api.post(`${B8(sid)}/pause`, { kind: kind.value, reason: reason.value });
              toast('Pause requested. Stay on this page.');
              reason.value = '';
              loadList();
            } catch (e) {
              toastError(e);
            }
          },
        }),
      ],
    });
    loadList();
  }

  function openExtension() {
    const minutes = h('input', {
      class: 'input',
      type: 'number',
      min: 1,
      max: 120,
      value: 10,
      'aria-label': 'Minutes you ask for',
    });
    const reason = h('textarea', {
      class: 'textarea',
      rows: 3,
      maxlength: 500,
      'aria-label': 'Why you need more time',
    });
    const list = h('div', { class: 'stack stack-2' });
    const loadList = async () => {
      try {
        const items = await requestsFor(['extension']);
        mount(
          list,
          items.length
            ? h(
                'ul',
                { class: 'plain-list' },
                items.map((x) =>
                  h(
                    'li',
                    { class: 'cluster between' },
                    h('span', {}, `${x.detail || 'More time'} · ${fmt.time(x.at || x.createdAt)}`),
                    statusLine(x),
                  ),
                ),
              )
            : h('p', { class: 'small muted' }, 'No requests yet.'),
        );
      } catch {
        /* shown next time */
      }
    };
    const m = modal({
      title: 'Ask for more time',
      side: true,
      size: 'md',
      body: h(
        'div',
        { class: 'stack stack-3' },
        banner({
          kind: 'info',
          title: 'A person decides',
          body: 'We cannot add time automatically. Say what went wrong and how many minutes you lost.',
          live: false,
        }),
        h('label', { class: 'field-label' }, 'Minutes you ask for', minutes),
        h('label', { class: 'field-label' }, 'Why you need more time', reason),
        h('h3', { class: 'h4' }, 'Your requests'),
        list,
      ),
      actions: [
        button({ label: 'Close', onClick: () => m.close() }),
        button({
          label: 'Send request',
          variant: 'primary',
          onClick: async () => {
            try {
              await api.post(`${B8(sid)}/extension`, {
                minutes: Number(minutes.value),
                reason: reason.value,
              });
              toast('Request sent to staff.');
              reason.value = '';
              loadList();
            } catch (e) {
              toastError(e);
            }
          },
        }),
      ],
    });
    loadList();
  }

  /* ───── FE-CAN-140: the emergency button ───── */
  const EMERGENCY = [
    ['medical', 'Medical or health'],
    ['safety', 'Personal safety'],
    ['power', 'Power or equipment failure'],
    ['family', 'Family emergency'],
    ['other', 'Something else urgent'],
  ];
  async function openEmergency() {
    let status = null;
    try {
      status = await api.get(`${B8(sid)}/emergency`, { signal, quiet: true });
    } catch {
      /* treat as none */
    }
    const body = h('div', { class: 'stack stack-4' });
    const draw = (st) => {
      if (st?.open) {
        mount(
          body,
          banner({
            kind: 'warn',
            title: 'Your emergency was reported',
            body: st.message || 'Your clock is stopped and staff have been told.',
          }),
          h(
            'dl',
            { class: 'kv' },
            h('dt', {}, 'Staff have seen it'),
            h('dd', {}, st.staffSeen ? 'Yes' : 'Not yet'),
            h('dt', {}, 'Clock'),
            h('dd', {}, st.clockPaused ? 'Stopped' : 'Running'),
          ),
          h(
            'p',
            {},
            'When you can carry on, press the button. Staff will resume your exam and add the lost time back.',
          ),
          button({
            label: 'I can continue',
            variant: 'primary',
            icon: 'check',
            onClick: async () => {
              try {
                await api.post(`${B8(sid)}/emergency/ready`, {});
                toast('Staff have been told you are ready.');
                refreshEmergency();
              } catch (e) {
                toastError(e);
              }
            },
          }),
        );
        return;
      }
      const kind = h(
        'select',
        { class: 'select', 'aria-label': 'What kind of emergency' },
        EMERGENCY.map(([v, l]) => h('option', { value: v }, l)),
      );
      const note = h('textarea', {
        class: 'textarea',
        rows: 3,
        maxlength: 400,
        'aria-label': 'Anything staff should know (optional)',
      });
      mount(
        body,
        banner({
          kind: 'bad',
          title: 'For real emergencies only',
          body: 'This stops your clock and tells staff at once. You do not have to explain. Use “Ask for a pause” for ordinary problems.',
          live: false,
        }),
        h('label', { class: 'field-label' }, 'What kind?', kind),
        h('label', { class: 'field-label' }, 'Anything staff should know (optional)', note),
        button({
          label: 'This is an emergency',
          variant: 'danger',
          icon: 'alert-triangle',
          onClick: async () => {
            const ok = await confirmDialog({
              title: 'Report an emergency?',
              consequence:
                'Your clock stops and staff are told. You can say you are ready again when it is over.',
              confirmLabel: 'Yes, report it',
              danger: true,
            });
            if (!ok) return;
            try {
              const r = await api.post(`${B8(sid)}/emergency`, {
                kind: kind.value,
                detail: note.value || undefined,
              });
              toast('Staff have been told.');
              announce('Emergency reported. Your clock is stopped.', 'assertive');
              draw({ open: true, ...r, staffSeen: false, clockPaused: r.clockPaused });
            } catch (e) {
              toastError(e);
            }
          },
        }),
      );
    };
    const refreshEmergency = async () => {
      try {
        draw(await api.get(`${B8(sid)}/emergency`, { quiet: true }));
      } catch {
        /* keep */
      }
    };
    draw(status);
    modal({ title: 'Emergency', side: true, size: 'md', body, actions: [] });
  }

  /* ───── FE-CAN-141: break request and return ───── */
  async function openBreak() {
    const body = h('div', { class: 'stack stack-4' });
    let timer = null;
    const m = modal({ title: 'Breaks', side: true, size: 'md', body, actions: [] });
    const stopTimer = () => {
      clearInterval(timer);
      timer = null;
    };
    const draw = async () => {
      await drawInner();
      keepFocus(body);
    };
    const drawInner = async () => {
      let d;
      try {
        d = await api.get(`${ME(sid)}/breaks`, { quiet: true });
      } catch (e) {
        mount(
          body,
          banner({ kind: 'bad', title: 'Breaks did not load', body: explainError(e).message }),
        );
        return;
      }
      const open = d.items.find((b) => ['requested', 'approved', 'started'].includes(b.status));
      stopTimer();
      if (!open) {
        const reason = h('input', {
          class: 'input',
          type: 'text',
          maxlength: 300,
          'aria-label': 'Why you need a break',
        });
        const mins = h('input', {
          class: 'input',
          type: 'number',
          min: 1,
          max: d.rules.maxMinutes,
          value: Math.min(5, d.rules.maxMinutes),
          'aria-label': 'Minutes',
        });
        mount(
          body,
          d.rules.allowed
            ? banner({
                kind: 'info',
                title: 'Staff decide every break',
                body: `You can ask for up to ${d.rules.maxMinutes} minutes, ${d.rules.maxRequests} times. Staff tell you if your clock will stop.`,
                live: false,
              })
            : banner({
                kind: 'warn',
                title: 'Breaks are not permitted in this exam',
                body: 'If you need to stop for an emergency, use the emergency button.',
              }),
          d.rules.allowed
            ? h(
                'div',
                { class: 'stack stack-3' },
                h('label', { class: 'field-label' }, 'Why do you need a break?', reason),
                h('label', { class: 'field-label' }, 'How many minutes?', mins),
                button({
                  label: 'Ask for a break',
                  variant: 'primary',
                  icon: 'pause',
                  onClick: async () => {
                    try {
                      await api.post(`${ME(sid)}/breaks`, {
                        reason: reason.value,
                        minutes: Number(mins.value),
                      });
                      toast('Break requested. Wait for the invigilator.');
                      draw();
                    } catch (e) {
                      toastError(e);
                    }
                  },
                }),
              )
            : null,
          d.items.length
            ? h(
                'div',
                { class: 'stack stack-2' },
                h('h3', { class: 'h4' }, 'Earlier requests'),
                h(
                  'ul',
                  { class: 'plain-list' },
                  d.items.map((b) =>
                    h(
                      'li',
                      { class: 'cluster between' },
                      h('span', {}, `${b.minutesRequested} min · ${fmt.time(b.createdAt)}`),
                      chip(b.status === 'declined' ? 'missing' : 'neutral', fmt.words(b.status)),
                    ),
                  ),
                ),
              )
            : null,
        );
        return;
      }
      if (open.status === 'requested') {
        mount(
          body,
          banner({
            kind: 'info',
            title: 'Waiting for the invigilator',
            body: `You asked for ${open.minutesRequested} minutes. Keep working until they answer.`,
          }),
          button({
            label: 'Cancel my request',
            onClick: async () => {
              try {
                await api.post(`${ME(sid)}/breaks/${open.id}/cancel`, {});
                draw();
              } catch (e) {
                toastError(e);
              }
            },
          }),
        );
        timer = setInterval(draw, 5000);
        return;
      }
      if (open.status === 'approved') {
        mount(
          body,
          banner({
            kind: 'ok',
            title: 'Your break was approved',
            body: `You have ${open.minutesGranted} minutes. ${open.clockStops ? 'Your clock stops while you are away.' : 'Your clock keeps running during this break.'}`,
          }),
          open.decisionNote ? h('p', { class: 'muted' }, open.decisionNote) : null,
          button({
            label: 'Start my break',
            variant: 'primary',
            icon: 'play',
            onClick: async () => {
              try {
                await api.post(`${ME(sid)}/breaks/${open.id}/start`, {});
                announce('Break started');
                draw();
              } catch (e) {
                toastError(e);
              }
            },
          }),
        );
        return;
      }
      const due = open.dueBackAt ? new Date(open.dueBackAt).getTime() : null;
      const clock = h(
        'p',
        { class: 'wait-time', role: 'timer', 'aria-live': 'off' },
        due ? clockText(due - Date.now()) : '',
      );
      mount(
        body,
        banner({
          kind: 'info',
          title: 'You are on a break',
          body: open.clockStops
            ? 'Your exam clock is stopped.'
            : 'Your exam clock is still running.',
        }),
        h('p', { class: 'eyebrow' }, 'Be back in'),
        clock,
        button({
          label: 'I am back',
          variant: 'primary',
          icon: 'check',
          onClick: async () => {
            try {
              await api.post(`${ME(sid)}/breaks/${open.id}/back`, {});
              toast('Welcome back.');
              announce('You are back in the exam');
              m.close();
              stopTimer();
              refreshBreak();
            } catch (e) {
              toastError(e);
            }
          },
        }),
      );
      timer = setInterval(() => {
        if (due) {
          const left = due - Date.now();
          clock.textContent = clockText(left);
          if (left <= 0) {
            stopTimer();
            draw();
          }
        }
      }, 1000);
    };
    onCleanup(stopTimer);
    draw();
  }
  async function refreshBreak() {
    try {
      const d = await api.get(`${ME(sid)}/breaks`, { signal, quiet: true });
      counters.breakOpen =
        d.items.find((b) => ['requested', 'approved', 'started'].includes(b.status)) || null;
      drawToolbar();
    } catch {
      /* keep */
    }
  }
  poll(refreshBreak, 10000, { signal });

  /* ───── the toolbar ───── */
  function drawToolbar() {
    const br = counters.breakOpen;
    mount(
      toolbarHost,
      button({ label: 'Messages', icon: 'message', onClick: openMessages }),
      badge(counters.messages),
      button({ label: 'Ask a question', icon: 'help', onClick: openAsk }),
      button({ label: 'I have a problem', icon: 'life-buoy', onClick: openProblem }),
      button({
        label: br
          ? br.status === 'approved'
            ? 'Break approved'
            : br.status === 'started'
              ? 'On a break'
              : 'Break requested'
          : 'Break',
        icon: 'pause',
        onClick: openBreak,
      }),
      h(
        'details',
        { class: 'more-menu' },
        h('summary', { class: 'btn btn-secondary' }, 'More ', icon('chevron-down', { size: 14 })),
        h(
          'div',
          { class: 'more-list' },
          button({ label: 'Ask for a pause', onClick: openPause }),
          button({ label: 'Ask for more time', onClick: openExtension }),
          h(
            'a',
            { class: 'btn btn-secondary', href: `#/candidate/session/${sid}/requests` },
            'All my requests',
          ),
        ),
      ),
      button({
        label: 'Emergency',
        variant: 'danger',
        icon: 'alert-triangle',
        onClick: openEmergency,
      }),
    );
  }
  drawToolbar();
  refreshUnread();
  refreshBreak();
  void paused;
  void minutesWords;
  void client;
  return { banners, toolbar: toolbarHost, panels };
}
