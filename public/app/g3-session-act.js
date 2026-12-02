// MEASUR Proctoring frontend, Batch G3: one candidate session (acting side).
// FE-DSK-219 message preview, 220 read receipts, 221 moments with notes, 223 notes with templates and mentions, 224 checklist reasons,
// 225 pause decision guide, 226 resume with time credit, 227 escalate with a category and 228 incident from timeline moments.
import { h, api, fmt, mount, poll } from './g1-core.js';
import {
  card,
  chip,
  button,
  banner,
  empty,
  table,
  form,
  timeline,
  tag,
  toast,
  toastError,
  icon,
  promptDialog,
  confirmDialog,
  modal,
  kv,
} from './g1-ui.js';
import {
  D,
  ago,
  plural,
  minutesWords,
  muted,
  facts,
  reasonDialog,
  severityChip,
  checkList,
  withLoading,
} from './g3-kit.js';
import { timelineTab } from './g3-session.js';

const base = (sid) => `/v1/b8/desk/sessions/${sid}`;

/* ───────── 219 and 220: talk to the candidate ───────── */
export function talkTab(sid, ctx) {
  const wrap = h('div', { class: 'stack stack-5' });
  const composer = h('div', {});
  const previewHost = h('div', {});
  const history = h('div', {});
  let templates = [];
  let templateKey = '';
  let addition = '';

  const histView = withLoading(
    history,
    () => api.get(`${D}/sessions/${sid}/message-history`, { signal: ctx.signal, quiet: true }),
    (d) =>
      card({
        title: 'What the candidate has been sent',
        subtitle:
          "Seen means the candidate's screen showed or acknowledged it. It does not prove they read it.",
        body: !d.items.length
          ? muted('Nothing has been sent or received yet.')
          : h(
              'div',
              { class: 'stack stack-3' },
              h(
                'div',
                { class: 'cluster' },
                chip('neutral', `${d.summary.sent} sent`),
                chip(d.summary.notSeen ? 'warn' : 'ok', `${d.summary.notSeen} not seen`),
                d.summary.fromCandidate
                  ? chip('info', `${d.summary.fromCandidate} from the candidate`)
                  : null,
                d.summary.longestWaitMinutes
                  ? chip('warn', `Oldest unseen: ${minutesWords(d.summary.longestWaitMinutes)}`)
                  : null,
              ),
              h(
                'ul',
                { class: 'g3-thread' },
                d.items.map((m) =>
                  h(
                    'li',
                    { class: ['g3-msg', `g3-msg-${m.direction}`] },
                    h(
                      'div',
                      { class: 'cluster between small' },
                      h(
                        'strong',
                        {},
                        m.direction === 'from_candidate' ? 'Candidate' : m.by || 'Staff',
                      ),
                      h('span', { class: 'muted' }, fmt.dateTime(m.at)),
                    ),
                    m.subject ? h('p', { class: 'small muted' }, m.subject) : null,
                    h('p', {}, m.text),
                    m.direction === 'to_candidate'
                      ? h(
                          'p',
                          { class: 'small' },
                          m.status === 'seen'
                            ? chip('ok', `Seen ${ago(m.seenAt)}`)
                            : chip('warn', `Not seen yet (${minutesWords(m.waitingMinutes)})`),
                        )
                      : null,
                  ),
                ),
              ),
            ),
      }),
    { signal: ctx.signal, skeletonLines: 3 },
  );
  poll(() => histView.reload(), 10000, { signal: ctx.signal, immediate: false });

  async function preview() {
    if (!templateKey) {
      toast('Choose a message first.', { kind: 'warn' });
      return;
    }
    try {
      const p = await api.post(`${D}/sessions/${sid}/message-preview`, {
        templateKey,
        addition: addition || undefined,
      });
      mount(
        previewHost,
        card({
          title: 'This is exactly what the candidate will see',
          tone: p.ok ? undefined : 'bad',
          body: h(
            'div',
            { class: 'stack stack-3' },
            h('blockquote', { class: 'g3-preview' }, p.text),
            facts([
              ['Where', p.candidateSees.where],
              [
                'They must',
                p.candidateSees.mustAcknowledge ? 'Acknowledge it before going on' : 'Nothing',
              ],
              [
                'Language',
                p.candidateSees.language === 'sw'
                  ? 'Kiswahili preferred (this message is in English)'
                  : 'English',
              ],
              ['Messages in the last five minutes', `${p.recent.count} of ${p.recent.limit}`],
              ['Earlier messages not acknowledged', String(p.unacknowledged)],
            ]),
            p.problems.length
              ? banner({
                  kind: 'bad',
                  title: 'This cannot be sent yet',
                  body: h(
                    'ul',
                    {},
                    p.problems.map((x) => h('li', {}, x)),
                  ),
                })
              : null,
            h(
              'div',
              { class: 'cluster' },
              button({
                label: 'Send it',
                variant: 'primary',
                icon: 'send',
                disabled: !p.ok,
                onClick: () => send(),
              }),
              button({ label: 'Change it', onClick: () => mount(previewHost) }),
            ),
          ),
        }),
      );
    } catch (e) {
      toastError(e);
    }
  }
  async function send() {
    try {
      await api.post(`${D}/sessions/${sid}/message-send`, {
        templateKey,
        addition: addition || undefined,
      });
      toast('Message sent.');
      mount(previewHost);
      addition = '';
      paintComposer();
      histView.reload();
    } catch (e) {
      toastError(e);
    }
  }
  function paintComposer() {
    const select = h(
      'select',
      {
        class: 'select',
        'aria-label': 'Message to send',
        onChange: (e) => {
          templateKey = e.target.value;
          mount(previewHost);
        },
      },
      h('option', { value: '' }, 'Choose a message…'),
      templates.map((t) => h('option', { value: t.key, selected: t.key === templateKey }, t.text)),
    );
    const extra = h('input', {
      class: 'input',
      type: 'text',
      maxlength: 200,
      value: addition,
      'aria-label': 'A few extra words (optional)',
      placeholder: 'A few extra words (optional). Say what you saw, not what it means.',
      onInput: (e) => {
        addition = e.target.value;
      },
    });
    mount(
      composer,
      card({
        title: 'Send a standard message',
        subtitle:
          'Pre-written wording keeps messages calm and the same for everyone. You see the result before it goes.',
        body: h(
          'div',
          { class: 'stack stack-3' },
          h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'Message'), select),
          h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'Extra words'), extra),
          button({
            label: 'See what they will see',
            variant: 'primary',
            icon: 'eye',
            onClick: preview,
          }),
        ),
      }),
    );
  }
  api
    .get(`${D}/message-templates`, { signal: ctx.signal, quiet: true })
    .then((d) => {
      templates = d.items;
      paintComposer();
    })
    .catch(() =>
      mount(
        composer,
        banner({
          kind: 'bad',
          title: 'The messages could not load',
          body: 'Reload the page to try again.',
        }),
      ),
    );
  wrap.append(composer, previewHost, history);
  return wrap;
}

/* ───────── 221 and 223: notes, moments, mentions ───────── */
export function notesTab(sid, ctx) {
  const wrap = h('div', { class: 'stack stack-5' });
  const notes = h('div', {});
  const marks = h('div', {});
  const noteForm = h('div', {});
  const markForm = h('div', {});

  const loadNotes = () =>
    withLoading(
      notes,
      () => api.get(`${base(sid)}/notes`, { signal: ctx.signal, quiet: true }),
      (d) =>
        card({
          title: 'Notes on this session',
          body: (d.items || []).length
            ? timeline(
                d.items.map((n) => ({
                  at: n.at || n.createdAt,
                  title: n.body,
                  meta: `${n.author || ''} · ${n.visibility === 'private' ? 'only them' : 'shared with staff'}`,
                })),
              )
            : muted('No notes yet.'),
        }),
      { signal: ctx.signal, skeletonLines: 2 },
    );
  const notesView = loadNotes();

  api
    .get(`${D}/note-templates`, { signal: ctx.signal, quiet: true })
    .then((tpl) => {
      let area;
      let vis = 'private';
      const area0 = h('textarea', {
        class: 'textarea',
        rows: 5,
        maxlength: 1500,
        'aria-label': 'Note',
        placeholder:
          'Say what you saw and did, not what you think it means. Use @name to tell a colleague (the note must be shared with staff).',
      });
      area = area0;
      const message = h('p', { class: 'field-error-text', role: 'alert', hidden: true });
      const visSel = h(
        'select',
        {
          class: 'select',
          'aria-label': 'Who can read it',
          onChange: (e) => {
            vis = e.target.value;
          },
        },
        h('option', { value: 'private' }, 'Only me'),
        h('option', { value: 'staff' }, 'Reviewers and staff on this exam'),
      );
      let templateKey = null;
      mount(
        noteForm,
        card({
          title: 'Add a note',
          body: h(
            'div',
            { class: 'stack stack-3' },
            h(
              'div',
              { class: 'cluster', role: 'group', 'aria-label': 'Note templates' },
              tpl.items.map((t) =>
                button({
                  label: t.label,
                  size: 'sm',
                  onClick: () => {
                    templateKey = t.key;
                    area.value = t.body;
                    area.focus();
                  },
                }),
              ),
            ),
            area,
            h(
              'div',
              { class: 'field' },
              h('label', { class: 'field-label' }, 'Who can read it'),
              visSel,
            ),
            message,
            button({
              label: 'Save the note',
              variant: 'primary',
              onClick: async () => {
                message.hidden = true;
                try {
                  const r = await api.post(`${D}/sessions/${sid}/notes`, {
                    body: area.value,
                    visibility: vis,
                    templateKey: templateKey || undefined,
                  });
                  toast(
                    r.mentioned.length
                      ? `Note saved. ${r.mentioned.map((m) => `@${m}`).join(', ')} will see it in their mentions.`
                      : 'Note saved.',
                  );
                  area.value = '';
                  templateKey = null;
                  notesView.reload();
                } catch (e) {
                  message.textContent = e.message;
                  message.hidden = false;
                }
              },
            }),
          ),
        }),
      );
    })
    .catch(() => {});

  const loadMarks = () =>
    withLoading(
      marks,
      () => api.get(`${D}/sessions/${sid}/moments`, { signal: ctx.signal, quiet: true }),
      (d) =>
        card({
          title: 'Marked moments',
          body: d.items.length
            ? h(
                'ul',
                { class: 'g3-moments' },
                d.items.map((b) =>
                  h(
                    'li',
                    { class: 'g3-moment' },
                    h(
                      'div',
                      { class: 'cluster between' },
                      h('strong', {}, b.label),
                      h('span', { class: 'small muted' }, fmt.dateTime(b.at)),
                    ),
                    b.event ? h('p', { class: 'small' }, `Points at: ${b.event.words}`) : null,
                    b.note ? h('p', {}, b.note) : null,
                    h(
                      'div',
                      { class: 'cluster cluster-2' },
                      b.tag ? tag(fmt.words(b.tag)) : null,
                      b.author === undefined
                        ? null
                        : h('span', { class: 'small muted' }, `by ${b.author}`),
                      button({ label: 'Edit note', size: 'sm', onClick: () => editMark(b) }),
                      button({
                        label: 'Remove',
                        size: 'sm',
                        variant: 'tertiary',
                        onClick: () => removeMark(b),
                      }),
                    ),
                  ),
                ),
              )
            : muted('Nothing marked yet.'),
        }),
      { signal: ctx.signal, skeletonLines: 2 },
    );
  const marksView = loadMarks();

  async function editMark(b) {
    const tags = (await api.get(`${D}/moment-tags`)).items;
    const res = await reasonDialog({
      title: 'Change this mark',
      reasons: [
        { value: '', label: 'No tag' },
        ...tags.map((t) => ({ value: t.code, label: t.label })),
      ],
      reasonLabel: 'Tag',
      requireReason: false,
      noteLabel: 'Note',
      confirmLabel: 'Save',
      details: null,
    });
    if (!res) return;
    try {
      await api.put(`${D}/moments/${b.id}`, { note: res.note, tag: res.reason || null });
      marksView.reload();
    } catch (e) {
      toastError(e);
    }
  }
  async function removeMark(b) {
    if (
      !(await confirmDialog({
        title: 'Remove this mark?',
        consequence:
          'Only your mark and its note are removed. The event it points at stays in the record.',
        confirmLabel: 'Remove',
        danger: true,
      }))
    )
      return;
    try {
      await api.del(`${D}/moments/${b.id}`);
      marksView.reload();
    } catch (e) {
      toastError(e);
    }
  }

  Promise.all([
    api.get(`${D}/moment-tags`, { signal: ctx.signal, quiet: true }),
    api.get(`${D}/sessions/${sid}/timeline`, {
      query: { categories: 'event,alert', limit: 40 },
      signal: ctx.signal,
      quiet: true,
    }),
  ])
    .then(([tags, tl]) => {
      const latest = tl.items.slice(-15).reverse();
      const label = h('input', {
        class: 'input',
        type: 'text',
        maxlength: 120,
        'aria-label': 'Short label',
        placeholder: 'A short label a reviewer can find later',
      });
      const note = h('textarea', {
        class: 'textarea',
        rows: 2,
        maxlength: 300,
        'aria-label': 'Short note (optional)',
        placeholder: 'A short note (optional)',
      });
      const tagSel = h(
        'select',
        { class: 'select', 'aria-label': 'Tag' },
        h('option', { value: '' }, 'No tag'),
        tags.items.map((t) => h('option', { value: t.code }, t.label)),
      );
      const at = h(
        'select',
        { class: 'select', 'aria-label': 'Which moment' },
        h('option', { value: '' }, 'The newest thing that happened'),
        latest.map((i) => h('option', { value: i.id }, `${fmt.time(i.at)}: ${i.plain}`)),
      );
      mount(
        markForm,
        card({
          title: 'Mark a moment',
          subtitle:
            'A mark points at something that happened, so a reviewer or the next invigilator can go straight to it.',
          body: h(
            'div',
            { class: 'stack stack-3' },
            h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'Label'), label),
            h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'Which moment'), at),
            h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'Note'), note),
            h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'Tag'), tagSel),
            button({
              label: 'Mark it',
              variant: 'primary',
              icon: 'bookmark',
              onClick: async () => {
                try {
                  const r = await api.post(`${D}/sessions/${sid}/moments`, {
                    label: label.value,
                    note: note.value || undefined,
                    tag: tagSel.value || undefined,
                    eventId: at.value || undefined,
                  });
                  toast(r.usedLatestEvent ? 'Marked, pointing at the newest event.' : 'Marked.');
                  label.value = '';
                  note.value = '';
                  marksView.reload();
                } catch (e) {
                  toastError(e);
                }
              },
            }),
          ),
        }),
      );
    })
    .catch(() => {});

  wrap.append(noteForm, notes, markForm, marks);
  return wrap;
}

/* ───────── 224: checklist with reasons ───────── */
export function checklistTab(sid, ctx) {
  const host = h('div', {});
  const log = h('div', {});
  const view = withLoading(
    host,
    () => api.get(`${base(sid)}/checklist`, { signal: ctx.signal }),
    (d) =>
      card({
        title: 'Checklist for this session',
        subtitle: 'It prompts you. It does not stop you ending the session.',
        body: h(
          'ul',
          { class: 'g3-checklist' },
          (d.items || []).map((item) => {
            const box = h('input', {
              type: 'checkbox',
              checked: !!item.done,
              'aria-label': item.text,
              onChange: async () => {
                const on = box.checked;
                try {
                  if (on) await api.post(`${D}/sessions/${sid}/checklist/${item.id}/tick`, {});
                  else {
                    const res = await reasonDialog({
                      title: 'Take this tick back?',
                      intro: `"${item.text}"`,
                      noteLabel: 'Why are you taking it back?',
                      noteHint: 'The next person will read this.',
                      noteRequiredFor: [''],
                      minNote: 10,
                      requireReason: false,
                      confirmLabel: 'Take it back',
                    });
                    if (!res) {
                      box.checked = true;
                      return;
                    }
                    await api.post(`${D}/sessions/${sid}/checklist/${item.id}/untick`, {
                      reason: res.note,
                    });
                  }
                  view.reload();
                  logView.reload();
                } catch (e) {
                  box.checked = !on;
                  toastError(e);
                }
              },
            });
            return h(
              'li',
              { class: 'g3-check-row' },
              h('label', { class: 'checkbox' }, box, h('span', {}, item.text)),
              item.done && item.by
                ? h('span', { class: 'small muted' }, `${item.by}, ${ago(item.at)}`)
                : null,
            );
          }),
        ),
      }),
    { signal: ctx.signal },
  );
  const logView = withLoading(
    log,
    () => api.get(`${D}/sessions/${sid}/checklist-history`, { signal: ctx.signal, quiet: true }),
    (d) =>
      d.items.length
        ? card({
            title: 'Ticks and ticks taken back',
            body: table({
              caption: 'Checklist history',
              dense: true,
              columns: [
                { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) },
                { key: 'text', label: 'Item' },
                {
                  key: 'action',
                  label: 'What',
                  render: (r) =>
                    chip(
                      r.action === 'tick' ? 'ok' : 'warn',
                      r.action === 'tick' ? 'Ticked' : 'Taken back',
                    ),
                },
                { key: 'by', label: 'Who' },
                { key: 'reason', label: 'Reason' },
              ],
              rows: d.items,
            }),
          })
        : null,
    {
      signal: ctx.signal,
      isEmpty: (d) => !d.items.length,
      emptyState: { icon: 'clipboard', title: 'No changes yet' },
    },
  );
  return h('div', { class: 'stack stack-5' }, host, log);
}

/* ───────── 225 and 226: pause, decide and resume ───────── */
export function pauseCard(sid, ctx) {
  const host = h('div', {});
  const view = withLoading(
    host,
    () => api.get(`${base(sid)}/pause`, { signal: ctx.signal, quiet: true }),
    (d) =>
      card({
        title: 'Pause and resume',
        actions: [
          chip({ paused: 'warn', locked: 'bad' }[d.state] || 'neutral', fmt.words(d.state)),
        ],
        body: h(
          'div',
          { class: 'stack' },
          facts([
            ['Times paused', String(d.pauseCount)],
            ['Paused for', d.pausedForMs ? fmt.duration(d.pausedForMs) : '—'],
          ]),
          (d.pending || []).length
            ? h(
                'div',
                { class: 'stack stack-3' },
                h('h4', {}, 'The candidate asked for a pause'),
                d.pending.map((r) => pendingRow(r)),
              )
            : muted(d.why?.decidePause || 'No pause request is waiting.'),
          d.can?.resume
            ? button({
                label: 'Resume the exam…',
                variant: 'primary',
                icon: 'play',
                onClick: () => resume(),
              })
            : muted(d.why?.resume || ''),
        ),
      }),
    { signal: ctx.signal, skeletonLines: 2 },
  );
  poll(() => view.reload(), 10000, { signal: ctx.signal, immediate: false });

  function pendingRow(r) {
    const id = r.id || r.requestId;
    const box = h(
      'div',
      { class: 'stack stack-2 g3-pending' },
      h(
        'div',
        { class: 'cluster between' },
        h('strong', {}, fmt.words(r.kind || 'pause')),
        button({ label: 'Look at it', size: 'sm', onClick: () => guide(id) }),
      ),
    );
    return box;
  }
  async function guide(id) {
    let g;
    try {
      g = await api.get(`${D}/pause-requests/${id}/guide`);
    } catch (e) {
      toastError(e);
      return;
    }
    const advice = {
      approve: ['ok', 'Approving looks reasonable'],
      deny: ['warn', 'Declining looks reasonable'],
      none: ['neutral', 'Already decided'],
    }[g.suggestion];
    const dlg = modal({
      title: `${g.studentRef} asked for a ${g.kind} pause`,
      size: 'lg',
      side: true,
      body: h(
        'div',
        { class: 'stack stack-4' },
        h(
          'blockquote',
          { class: 'g3-preview' },
          g.candidateSaid || 'The candidate gave no reason.',
        ),
        facts([
          ['Waiting', minutesWords(g.waitingMinutes)],
          [
            'Time left in the exam',
            g.session.timeLeftMinutes === null ? '—' : minutesWords(g.session.timeLeftMinutes),
          ],
          [
            'Pauses used',
            `${g.allowance.used}${g.allowance.max !== null ? ` of ${g.allowance.max}` : ''}${g.allowance.counts ? '' : ' (this kind does not count)'}`,
          ],
          [
            'Longest pause allowed',
            g.allowance.maxPauseMinutes ? `${g.allowance.maxPauseMinutes} min` : 'No limit set',
          ],
        ]),
        banner({
          kind: advice[0],
          title: advice[1],
          body: h(
            'div',
            {},
            h(
              'ul',
              {},
              g.because.map((b) => h('li', {}, b)),
            ),
            h('p', { class: 'small' }, g.note),
          ),
        }),
      ),
      actions:
        g.status === 'pending'
          ? [
              button({
                label: 'Decline…',
                onClick: async () => {
                  const res = await reasonDialog({
                    title: 'Decline this pause',
                    intro: 'The candidate reads your reason.',
                    reasons: g.denyReasons.map((x) => ({ value: x.code, label: x.label })),
                    noteRequiredFor: ['other'],
                    minNote: 5,
                    confirmLabel: 'Decline',
                  });
                  if (!res) return;
                  try {
                    await api.post(`${D}/pause-requests/${id}/decide`, {
                      approve: false,
                      quickReason: res.reason,
                      note: res.note || undefined,
                    });
                    toast('Declined.');
                    dlg.close();
                    view.reload();
                  } catch (e) {
                    toastError(e);
                  }
                },
              }),
              button({
                label: 'Approve the pause',
                variant: 'primary',
                onClick: async () => {
                  try {
                    const r = await api.post(`${D}/pause-requests/${id}/decide`, { approve: true });
                    toast(
                      r.overrodeAdvice
                        ? 'Approved. This went against the advice and that is noted.'
                        : 'Pause approved.',
                    );
                    dlg.close();
                    view.reload();
                  } catch (e) {
                    toastError(e);
                  }
                },
              }),
            ]
          : [button({ label: 'Close', onClick: () => dlg.close() })],
    });
  }
  async function resume() {
    let p;
    try {
      p = await api.get(`${D}/sessions/${sid}/resume-preview`);
    } catch (e) {
      toastError(e);
      return;
    }
    if (!p.canResume) {
      toast(p.blockedBecause, { kind: 'warn' });
      return;
    }
    const res = await reasonDialog({
      title: 'Resume the exam?',
      confirmLabel: 'Resume now',
      noteLabel: 'Why is it safe to resume?',
      noteRequiredFor: [''],
      minNote: 5,
      requireReason: false,
      intro: 'The candidate continues from where they stopped.',
      details: h(
        'div',
        { class: 'stack stack-3' },
        facts([
          ['Stopped for', minutesWords(p.pausedMinutes)],
          ['Time added back', `${p.credit.minutes} min`],
          [
            'Time left when they resume',
            p.timeLeftOnResumeMinutes === null ? '—' : minutesWords(p.timeLeftOnResumeMinutes),
          ],
          ['New end time', p.deadline.after ? fmt.dateTime(p.deadline.after) : '—'],
        ]),
        h('p', { class: 'small' }, p.credit.explanation),
        p.overPauseLimit
          ? banner({
              kind: 'warn',
              title: 'Longer than the usual limit',
              body: `The pause limit is ${p.pauseLimitMinutes} minutes. Say why in your reason.`,
            })
          : null,
        p.otherPendingRequests
          ? banner({
              kind: 'info',
              title: `${plural(p.otherPendingRequests, 'other pause request')} waiting`,
            })
          : null,
        h(
          'ul',
          { class: 'small' },
          p.checklist.map((c) => h('li', {}, c)),
        ),
      ),
    });
    if (!res) return;
    try {
      const r = await api.post(`${D}/sessions/${sid}/resume-now`, { reason: res.note });
      toast(`The exam resumed. ${r.creditedMinutes} minutes were added back.`);
      view.reload();
    } catch (e) {
      toastError(e);
    }
  }
  return host;
}

/* ───────── 227 and 228: raise it or hand it up ───────── */
export function actTab(sid, ctx) {
  const wrap = h('div', { class: 'stack stack-5' });
  const incident = h('div', {});
  const escalate = h('div', {});
  let picked = [];
  let items = [];
  const draftArea = h('textarea', {
    class: 'textarea',
    rows: 8,
    maxlength: 1500,
    'aria-label': 'Incident summary',
  });
  const draftNote = h(
    'p',
    { class: 'small muted' },
    'Choose moments in the timeline above, then press "Draft a summary".',
  );
  const timelineHost = timelineTab(sid, ctx, {
    onPick: (ids, rows) => {
      picked = ids;
      items = rows;
      draftNote.textContent = ids.length
        ? `${plural(ids.length, 'moment')} chosen.`
        : 'Choose moments in the timeline above, then press "Draft a summary".';
    },
  });

  const split = () => ({
    eventIds: picked.filter((id) => items.find((i) => i.id === id)?.category === 'event'),
    alertIds: picked.filter((id) => items.find((i) => i.id === id)?.category === 'alert'),
  });
  mount(
    incident,
    card({
      title: 'Open an incident from moments you chose',
      subtitle:
        'An incident asks a reviewer to look after the exam. Say what happened. A reviewer decides what it means.',
      body: h(
        'div',
        { class: 'stack stack-4' },
        timelineHost,
        draftNote,
        h(
          'div',
          { class: 'cluster' },
          button({
            label: 'Draft a summary',
            icon: 'edit',
            onClick: async () => {
              try {
                const d = await api.post(`${D}/sessions/${sid}/incident-draft`, split());
                draftArea.value = d.summary;
                toast(
                  `${d.linked.events} events and ${d.linked.alerts} alerts linked. Add what you saw.`,
                );
                draftArea.focus();
              } catch (e) {
                toastError(e);
              }
            },
          }),
        ),
        draftArea,
        button({
          label: 'Open the incident',
          variant: 'primary',
          icon: 'flag',
          onClick: async () => {
            const ok = await confirmDialog({
              title: 'Open an incident?',
              consequence:
                'A reviewer will look at the moments you linked. The candidate is not told until a reviewer decides to ask for their account.',
              confirmLabel: 'Open the incident',
            });
            if (!ok) return;
            try {
              const r = await api.post(`${D}/sessions/${sid}/incident-from-moment`, {
                ...split(),
                summary: draftArea.value,
              });
              toast(`Incident ${r.caseNo || ''} opened.`);
              draftArea.value = '';
              if (r.incidentId) location.hash = `#/desk/incident/${r.incidentId}/triage`;
            } catch (e) {
              toastError(e);
            }
          },
        }),
      ),
    }),
  );

  api
    .get(`${D}/escalation-categories`, { signal: ctx.signal, quiet: true })
    .then((c) => {
      let cat = '';
      let severity = 'normal';
      const hint = h(
        'p',
        { class: 'small muted', role: 'status' },
        'Pick the closest reason. It decides who is asked first.',
      );
      const reason = h('textarea', {
        class: 'textarea',
        rows: 4,
        maxlength: 500,
        'aria-label': 'Why are you handing this up?',
      });
      const sel = h(
        'select',
        {
          class: 'select',
          'aria-label': 'What is it about?',
          onChange: (e) => {
            cat = e.target.value;
            const x = c.items.find((i) => i.code === cat);
            hint.textContent = x
              ? `${x.hint} This goes to ${x.to === 'exam_officer' ? 'the exam officer' : 'your supervisor'}.`
              : 'Pick the closest reason.';
          },
        },
        h('option', { value: '' }, 'What is it about?'),
        c.items.map((i) => h('option', { value: i.code }, i.label)),
      );
      const sev = h(
        'select',
        {
          class: 'select',
          'aria-label': 'How urgent',
          onChange: (e) => {
            severity = e.target.value;
          },
        },
        h('option', { value: 'normal' }, 'Normal'),
        h('option', { value: 'urgent' }, 'Urgent: they should drop what they are doing'),
      );
      mount(
        escalate,
        card({
          title: 'Hand this up',
          subtitle:
            'Hand it up when you need someone with more authority, not when you are unsure what you saw.',
          body: h(
            'div',
            { class: 'stack stack-3' },
            h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'About'), sel, hint),
            h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'Urgency'), sev),
            h(
              'div',
              { class: 'field' },
              h('label', { class: 'field-label' }, 'Why are you handing this up?'),
              reason,
            ),
            button({
              label: 'Hand it up',
              variant: 'primary',
              icon: 'arrow-up',
              onClick: async () => {
                if (!cat) {
                  toast('Choose what it is about first.', { kind: 'warn' });
                  return;
                }
                try {
                  const r = await api.post(`${D}/sessions/${sid}/escalate`, {
                    category: cat,
                    reason: reason.value,
                    severity,
                  });
                  toast(
                    r.duplicate
                      ? 'It was already handed up. Nothing was sent twice.'
                      : `Handed up to ${r.routedTo === 'exam_officer' ? 'the exam officer' : 'your supervisor'}.`,
                  );
                  reason.value = '';
                } catch (e) {
                  toastError(e);
                }
              },
            }),
          ),
        }),
      );
    })
    .catch(() => {});
  wrap.append(escalate, incident);
  return wrap;
}
