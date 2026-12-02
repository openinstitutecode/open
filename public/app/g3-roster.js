// MEASUR Proctoring frontend, Batch G3: roster and waiting room. FE-DSK-208 check-in progress, 209 late candidates,
// 210 bulk admit and 211 readiness details.
import { h, route, api, fmt, mount, poll } from './g1-core.js';
import {
  pageHead,
  card,
  button,
  banner,
  empty,
  progress,
  tabs,
  table,
  chip,
  tag,
  modal,
  promptDialog,
  stat,
  toast,
  toastError,
  icon,
  iconButton,
  segmented,
  kv,
} from './g1-ui.js';
import {
  D,
  sessionHref,
  examPicker,
  checkList,
  facts,
  plural,
  ago,
  stateWord,
  countConfirm,
  reasonDialog,
  minutesWords,
  muted,
  withLoading,
} from './g3-kit.js';

const STAGE_KIND = {
  not_arrived: 'bad',
  waiting: 'warn',
  admitted: 'info',
  in_exam: 'ok',
  finished: 'neutral',
};
const CONTACT = [
  { value: 'reached', label: 'I spoke to them' },
  { value: 'on_the_way', label: 'They are on the way' },
  { value: 'technical_problem', label: 'They have a technical problem' },
  { value: 'no_answer', label: 'No answer' },
  { value: 'will_not_attend', label: 'They will not attend' },
];

/* ───────── FE-DSK-208 progress ───────── */
function progressPane(ctx, getExam) {
  const host = h('div', {});
  const view = withLoading(
    host,
    () => api.get(`${D}/exams/${getExam()}/progress`, { signal: ctx.signal, quiet: true }),
    (p) => {
      const clock = p.clock;
      return h(
        'div',
        { class: 'stack stack-5' },
        card({
          title: `${p.arrived} of ${p.enrolled} have checked in`,
          subtitle: clock.open
            ? `The exam opened ${minutesWords(clock.minutesSinceOpen)} ago.`
            : clock.opensInMinutes
              ? `The exam opens in ${minutesWords(clock.opensInMinutes)}.`
              : 'The exam window is closed.',
          body: h(
            'div',
            { class: 'stack stack-3' },
            progress({
              value: p.arrived,
              max: Math.max(1, p.enrolled),
              label: `Checked in: ${p.percentArrived}%`,
              tone: p.percentArrived < 60 && clock.minutesSinceOpen > 10 ? 'warn' : undefined,
            }),
            progress({
              value:
                p.stages.find((s) => s.key === 'in_exam').count +
                p.stages.find((s) => s.key === 'finished').count,
              max: Math.max(1, p.enrolled),
              label: `Started the exam: ${p.percentStarted}%`,
              thin: true,
            }),
          ),
        }),
        h(
          'div',
          { class: 'grid grid-auto' },
          p.stages.map((s) =>
            card({
              title: s.label,
              subtitle: plural(s.count, 'candidate'),
              tone: s.key === 'not_arrived' && s.count && clock.open ? 'bad' : undefined,
              body: s.names.length
                ? h(
                    'ul',
                    { class: 'g3-name-list small' },
                    s.names
                      .slice(0, 12)
                      .map((n) =>
                        h(
                          'li',
                          {},
                          n.sessionId
                            ? h('a', { href: sessionHref(n.sessionId) }, n.studentRef)
                            : n.studentRef,
                        ),
                      ),
                    s.names.length > 12
                      ? h('li', { class: 'muted' }, `and ${s.names.length - 12} more`)
                      : null,
                  )
                : muted(
                    s.count ? 'Names are shown only for sessions you can see.' : 'Nobody here.',
                  ),
            }),
          ),
        ),
      );
    },
    { signal: ctx.signal },
  );
  poll(() => view.reload(), 15000, { signal: ctx.signal, immediate: false });
  return { el: host, reload: view.reload };
}

/* ───────── FE-DSK-209 late candidates ───────── */
function latePane(ctx, getExam) {
  const host = h('div', {});
  let grace = 10;
  let wait = 15;
  const view = withLoading(
    host,
    () =>
      api.get(`${D}/exams/${getExam()}/late`, {
        query: { grace, wait },
        signal: ctx.signal,
        quiet: true,
      }),
    (d) => {
      const controls = h(
        'div',
        { class: 'cluster' },
        h(
          'label',
          { class: 'cluster cluster-2 small' },
          'Late after',
          h(
            'select',
            {
              class: 'select',
              'aria-label': 'Minutes after opening before someone counts as late',
              onChange: (e) => {
                grace = Number(e.target.value);
                view.reload();
              },
            },
            [0, 5, 10, 15, 30].map((m) =>
              h('option', { value: m, selected: grace === m }, `${m} min`),
            ),
          ),
        ),
        h(
          'label',
          { class: 'cluster cluster-2 small' },
          'Waiting too long after',
          h(
            'select',
            {
              class: 'select',
              'aria-label': 'Minutes in the waiting room before it is too long',
              onChange: (e) => {
                wait = Number(e.target.value);
                view.reload();
              },
            },
            [5, 10, 15, 20, 30].map((m) =>
              h('option', { value: m, selected: wait === m }, `${m} min`),
            ),
          ),
        ),
      );
      if (!d.count)
        return h(
          'div',
          { class: 'stack stack-4' },
          controls,
          empty({
            icon: 'check-circle',
            title: 'Nobody is late',
            message: d.windowOpen
              ? 'Everyone enrolled has started or is still within the grace period.'
              : 'The exam window is not open, so nobody counts as late yet.',
          }),
        );
      return h(
        'div',
        { class: 'stack stack-4' },
        controls,
        h(
          'div',
          { class: 'cluster' },
          chip('bad', `${d.notArrived} not here`),
          chip('warn', `${d.stuckWaiting} waiting too long`),
        ),
        table({
          caption: 'Late candidates',
          initialSort: { key: 'lateMinutes', dir: 'desc' },
          columns: [
            { key: 'studentRef', label: 'Candidate', sort: true },
            {
              key: 'kind',
              label: 'Why',
              render: (r) =>
                chip(
                  r.kind === 'not_arrived' ? 'bad' : 'warn',
                  r.kind === 'not_arrived' ? 'Not here' : 'Waiting too long',
                ),
            },
            {
              key: 'lateMinutes',
              label: 'Late by',
              num: true,
              sort: true,
              render: (r) => minutesWords(r.lateMinutes),
            },
            {
              key: 'window',
              label: 'Can still finish?',
              render: (r) =>
                r.canStillFinishInWindow
                  ? chip('ok', `Yes, start within ${minutesWords(r.latestSensibleStartMinutes)}`)
                  : chip('bad', 'Not in this window'),
            },
            {
              key: 'contact',
              label: 'Last contact',
              render: (r) =>
                r.lastContact
                  ? h(
                      'span',
                      { class: 'small' },
                      `${fmt.words(r.lastContact.outcome)} by ${r.lastContact.by}, ${ago(r.lastContact.at)}`,
                    )
                  : h('span', { class: 'faint' }, 'Nobody has tried'),
            },
            {
              key: 'act',
              label: '',
              render: (r) =>
                h(
                  'div',
                  { class: 'cluster cluster-2' },
                  r.sessionId
                    ? button({ label: 'Open', size: 'sm', href: sessionHref(r.sessionId) })
                    : null,
                  button({
                    label: 'Record a call',
                    size: 'sm',
                    icon: 'phone',
                    onClick: () => record(r),
                  }),
                ),
            },
          ],
          rows: d.items,
        }),
      );
    },
    { signal: ctx.signal },
  );

  async function record(r) {
    const res = await reasonDialog({
      title: `Contact with ${r.studentRef}`,
      intro: r.advice,
      reasons: CONTACT,
      reasonLabel: 'What happened',
      noteLabel: 'Anything the next person should know (optional)',
      confirmLabel: 'Save',
    });
    if (!res) return;
    try {
      await api.post(`${D}/exams/${getExam()}/late/${encodeURIComponent(r.studentRef)}/contact`, {
        outcome: res.reason,
        note: res.note || undefined,
      });
      toast('Recorded');
      view.reload();
    } catch (e) {
      toastError(e);
    }
  }
  poll(() => view.reload(), 20000, { signal: ctx.signal, immediate: false });
  return { el: host, reload: view.reload };
}

route('/desk/roster', {
  title: 'Roster',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-208',
  replaces: true,
  nav: { group: 'Live desk', label: 'Roster', icon: 'users', order: 4 },
  render(ctx) {
    let progressPaneRef;
    let latePaneRef;
    const picker = examPicker({
      signal: ctx.signal,
      onChange: () => {
        progressPaneRef?.reload();
        latePaneRef?.reload();
      },
    });
    const body = h('div', { class: 'stack stack-4' });
    picker.ready.then((items) => {
      // The tabs are built only now: building them earlier would ask for the progress of an exam nobody has chosen yet.
      const t = tabs({
        persist: 'roster',
        label: 'Roster sections',
        active: 'progress',
        tabs: [
          {
            id: 'progress',
            label: 'Check-in progress',
            render: () => (progressPaneRef = progressPane(ctx, () => picker.value())).el,
          },
          {
            id: 'late',
            label: 'Late candidates',
            render: () => (latePaneRef = latePane(ctx, () => picker.value())).el,
          },
        ],
      });
      mount(
        body,
        items.length
          ? t
          : empty({
              icon: 'calendar',
              title: 'No exams to show',
              message: 'Exams appear here once they are scheduled.',
            }),
      );
    });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Roster',
        lede: 'Who has arrived, who is on their way and who has not been heard from.',
        actions: picker.el,
      }),
      body,
    );
  },
});

/* ───────── FE-DSK-211 readiness drawer ───────── */
export async function openReadiness(row) {
  const dlg = modal({
    title: `Ready to let ${row.studentRef} in?`,
    side: true,
    size: 'lg',
    body: h('p', { class: 'muted' }, 'Looking at the checks…'),
    actions: [],
  });
  try {
    const r = await api.get(`${D}/sessions/${row.sessionId}/readiness`);
    mount(
      dlg.body,
      h(
        'div',
        { class: 'stack stack-4' },
        r.ready
          ? banner({
              kind: 'ok',
              title: 'Ready',
              body: 'Every required check is done. You can let this candidate in.',
            })
          : banner({
              kind: r.blockers.length ? 'warn' : 'info',
              title: 'Not ready yet',
              body: `${plural(r.blockers.length, 'required check is', 'required checks are')} not done.`,
            }),
        facts([
          ['Waiting', minutesWords(r.waitingMinutes)],
          ['State', stateWord(r.state)],
          ['Profile', fmt.words(r.profile)],
          r.extraMinutes ? ['Extra time', `${r.extraMinutes} min`] : null,
        ]),
        checkList(r.checks),
        r.policyNotes?.length ? muted(r.policyNotes.join(' ')) : null,
        h(
          'div',
          { class: 'cluster' },
          button({ label: 'Open the session', href: sessionHref(row.sessionId) }),
        ),
      ),
    );
  } catch (e) {
    mount(dlg.body, banner({ kind: 'bad', title: 'Could not load the checks', body: e.message }));
  }
}

/* ───────── FE-DSK-210 waiting room with bulk admit ───────── */
route('/desk/waiting', {
  title: 'Waiting room',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-210',
  replaces: true,
  nav: { group: 'Live desk', label: 'Waiting room', icon: 'clock', order: 5 },
  render(ctx) {
    const body = h('div', {});
    const selected = new Set();
    let historyView = null;
    let items = [];
    const bar = h('div', { class: 'cluster between g3-bulk-bar' });
    const paintBar = () =>
      mount(
        bar,
        h(
          'span',
          { class: 'small', role: 'status' },
          selected.size
            ? `${plural(selected.size, 'candidate')} selected`
            : 'Tick candidates to let several in together.',
        ),
        h(
          'div',
          { class: 'cluster cluster-2' },
          button({
            label: 'Select everyone who is ready',
            size: 'sm',
            onClick: () => {
              items.filter((i) => i.ready).forEach((i) => selected.add(i.sessionId));
              view.reload();
              paintBar();
            },
          }),
          button({
            label: 'Clear',
            size: 'sm',
            variant: 'tertiary',
            disabled: !selected.size,
            onClick: () => {
              selected.clear();
              view.reload();
              paintBar();
            },
          }),
          button({
            label: selected.size ? `Let ${selected.size} in…` : 'Let in…',
            variant: 'primary',
            icon: 'user-check',
            disabled: !selected.size,
            onClick: bulkAdmit,
          }),
        ),
      );

    async function bulkAdmit() {
      let plan;
      try {
        plan = await api.get(`${D}/waiting/bulk-preview`, {
          query: { ids: [...selected].join(',') },
        });
      } catch (e) {
        toastError(e);
        return;
      }
      if (!plan.willAdmit) {
        toast('Nobody in your selection is ready yet.', { kind: 'warn' });
        return;
      }
      const skipped = plan.items.filter((i) => !i.willAdmit);
      const ok = await countConfirm({
        title: `Let ${plural(plan.willAdmit, 'candidate')} in?`,
        consequence:
          'They start their exam now. Anyone who is not ready is left in the waiting room.',
        count: plan.willAdmit,
        noun: 'candidates',
        confirmLabel: `Let ${plan.willAdmit} in`,
        list: skipped.length
          ? h(
              'div',
              { class: 'stack stack-2' },
              h(
                'p',
                { class: 'small' },
                `${plural(skipped.length, 'candidate')} will stay in the waiting room:`,
              ),
              h(
                'ul',
                { class: 'small' },
                skipped.map((s) => h('li', {}, `${s.studentRef}: ${s.problems[0] || 'not ready'}`)),
              ),
            )
          : null,
      });
      if (!ok) return;
      const why = await promptDialog({
        title: 'Why are you letting them in together?',
        label: 'Reason (kept on the record)',
        initial: 'Everyone listed finished their checks',
        minLength: 5,
        confirmLabel: 'Let them in',
      });
      if (!why) return;
      try {
        const r = await api.post(`${D}/waiting/bulk-admit`, {
          sessionIds: [...selected],
          expected: plan.willAdmit,
          reason: why,
        });
        toast(
          `${plural(r.admitted, 'candidate was', 'candidates were')} let in${r.skipped ? `, ${r.skipped} left waiting` : ''}.`,
          { kind: r.skipped ? 'warn' : 'ok' },
        );
        selected.clear();
        view.reload();
        historyView?.reload();
        paintBar();
      } catch (e) {
        toastError(e);
        view.reload();
      }
    }

    async function single(row, action) {
      const text = {
        admit: ['Let this candidate in?', 'They start their exam now.'],
        hold: ['Hold this candidate?', 'They stay in the waiting room and see your reason.'],
        refuse: [
          'Refuse entry?',
          'Their attempt ends. They see your reason and can contact the examinations office.',
        ],
      }[action];
      const reason = await promptDialog({
        title: text[0],
        label: 'Reason (the candidate can read this)',
        hint: text[1],
        multiline: true,
        minLength: 5,
        confirmLabel: fmt.words(action),
      });
      if (!reason) return;
      try {
        await api.post(`/v1/b8/desk/sessions/${row.sessionId}/waiting`, { action, reason });
        toast(action === 'admit' ? `${row.studentRef} was let in.` : `Done: ${fmt.words(action)}.`);
        selected.delete(row.sessionId);
        view.reload();
        paintBar();
      } catch (e) {
        toastError(e);
      }
    }

    const view = withLoading(
      body,
      () => api.get('/v1/b8/desk/waiting', { signal: ctx.signal, quiet: true }),
      (d) => {
        items = d.items || [];
        for (const id of [...selected])
          if (!items.some((i) => i.sessionId === id)) selected.delete(id);
        paintBar();
        return table({
          caption: 'Candidates waiting to start',
          initialSort: { key: 'waitingMs', dir: 'desc' },
          columns: [
            {
              key: 'pick',
              label: 'Select',
              render: (r) => {
                const box = h('input', {
                  type: 'checkbox',
                  checked: selected.has(r.sessionId),
                  'aria-label': `Select ${r.studentRef}`,
                  onChange: () => {
                    box.checked ? selected.add(r.sessionId) : selected.delete(r.sessionId);
                    paintBar();
                  },
                });
                return box;
              },
            },
            { key: 'studentRef', label: 'Candidate', sort: true },
            { key: 'examId', label: 'Exam', sort: true },
            {
              key: 'ready',
              label: 'Ready',
              render: (r) => chip(r.ready ? 'ok' : 'warn', r.ready ? 'Ready' : 'Not ready yet'),
            },
            {
              key: 'waitingMs',
              label: 'Waiting',
              num: true,
              sort: true,
              render: (r) => fmt.duration(r.waitingMs || 0),
            },
            {
              key: 'act',
              label: 'Decision',
              render: (r) =>
                h(
                  'div',
                  { class: 'cluster cluster-2' },
                  button({
                    label: 'Checks',
                    size: 'sm',
                    icon: 'clipboard',
                    onClick: () => openReadiness(r),
                  }),
                  ['admit', 'hold', 'refuse'].map((a) =>
                    button({
                      label: fmt.words(a),
                      size: 'sm',
                      variant: a === 'admit' ? 'primary' : a === 'refuse' ? 'danger' : 'secondary',
                      onClick: () => single(r, a),
                    }),
                  ),
                ),
            },
          ],
          rows: items,
          empty: {
            icon: 'clock',
            title: 'Nobody is waiting',
            message: 'Candidates who finish their checks show up here.',
          },
        });
      },
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 8000, { signal: ctx.signal, immediate: false });
    paintBar();

    const history = h('div', {});
    historyView = withLoading(
      history,
      () => api.get(`${D}/waiting/bulk-history`, { signal: ctx.signal, quiet: true }),
      (d) =>
        d.items.length
          ? table({
              caption: 'Your recent group admissions',
              dense: true,
              columns: [
                { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) },
                { key: 'examId', label: 'Exam' },
                { key: 'requested', label: 'Chosen', num: true },
                { key: 'admitted', label: 'Let in', num: true },
                { key: 'skipped', label: 'Left waiting', num: true },
                { key: 'reason', label: 'Reason' },
              ],
              rows: d.items,
            })
          : muted('You have not let anyone in as a group yet.'),
      { signal: ctx.signal },
    );
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Waiting room',
        lede: 'Let people in once they are ready, one at a time or together. Someone who is not ready is never let in by a group action. Holding or refusing needs a reason the candidate will see.',
      }),
      bar,
      body,
      card({ title: 'Group admissions you made', body: history }),
    );
  },
});
