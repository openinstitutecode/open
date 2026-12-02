// MEASUR Proctoring frontend, Batch G3: the end of the exam day.
// FE-DSK-261 finding options explained, 262 finding pre-check, 263 candidate explanations before a finding,
// 264 sign-off, 265 exam timeline, 266 break cover plan, 267 broadcast to every candidate, 268 practice scenarios, 269 desk report.
import { h, route, api, fmt, mount, poll, parseHash, download } from './g1-core.js';
import {
  pageHead,
  card,
  chip,
  button,
  banner,
  empty,
  tabs,
  table,
  stat,
  tag,
  toast,
  toastError,
  progress,
  confirmDialog,
  segmented,
  barChart,
  heatStrip,
  promptDialog,
  icon,
} from './g1-ui.js';
import {
  D,
  SUP,
  sessionHref,
  examPicker,
  plural,
  ago,
  minutesWords,
  muted,
  facts,
  checkList,
  reasonDialog,
  countConfirm,
  severityChip,
  withLoading,
} from './g3-kit.js';

const examFromHash = () => parseHash().query.exam || null;

/* ───────── FE-DSK-261, 262 and 263: recording a finding ───────── */
route('/desk/incident/:iid/finding', {
  title: 'Record a finding',
  roles: ['exam_officer', 'supervisor'],
  code: 'FE-DSK-261',
  replaces: true,
  sample: { path: '/desk/incident/$INCIDENT_ID/finding' },
  render(ctx) {
    const iid = ctx.params.iid;
    const explHost = h('div', {});
    const optionsHost = h('div', {});
    const checkHost = h('div', {});
    let chosen = '';
    let rationale = '';
    let options = [];

    withLoading(
      explHost,
      () => api.get(`${SUP}/incidents/${iid}/explanations`, { signal: ctx.signal }),
      (d) =>
        card({
          title: 'What the candidate has said',
          subtitle: `Case ${d.caseNo}. Read this before you decide.`,
          actions: [
            d.readyToDecide ? chip('ok', 'Ready to decide') : chip('warn', 'Not ready to decide'),
          ],
          body: h(
            'div',
            { class: 'stack stack-4' },
            d.notReadyBecause.length
              ? banner({
                  kind: 'warn',
                  title: 'Wait before deciding',
                  body: h(
                    'ul',
                    {},
                    d.notReadyBecause.map((x) => h('li', {}, x)),
                  ),
                })
              : null,
            d.explanation
              ? h(
                  'blockquote',
                  { class: 'g3-preview' },
                  d.explanation.text || d.explanation.body || 'The candidate sent an explanation.',
                )
              : muted(
                  d.windowOpen
                    ? 'No explanation yet. The candidate can still send one.'
                    : 'The window closed and no explanation was sent.',
                ),
            d.attachments.length
              ? h(
                  'div',
                  {},
                  h('h4', {}, 'Attachments'),
                  h(
                    'ul',
                    { class: 'small' },
                    d.attachments.map((a) => h('li', {}, `${a.name} (${fmt.bytes(a.sizeBytes)})`)),
                  ),
                )
              : null,
            d.extensions.length
              ? h(
                  'div',
                  {},
                  h('h4', {}, 'Requests for more time'),
                  h(
                    'ul',
                    { class: 'small' },
                    d.extensions.map((e) =>
                      h(
                        'li',
                        {},
                        `${e.days} day${e.days === 1 ? '' : 's'}: ${fmt.words(e.status)}. ${e.reason}`,
                      ),
                    ),
                  ),
                )
              : null,
            d.caseRestsOn.length
              ? h(
                  'div',
                  {},
                  h('h4', {}, 'What the case rests on'),
                  h(
                    'ul',
                    { class: 'small' },
                    d.caseRestsOn.map((e) => h('li', {}, `${fmt.time(e.at)}: ${e.words}`)),
                  ),
                )
              : null,
          ),
        }),
      { signal: ctx.signal },
    );

    const rationaleBox = h('textarea', {
      class: 'textarea',
      rows: 6,
      maxlength: 2000,
      'aria-label': 'Your reasons',
      onInput: (e) => {
        rationale = e.target.value;
      },
    });
    const countNote = h('p', { class: 'small muted', role: 'status' }, 'At least 30 characters.');
    rationaleBox.addEventListener('input', () => {
      countNote.textContent = `${rationale.trim().length} characters. At least 30 are needed.`;
    });

    function paintOptions() {
      mount(
        optionsHost,
        card({
          title: 'Choose a finding',
          subtitle:
            'Each one says what it means and what happens next. Nothing is saved until you press Record.',
          body: h(
            'div',
            { class: 'stack stack-3', role: 'radiogroup', 'aria-label': 'Finding' },
            options.map((o) =>
              h(
                'label',
                {
                  class: [
                    'radio',
                    'check-card',
                    'g3-finding',
                    chosen === o.value ? 'g3-finding-on' : '',
                  ],
                },
                h('input', {
                  type: 'radio',
                  'aria-label': o.label,
                  name: 'finding',
                  value: o.value,
                  checked: chosen === o.value,
                  onChange: () => {
                    chosen = o.value;
                    mount(checkHost);
                    paintOptions();
                  },
                }),
                h(
                  'span',
                  { class: 'stack stack-2' },
                  h('strong', {}, o.label),
                  h('span', {}, o.means),
                  h('span', { class: 'small' }, h('em', {}, 'What happens next: '), o.consequence),
                  h('span', { class: 'small muted' }, h('em', {}, 'Not for: '), o.notFor),
                  chosen === o.value
                    ? h(
                        'span',
                        { class: 'small' },
                        h('strong', {}, 'This needs: '),
                        o.needs.join('; '),
                      )
                    : null,
                  o.canRecordNow === false
                    ? h(
                        'span',
                        { class: 'small' },
                        chip(
                          'warn',
                          `Cannot be recorded yet: ${o.blockers[0] || 'a requirement is not met'}`,
                        ),
                      )
                    : null,
                ),
              ),
            ),
          ),
        }),
      );
    }
    api
      .get(`${SUP}/finding-options`, { query: { incidentId: iid }, signal: ctx.signal })
      .then((d) => {
        options = d.items;
        paintOptions();
      })
      .catch((e) =>
        mount(
          optionsHost,
          banner({ kind: 'bad', title: 'The options did not load', body: e.message }),
        ),
      );

    async function runCheck() {
      if (!chosen) {
        toast('Choose a finding first.', { kind: 'warn' });
        return null;
      }
      try {
        const r = await api.post(`${SUP}/incidents/${iid}/finding-precheck`, {
          finding: chosen,
          rationale,
        });
        mount(
          checkHost,
          card({
            title: r.ok ? 'Ready to record' : 'Not ready to record',
            tone: r.ok ? undefined : 'bad',
            body: h(
              'div',
              { class: 'stack stack-3' },
              checkList(
                r.checks.map((c) => ({
                  state: c.ok ? 'ok' : c.soft ? 'waiting' : 'problem',
                  label: c.key.replace(/_/g, ' '),
                  detail: c.detail,
                })),
              ),
              r.softWarnings.length
                ? banner({
                    kind: 'info',
                    title: 'Worth knowing',
                    body: h(
                      'ul',
                      {},
                      r.softWarnings.map((w) => h('li', {}, w)),
                    ),
                  })
                : null,
            ),
          }),
        );
        return r;
      } catch (e) {
        toastError(e);
        return null;
      }
    }

    const actions = h(
      'div',
      { class: 'cluster' },
      button({ label: 'Check before I record', icon: 'check-square', onClick: () => runCheck() }),
      button({
        label: 'Record the finding…',
        variant: 'primary',
        onClick: async () => {
          const r = await runCheck();
          if (!r || !r.ok) return;
          const o = options.find((x) => x.value === chosen);
          const ok = await confirmDialog({
            title: `Record "${o.label}"?`,
            consequence: `${o.consequence} This cannot be taken back; it can only be reopened by the examinations office.`,
            confirmLabel: 'Record the finding',
          });
          if (!ok) return;
          try {
            const out = await api.post(`${SUP}/incidents/${iid}/finding-record`, {
              finding: chosen,
              rationale,
            });
            if (out.recorded) {
              toast('Finding recorded.');
              location.hash = '#/desk/escalations';
            } else toast('It could not be recorded. Check the list above.', { kind: 'warn' });
          } catch (e) {
            toastError(e);
          }
        },
      }),
    );
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Record a finding',
        lede: "You decide, with the candidate's account in front of you. Indicators and scores are not findings.",
      }),
      explHost,
      optionsHost,
      card({
        title: 'Your reasons',
        body: h('div', { class: 'stack stack-3' }, rationaleBox, countNote),
      }),
      checkHost,
      actions,
    );
  },
});

/* ───────── FE-DSK-264 sign-off ───────── */
route('/desk/signoff', {
  title: 'End-of-exam sign-off',
  roles: ['supervisor'],
  code: 'FE-DSK-264',
  nav: { group: 'Oversight', label: 'Sign-off', icon: 'check-square', order: 6, groupOrder: 3 },
  render(ctx) {
    const host = h('div', {});
    let view;
    const picker = examPicker({
      value: examFromHash(),
      signal: ctx.signal,
      onChange: () => view?.reload(),
    });
    view = withLoading(
      host,
      async () => {
        await picker.ready;
        if (!picker.value()) return null;
        return api.get(`${SUP}/exams/${picker.value()}/signoff`, {
          signal: ctx.signal,
          quiet: true,
        });
      },
      (d) => {
        if (!d) return empty({ icon: 'calendar', title: 'No exam chosen' });
        const waive = {};
        const rows = d.checks.map((c) => {
          const box =
            c.ok || !c.waivable
              ? null
              : h('input', {
                  class: 'input',
                  type: 'text',
                  maxlength: 200,
                  'aria-label': `Reason for leaving this open: ${c.label}`,
                  placeholder: 'Why can this stay open? (15+ characters)',
                  onInput: (e) => {
                    waive[c.key] = e.target.value;
                  },
                });
          return h(
            'li',
            { class: ['g3-check', `g3-check-${c.ok ? 'ok' : c.waivable ? 'warn' : 'bad'}`] },
            h(
              'span',
              { class: 'g3-check-icon' },
              icon(c.ok ? 'check-circle' : 'alert-circle', { size: 20 }),
            ),
            h(
              'div',
              { class: 'stack stack-2' },
              h('strong', {}, c.label),
              h(
                'p',
                { class: 'small' },
                c.ok
                  ? 'Done.'
                  : `${c.outstanding} outstanding.${c.waivable ? ' This one can be signed off with a reason.' : ' This must be cleared first.'}`,
              ),
              box,
            ),
          );
        });
        if (d.signedOff) {
          return banner({
            kind: 'ok',
            title: `Signed off by ${d.signedOff.by}`,
            body: `${fmt.dateTime(d.signedOff.at)}${d.signedOff.note ? `. ${d.signedOff.note}` : ''}${d.signedOff.waived.length ? `. Left open with a reason: ${d.signedOff.waived.map((w) => fmt.words(w.key)).join(', ')}.` : ''}`,
          });
        }
        const note = h('textarea', {
          class: 'textarea',
          rows: 3,
          maxlength: 500,
          'aria-label': 'A note for the record (optional)',
        });
        return h(
          'div',
          { class: 'stack stack-4' },
          d.blockedBy.length
            ? banner({
                kind: 'bad',
                title: 'You cannot sign off yet',
                body: d.blockedBy.join('. '),
              })
            : banner({
                kind: 'ok',
                title: 'Nothing blocks the sign-off',
                body: d.needsWaiver.length
                  ? 'Some items are open. Give a reason for each.'
                  : 'Everything is done.',
              }),
          card({ title: 'Checks', body: h('ul', { class: 'g3-checks' }, rows) }),
          card({ title: 'A note for the record (optional)', body: note }),
          button({
            label: 'Sign off this exam…',
            variant: 'primary',
            icon: 'award',
            disabled: !d.canSign,
            onClick: async () => {
              const ok = await confirmDialog({
                title: 'Sign off this exam?',
                consequence:
                  'It records that you saw the desk records and found them complete. It does not close any session or case.',
                confirmLabel: 'Sign off',
              });
              if (!ok) return;
              try {
                await api.post(`${SUP}/exams/${picker.value()}/signoff`, {
                  note: note.value || undefined,
                  waive,
                });
                toast('Signed off.');
                view.reload();
              } catch (e) {
                toastError(e);
              }
            },
          }),
        );
      },
      { signal: ctx.signal },
    );
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'End-of-exam sign-off',
        lede: 'Check the desk is clear, then sign.',
        actions: picker.el,
      }),
      host,
    );
  },
});

/* ───────── FE-DSK-265 exam timeline ───────── */
route('/desk/exam-timeline', {
  title: 'Exam day timeline',
  roles: ['supervisor'],
  code: 'FE-DSK-265',
  nav: { group: 'Oversight', label: 'Exam timeline', icon: 'activity', order: 7, groupOrder: 3 },
  render(ctx) {
    let bucket = 10;
    const host = h('div', {});
    let view;
    const picker = examPicker({
      value: examFromHash(),
      signal: ctx.signal,
      onChange: () => view?.reload(),
    });
    view = withLoading(
      host,
      async () => {
        await picker.ready;
        if (!picker.value()) return null;
        return api.get(`${SUP}/exams/${picker.value()}/timeline`, {
          query: { bucket },
          signal: ctx.signal,
          quiet: true,
        });
      },
      (d) => {
        if (!d) return empty({ icon: 'calendar', title: 'No exam chosen' });
        const series = [
          ['started', 'Candidates starting'],
          ['alerts', 'Alerts raised'],
          ['drops', 'Connection drops'],
          ['messages', 'Messages sent'],
          ['escalations', 'Escalations'],
          ['interruptions', 'Interruptions'],
          ['submitted', 'Candidates finishing'],
        ];
        return h(
          'div',
          { class: 'stack stack-4' },
          h(
            'p',
            { class: 'small muted' },
            `${plural(d.sessions, 'session')} across ${minutesWords(d.spanMinutes)}, in ${d.bucketMinutes}-minute blocks. Darker means more.`,
          ),
          d.marks.length
            ? card({
                title: 'Group events',
                body: h(
                  'ul',
                  { class: 'g3-name-list' },
                  d.marks.map((m) =>
                    h(
                      'li',
                      {},
                      `${fmt.time(m.at)}: ${m.label}${m.endedAt ? ` (ended ${fmt.time(m.endedAt)})` : ' (still open)'}`,
                    ),
                  ),
                ),
              })
            : null,
          ...series.map(([key, label]) => {
            const values = d.buckets.map((b) => b[key]);
            const total = values.reduce((a, b) => a + b, 0);
            const peak = d.peaks[key];
            return card({
              title: label,
              actions: [chip('neutral', String(total))],
              body: total
                ? h(
                    'div',
                    { class: 'stack stack-2' },
                    heatStrip({ values, label: `${label} over the exam day` }),
                    peak
                      ? h(
                          'p',
                          { class: 'small muted' },
                          `Busiest block: ${fmt.time(peak.from)} (${peak[key]}).`,
                        )
                      : null,
                  )
                : muted('None.'),
            });
          }),
        );
      },
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 30000, { signal: ctx.signal, immediate: false });
    const size = segmented({
      label: 'Block size',
      value: '10',
      options: [
        { value: '5', label: '5 min' },
        { value: '10', label: '10 min' },
        { value: '15', label: '15 min' },
        { value: '30', label: '30 min' },
      ],
      onChange: (v) => {
        bucket = Number(v);
        view.reload();
      },
    });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Exam day timeline',
        lede: 'What happened, and when, across the whole exam.',
        actions: [picker.el, size],
      }),
      host,
    );
  },
});

/* ───────── FE-DSK-266 break cover plan ───────── */
route('/desk/cover-plan', {
  title: 'Break cover',
  roles: ['supervisor'],
  code: 'FE-DSK-266',
  nav: { group: 'Oversight', label: 'Break cover', icon: 'calendar', order: 8, groupOrder: 3 },
  render(ctx) {
    const host = h('div', {});
    let view;
    const picker = examPicker({
      value: examFromHash(),
      signal: ctx.signal,
      onChange: () => view?.reload(),
    });
    view = withLoading(
      host,
      async () => {
        await picker.ready;
        if (!picker.value()) return null;
        return api.get(`${SUP}/exams/${picker.value()}/cover`, { signal: ctx.signal, quiet: true });
      },
      (d) => {
        if (!d) return empty({ icon: 'calendar', title: 'No exam chosen' });
        const who = d.team.map((t) => t.invigilator);
        const person = (label, onSet, initial = '') =>
          h(
            'label',
            { class: 'field' },
            h('span', { class: 'field-label' }, label),
            h(
              'select',
              { class: 'select', 'aria-label': label, onChange: (e) => onSet(e.target.value) },
              h('option', { value: '' }, label === 'Covered by' ? 'Nobody yet' : 'Choose…'),
              who.map((u) => h('option', { value: u, selected: u === initial }, u)),
            ),
          );
        const f = { invigilator: '', coverBy: '', startsAt: '', minutes: '15' };
        const addForm = card({
          title: 'Plan a break',
          subtitle: `A break is 5 to ${d.maxBreakMinutes} minutes. The person covering watches both sets of sessions meanwhile.`,
          body: h(
            'div',
            { class: 'stack stack-3' },
            h(
              'div',
              { class: 'cluster' },
              person('Who is going', (v) => {
                f.invigilator = v;
              }),
              person('Covered by', (v) => {
                f.coverBy = v;
              }),
            ),
            h(
              'div',
              { class: 'cluster' },
              h(
                'label',
                { class: 'field' },
                h('span', { class: 'field-label' }, 'Starts at'),
                h('input', {
                  class: 'input',
                  type: 'datetime-local',
                  'aria-label': 'Break start',
                  onChange: (e) => {
                    f.startsAt = e.target.value ? new Date(e.target.value).toISOString() : '';
                  },
                }),
              ),
              h(
                'label',
                { class: 'field' },
                h('span', { class: 'field-label' }, 'Minutes'),
                h('input', {
                  class: 'input g3-minutes',
                  type: 'number',
                  min: 5,
                  max: d.maxBreakMinutes,
                  value: f.minutes,
                  'aria-label': 'Break length in minutes',
                  onChange: (e) => {
                    f.minutes = e.target.value;
                  },
                }),
              ),
            ),
            button({
              label: 'Add the break',
              variant: 'primary',
              icon: 'plus',
              onClick: async () => {
                try {
                  const added = await api.post(`${SUP}/exams/${picker.value()}/cover`, {
                    invigilator: f.invigilator,
                    startsAt: f.startsAt,
                    minutes: Number(f.minutes),
                    coverBy: f.coverBy || null,
                  });
                  toast(
                    added.warnings?.length ? `Break added. ${added.warnings[0]}` : 'Break added.',
                    { kind: added.warnings?.length ? 'warn' : 'ok' },
                  );
                  view.reload();
                } catch (e) {
                  toastError(e);
                }
              },
            }),
          ),
        });
        return h(
          'div',
          { class: 'stack stack-4' },
          d.uncovered.length
            ? banner({
                kind: 'warn',
                title: `${plural(d.uncovered.length, 'break')} with nobody covering`,
                body: 'Choose who covers each one before it starts.',
              })
            : null,
          d.happeningNow.length
            ? banner({
                kind: 'info',
                title: 'Happening now',
                body: d.happeningNow
                  .map(
                    (s) =>
                      `${s.invigilator} until ${fmt.time(s.endsAt)}${s.coverBy ? `, covered by ${s.coverBy}` : ''}`,
                  )
                  .join('; '),
              })
            : null,
          addForm,
          table({
            caption: 'Planned breaks',
            columns: [
              {
                key: 'startsAt',
                label: 'Starts',
                num: true,
                sort: true,
                render: (r) => fmt.dateTime(r.startsAt),
              },
              { key: 'minutes', label: 'Length', num: true, render: (r) => `${r.minutes} min` },
              { key: 'invigilator', label: 'Going' },
              {
                key: 'coverBy',
                label: 'Covered by',
                render: (r) => r.coverBy || chip('warn', 'Nobody'),
              },
              { key: 'status', label: 'Status', render: (r) => tag(fmt.words(r.status)) },
              {
                key: 'act',
                label: '',
                render: (r) =>
                  h(
                    'div',
                    { class: 'cluster cluster-2' },
                    r.coverBy
                      ? null
                      : button({
                          label: 'Choose cover…',
                          size: 'sm',
                          onClick: () => chooseCover(r, who),
                        }),
                    r.status !== 'taken'
                      ? button({
                          label: 'Cancel',
                          size: 'sm',
                          variant: 'tertiary',
                          onClick: async () => {
                            try {
                              await api.post(`${D}/cover/${r.id}/status`, { status: 'cancelled' });
                              view.reload();
                            } catch (e) {
                              toastError(e);
                            }
                          },
                        })
                      : null,
                  ),
              },
            ],
            rows: d.slots,
            empty: {
              icon: 'calendar',
              title: 'No breaks planned',
              message: 'Plan breaks so the desk is never left without someone watching.',
            },
          }),
        );
      },
      { signal: ctx.signal },
    );
    async function chooseCover(slot, who) {
      const res = await reasonDialog({
        title: 'Who covers this break?',
        reasons: who.filter((u) => u !== slot.invigilator).map((u) => ({ value: u, label: u })),
        reasonLabel: 'Covered by',
        confirmLabel: 'Assign cover',
      });
      if (!res) return;
      try {
        await api.post(`${SUP}/cover/${slot.id}/assign`, { coverBy: res.reason });
        toast('Cover assigned.');
        view.reload();
      } catch (e) {
        toastError(e);
      }
    }
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Break cover',
        lede: 'Plan who is away and who watches their sessions.',
        actions: picker.el,
      }),
      host,
    );
  },
});

/* ───────── FE-DSK-267 broadcast ───────── */
route('/desk/broadcast', {
  title: 'Message everyone',
  roles: ['supervisor'],
  code: 'FE-DSK-267',
  nav: { group: 'Oversight', label: 'Message everyone', icon: 'send', order: 9, groupOrder: 3 },
  render(ctx) {
    let subject = '';
    let body = '';
    let templates = [];
    const formHost = h('div', {});
    const historyHost = h('div', {});
    let history;
    const picker = examPicker({
      value: examFromHash(),
      signal: ctx.signal,
      onChange: () => history?.reload(),
    });
    const subjectBox = h('input', {
      class: 'input',
      type: 'text',
      maxlength: 80,
      'aria-label': 'Subject',
      onInput: (e) => {
        subject = e.target.value;
      },
    });
    const bodyBox = h('textarea', {
      class: 'textarea',
      rows: 5,
      maxlength: 600,
      'aria-label': 'Message',
      onInput: (e) => {
        body = e.target.value;
      },
    });

    api.get(`${SUP}/broadcast-templates`, { signal: ctx.signal, quiet: true }).then((d) => {
      templates = d.items;
      mount(
        formHost,
        card({
          title: 'Write to every candidate who is sitting this exam',
          subtitle:
            'Each candidate gets it in their own message inbox and a notice. Keep it calm and factual. Never accuse or hint at misconduct here.',
          body: h(
            'div',
            { class: 'stack stack-3' },
            h(
              'div',
              { class: 'cluster', role: 'group', 'aria-label': 'Ready-made messages' },
              templates.map((t) =>
                button({
                  label: t.subject,
                  size: 'sm',
                  onClick: () => {
                    subjectBox.value = t.subject;
                    bodyBox.value = t.body;
                    subject = t.subject;
                    body = t.body;
                  },
                }),
              ),
            ),
            h(
              'div',
              { class: 'field' },
              h('label', { class: 'field-label' }, 'Subject'),
              subjectBox,
            ),
            h('div', { class: 'field' }, h('label', { class: 'field-label' }, 'Message'), bodyBox),
            button({
              label: 'See who it will reach…',
              variant: 'primary',
              icon: 'eye',
              onClick: send,
            }),
          ),
        }),
      );
    });

    async function send() {
      const examId = picker.value();
      if (!examId) {
        toast('Choose an exam first.', { kind: 'warn' });
        return;
      }
      let pre;
      try {
        pre = await api.post(`${SUP}/exams/${examId}/broadcast-preview`, { subject, body });
      } catch (e) {
        toastError(e);
        return;
      }
      if (!pre.ok) {
        toast(pre.problems[0], { kind: 'warn' });
        return;
      }
      const ok = await countConfirm({
        title: 'Send this to every candidate?',
        consequence: `They will see: "${pre.subject}: ${pre.message}". It cannot be recalled. ${pre.sentThisHour} broadcasts went out in the last hour (the limit is ${pre.limitPerHour}).`,
        count: pre.recipients,
        confirmLabel: 'Send it',
      });
      if (!ok) return;
      try {
        const r = await api.post(`${SUP}/exams/${examId}/broadcast`, {
          subject,
          body,
          expected: pre.recipients,
        });
        toast(
          `Sent to ${plural(r.delivered, 'candidate')}${r.failed.length ? `. ${r.failed.length} could not be reached.` : '.'}`,
          { kind: r.failed.length ? 'warn' : 'ok' },
        );
        subjectBox.value = '';
        bodyBox.value = '';
        subject = '';
        body = '';
        history.reload();
      } catch (e) {
        toastError(e);
      }
    }

    history = withLoading(
      historyHost,
      async () => {
        await picker.ready;
        if (!picker.value()) return { items: [] };
        return api.get(`${SUP}/exams/${picker.value()}/broadcasts`, {
          signal: ctx.signal,
          quiet: true,
        });
      },
      (d) =>
        d.items.length
          ? table({
              caption: 'Messages already sent to everyone',
              dense: true,
              columns: [
                { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) },
                { key: 'by', label: 'Who' },
                { key: 'subject', label: 'Subject' },
                { key: 'delivered', label: 'Reached', num: true },
                { key: 'read', label: 'Read', num: true },
              ],
              rows: d.items,
            })
          : muted('Nothing has been sent to everyone for this exam.'),
      { signal: ctx.signal },
    );
    poll(() => history.reload(), 15000, { signal: ctx.signal, immediate: false });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Message everyone',
        lede: 'For something that affects everyone at once, such as a platform problem.',
        actions: picker.el,
      }),
      formHost,
      card({ title: 'Already sent', body: historyHost }),
    );
  },
});

/* ───────── FE-DSK-268 practice scenarios ───────── */
route('/desk/scenarios', {
  title: 'Practice scenarios',
  roles: ['supervisor'],
  code: 'FE-DSK-268',
  nav: { group: 'Oversight', label: 'Practice', icon: 'life-buoy', order: 10, groupOrder: 3 },
  render(ctx) {
    const host = h('div', {});
    const stage = h('div', {});
    const list = withLoading(
      host,
      async () => ({
        list: await api.get(`${SUP}/scenarios`, { signal: ctx.signal }),
        mine: await api
          .get(`${SUP}/scenarios/mine`, { signal: ctx.signal, quiet: true })
          .catch(() => ({ items: [] })),
      }),
      (d) =>
        h(
          'div',
          { class: 'stack stack-4' },
          banner({
            kind: 'info',
            title: 'Practice only',
            body: 'These scenarios were written by the developers and have not been checked by an experienced supervisor. Marks are private to you and are never used to judge anyone.',
          }),
          h(
            'div',
            { class: 'grid grid-auto' },
            d.list.items.map((s) => {
              const best = d.mine.items
                .filter((m) => m.key === s.key)
                .reduce((m, x) => Math.max(m, x.score), -1);
              return card({
                title: s.title,
                subtitle: `${s.steps} decisions`,
                actions: [best >= 0 ? chip('info', `Best ${best} of ${s.maxScore}`) : null],
                body: button({
                  label: best >= 0 ? 'Try again' : 'Start',
                  variant: 'primary',
                  onClick: () => play(s.key),
                }),
              });
            }),
          ),
        ),
      { signal: ctx.signal },
    );
    async function play(key) {
      let sc;
      try {
        sc = await api.get(`${SUP}/scenarios/${key}`);
      } catch (e) {
        toastError(e);
        return;
      }
      const answers = {};
      const result = h('div', {});
      mount(
        stage,
        card({
          title: sc.title,
          body: h(
            'div',
            { class: 'stack stack-4' },
            h('p', { class: 'lede' }, sc.situation),
            sc.steps.map((st) =>
              h(
                'fieldset',
                { class: 'field g3-step' },
                h('legend', { class: 'field-label' }, st.prompt),
                st.options.map((o) =>
                  h(
                    'label',
                    { class: 'radio check-card' },
                    h('input', {
                      type: 'radio',
                      'aria-label': o.text,
                      name: `${key}-${st.id}`,
                      onChange: () => {
                        answers[st.id] = o.id;
                      },
                    }),
                    h('span', {}, o.text),
                  ),
                ),
              ),
            ),
            button({
              label: 'See how I did',
              variant: 'primary',
              onClick: async () => {
                try {
                  const r = await api.post(`${SUP}/scenarios/${key}`, { answers });
                  mount(
                    result,
                    card({
                      title: `You scored ${r.score} of ${r.maxScore}`,
                      subtitle: r.note,
                      body: h(
                        'div',
                        { class: 'stack stack-3' },
                        r.feedback.map((f) =>
                          h(
                            'div',
                            { class: 'stack stack-2 g3-feedback' },
                            h('strong', {}, f.prompt),
                            h('p', {}, `You chose: ${f.chose}`),
                            h('p', { class: 'small' }, f.why),
                            f.better
                              ? banner({
                                  kind: 'info',
                                  title: 'A better choice',
                                  body: `${f.better.text} ${f.better.why}`,
                                })
                              : null,
                          ),
                        ),
                      ),
                    }),
                  );
                  list.reload();
                } catch (e) {
                  toastError(e);
                }
              },
            }),
            result,
          ),
        }),
      );
      stage.scrollIntoView?.({ behavior: 'smooth' });
    }
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Practice scenarios',
        lede: 'Think through a hard moment before you meet it.',
      }),
      host,
      stage,
    );
  },
});

/* ───────── FE-DSK-269 desk report ───────── */
route('/desk/report', {
  title: 'Desk report',
  roles: ['supervisor'],
  code: 'FE-DSK-269',
  nav: { group: 'Oversight', label: 'Desk report', icon: 'file', order: 11, groupOrder: 3 },
  render(ctx) {
    const host = h('div', {});
    let view;
    const picker = examPicker({
      value: examFromHash(),
      signal: ctx.signal,
      onChange: () => view?.reload(),
    });
    view = withLoading(
      host,
      async () => {
        await picker.ready;
        if (!picker.value()) return null;
        return api.get(`${SUP}/exams/${picker.value()}/report`, {
          signal: ctx.signal,
          quiet: true,
        });
      },
      (d) => {
        if (!d) return empty({ icon: 'calendar', title: 'No exam chosen' });
        const n = d.numbers;
        const filed = d.filed;
        const notes = h(
          'textarea',
          {
            class: 'textarea',
            rows: 6,
            maxlength: 4000,
            'aria-label': 'Supervisor notes',
            disabled: !!filed,
          },
          '',
        );
        notes.value = (filed || d.draft)?.notes || '';
        const row = (label, value) => [label, String(value ?? '—')];
        return h(
          'div',
          { class: 'stack stack-4' },
          filed
            ? banner({
                kind: 'ok',
                title: `Filed by ${filed.by}`,
                body: fmt.dateTime(filed.filedAt),
              })
            : d.draft
              ? banner({
                  kind: 'info',
                  title: 'A draft is saved',
                  body: `Last saved by ${d.draft.by}. The numbers below are counted again each time you open this page.`,
                })
              : null,
          h(
            'div',
            { class: 'grid grid-auto' },
            stat({ label: 'Enrolled', value: n.candidates.enrolled }),
            stat({ label: 'Sat the exam', value: n.candidates.sat }),
            stat({ label: 'Did not start', value: n.candidates.didNotStart }),
            stat({
              label: 'Alerts raised',
              value: n.alerts.total,
              hint: n.alerts.stillOpen ? `${n.alerts.stillOpen} still open` : undefined,
            }),
            stat({
              label: 'Interruptions',
              value: n.interruptions.total,
              hint: `${n.interruptions.totalMinutes} min in all`,
            }),
            stat({
              label: 'Escalations',
              value: n.escalations.total,
              hint:
                n.escalations.medianResolveMinutes === null
                  ? undefined
                  : `typically ${minutesWords(n.escalations.medianResolveMinutes)}`,
            }),
          ),
          card({
            title: 'Candidates',
            body: facts([
              row('Enrolled', n.candidates.enrolled),
              row('Sat', n.candidates.sat),
              row('Did not start', n.candidates.didNotStart),
              row('Submitted', n.candidates.submitted),
              row('Ended early', n.candidates.terminated),
            ]),
          }),
          card({
            title: 'Alerts',
            body: facts([
              row('Raised', n.alerts.total),
              ...Object.entries(n.alerts.bySeverity).map(([k, v]) => row(`Severity ${k}`, v)),
              ...Object.entries(n.alerts.byOutcome).map(([k, v]) =>
                row(`How they ended: ${fmt.words(k)}`, v),
              ),
            ]),
          }),
          card({
            title: 'Interruptions, messages and pauses',
            body: facts([
              row('Interruptions', n.interruptions.total),
              ...n.interruptions.groupEvents.map((g) =>
                row(`Group event: ${fmt.words(g.cause)}`, `${g.members} candidates`),
              ),
              row('Messages sent', n.messages.sent),
              row(
                'Messages acknowledged',
                n.messages.acknowledgedPercent === null
                  ? '—'
                  : `${n.messages.acknowledgedPercent}%`,
              ),
              row('Pauses asked', n.pauses.requested),
              row('Approved', n.pauses.approved),
              row('Declined', n.pauses.declined),
            ]),
          }),
          card({
            title: 'Escalations and incidents',
            body: facts([
              row('Escalations', n.escalations.total),
              row('Still open', n.escalations.stillOpen),
              row('Incidents', n.incidents.total),
              row('Technical', n.incidents.technical),
              row('Conduct concern', n.incidents.integrityConcern),
            ]),
          }),
          card({
            title: 'Your notes',
            subtitle: 'In your own words: what went well, what to change next time.',
            body: notes,
          }),
          h(
            'div',
            { class: 'cluster' },
            filed
              ? null
              : button({
                  label: 'Save a draft',
                  onClick: async () => {
                    try {
                      await api.put(`${SUP}/exams/${picker.value()}/report`, {
                        notes: notes.value,
                      });
                      toast('Draft saved.');
                      view.reload();
                    } catch (e) {
                      toastError(e);
                    }
                  },
                }),
            filed
              ? null
              : button({
                  label: 'File the report…',
                  variant: 'primary',
                  onClick: async () => {
                    const ok = await confirmDialog({
                      title: 'File this report?',
                      consequence:
                        'A filed report cannot be changed. Open alerts and escalations must be closed first.',
                      confirmLabel: 'File it',
                    });
                    if (!ok) return;
                    try {
                      await api.put(`${SUP}/exams/${picker.value()}/report`, {
                        notes: notes.value,
                      });
                      await api.post(`${SUP}/exams/${picker.value()}/report/file`);
                      toast('Report filed.');
                      view.reload();
                    } catch (e) {
                      toastError(e);
                    }
                  },
                }),
            button({
              label: 'Download as text',
              icon: 'download',
              onClick: async () => {
                try {
                  const blob = await api.blob(`${SUP}/exams/${picker.value()}/report/text`);
                  download(`desk-report-${picker.value()}.txt`, blob);
                } catch (e) {
                  toastError(e);
                }
              },
            }),
          ),
        );
      },
      { signal: ctx.signal },
    );
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Desk report',
        lede: 'The numbers for one exam, counted from the records, with room for your own notes.',
        actions: picker.el,
      }),
      host,
    );
  },
});
