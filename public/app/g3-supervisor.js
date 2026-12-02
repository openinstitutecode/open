// MEASUR Proctoring frontend, Batch G3: the supervisor's desk.
// FE-DSK-252 supervisor home, 254 escalations with outcome codes, 255 ageing chart, 257 re-assign sessions,
// 260 intervention proportionality review, with the pause-decision and answer-template checks that sit beside it.
import { h, route, api, fmt, mount, poll } from './g1-core.js';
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
  switchControl,
  icon,
  barChart,
} from './g1-ui.js';
import {
  announce,
  D,
  SUP,
  sessionHref,
  examPicker,
  plural,
  ago,
  minutesWords,
  muted,
  facts,
  reasonDialog,
  countConfirm,
  severityChip,
  stateWord,
  withLoading,
} from './g3-kit.js';

/* ───────── FE-DSK-252 supervisor home ───────── */
route('/desk/supervisor', {
  title: 'Supervisor home',
  roles: ['supervisor'],
  code: 'FE-DSK-252',
  nav: { group: 'Oversight', label: 'Supervisor home', icon: 'home', order: 0, groupOrder: 3 },
  render(ctx) {
    const host = h('div', {});
    const view = withLoading(
      host,
      () => api.get(`${SUP}/home`, { signal: ctx.signal, quiet: true }),
      (d) =>
        h(
          'div',
          { class: 'stack stack-5' },
          d.attention.length
            ? h(
                'div',
                { class: 'stack stack-2' },
                d.attention.map((a) =>
                  banner({
                    kind: a.kind === 'unwatched' ? 'bad' : 'warn',
                    title: a.text,
                    actions: [button({ label: 'Go there', href: a.link })],
                  }),
                ),
              )
            : banner({
                kind: 'ok',
                title: 'Nothing is waiting on you',
                body: 'No unwatched sessions, old escalations or open group events.',
              }),
          h(
            'div',
            { class: 'grid grid-auto' },
            stat({ label: 'Live sessions', value: d.liveSessions }),
            stat({ label: 'Open alerts', value: d.openAlerts }),
            stat({
              label: 'Escalations open',
              value: d.escalations.open,
              hint: d.escalations.urgent ? `${d.escalations.urgent} urgent` : undefined,
            }),
            stat({
              label: 'Longest escalation wait',
              value: d.escalations.oldest ? minutesWords(d.escalations.oldest) : '—',
            }),
            stat({ label: 'Invigilators on duty', value: d.team.invigilators }),
            stat({ label: 'Average sessions each', value: d.team.averageSessions }),
          ),
          d.team.advice
            ? banner({ kind: 'info', title: 'About the team', body: d.team.advice })
            : null,
          d.unwatched.length
            ? card({
                title: 'Live sessions nobody is watching',
                actions: [chip('bad', String(d.unwatched.length))],
                body: table({
                  caption: 'Unwatched sessions',
                  dense: true,
                  columns: [
                    { key: 'studentRef', label: 'Candidate' },
                    { key: 'examId', label: 'Exam' },
                    { key: 'state', label: 'State', render: (r) => stateWord(r.state) },
                    {
                      key: 'open',
                      label: '',
                      render: (r) =>
                        button({ label: 'Open', size: 'sm', href: sessionHref(r.sessionId) }),
                    },
                  ],
                  rows: d.unwatched,
                }),
              })
            : null,
          d.escalations.items.length
            ? card({
                title: 'Escalations waiting',
                actions: [
                  button({ label: 'All escalations', size: 'sm', href: '#/desk/escalations' }),
                ],
                body: h(
                  'ul',
                  { class: 'g3-name-list' },
                  d.escalations.items.map((e) =>
                    h(
                      'li',
                      {},
                      `${e.studentRef || e.sessionId} `,
                      severityChip(e.severity === 'urgent' ? 'high' : 'low'),
                      ` ${e.reason || ''}`,
                    ),
                  ),
                ),
              })
            : null,
          d.groupEventsOpen.length
            ? card({
                title: 'Group events still open',
                body: h(
                  'ul',
                  { class: 'g3-name-list' },
                  d.groupEventsOpen.map((g) =>
                    h(
                      'li',
                      {},
                      `${fmt.words(g.cause)}: ${plural(g.members, 'candidate')}, open ${minutesWords(g.openMinutes)}`,
                    ),
                  ),
                ),
              })
            : null,
          d.examsToday.length
            ? card({
                title: 'Exams around now',
                body: table({
                  caption: 'Exams around now',
                  dense: true,
                  columns: [
                    { key: 'title', label: 'Exam' },
                    { key: 'opensAt', label: 'Opens', render: (r) => fmt.dateTime(r.opensAt) },
                    { key: 'closesAt', label: 'Closes', render: (r) => fmt.dateTime(r.closesAt) },
                    {
                      key: 'act',
                      label: '',
                      render: (r) =>
                        h(
                          'div',
                          { class: 'cluster cluster-2' },
                          button({
                            label: 'Timeline',
                            size: 'sm',
                            href: `#/desk/exam-timeline?exam=${r.examId}`,
                          }),
                          button({
                            label: 'Cover',
                            size: 'sm',
                            href: `#/desk/cover-plan?exam=${r.examId}`,
                          }),
                          button({
                            label: 'Sign-off',
                            size: 'sm',
                            href: `#/desk/signoff?exam=${r.examId}`,
                          }),
                        ),
                    },
                  ],
                  rows: d.examsToday,
                }),
              })
            : null,
        ),
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 12000, { signal: ctx.signal, immediate: false });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Supervisor home',
        lede: 'What needs you across the whole desk, in one place.',
      }),
      host,
    );
  },
});

/* ───────── FE-DSK-254 and 255 escalations ───────── */
const CATEGORY_WORDS = {
  suspected_assistance: 'May be getting help',
  identity_doubt: 'Identity doubt',
  technical_stuck: 'Technical problem',
  welfare: 'Welfare',
  arrangement_query: 'Arrangement question',
  room_or_equipment: 'Room or equipment',
  other: 'Something else',
};

function ageingChart(ctx) {
  const host = h('div', {});
  const view = withLoading(
    host,
    () => api.get(`${SUP}/escalation-ageing`, { signal: ctx.signal, quiet: true }),
    (d) =>
      d.total
        ? h(
            'div',
            { class: 'stack stack-3' },
            h(
              'div',
              { class: 'cluster' },
              chip(d.breaches ? 'bad' : 'ok', `${d.breaches} past target`),
              chip('neutral', `Oldest ${minutesWords(d.oldestMinutes)}`),
              tag(`Targets: urgent ${d.targets.urgent} min, normal ${d.targets.normal} min`),
            ),
            barChart({
              label: 'Open escalations by how long they have waited',
              data: d.buckets.map((b) => ({ label: b.label, value: b.count })),
            }),
            h(
              'ul',
              { class: 'g3-name-list small' },
              d.buckets.map((b) =>
                h(
                  'li',
                  {},
                  `${b.label}: ${plural(b.count, 'escalation')}${b.untaken ? `, ${b.untaken} not taken yet` : ''}${b.urgent ? `, ${b.urgent} urgent` : ''}`,
                ),
              ),
            ),
            d.worst.length
              ? card({
                  title: 'Waiting longest',
                  body: table({
                    caption: 'Longest waits',
                    dense: true,
                    columns: [
                      { key: 'studentRef', label: 'Candidate' },
                      {
                        key: 'minutes',
                        label: 'Waiting',
                        num: true,
                        render: (r) => minutesWords(r.minutes),
                      },
                      { key: 'severity', label: 'Urgency', render: (r) => fmt.words(r.severity) },
                      { key: 'toRole', label: 'For', render: (r) => fmt.words(r.toRole) },
                      {
                        key: 'taken',
                        label: 'Taken',
                        render: (r) => (r.taken ? chip('ok', 'Yes') : chip('warn', 'No')),
                      },
                    ],
                    rows: d.worst,
                  }),
                })
              : null,
          )
        : empty({ icon: 'check-circle', title: 'No open escalations' }),
    { signal: ctx.signal },
  );
  poll(() => view.reload(), 15000, { signal: ctx.signal, immediate: false });
  host.reload = () => view.reload();
  return host;
}

route('/desk/escalations', {
  title: 'Escalations',
  roles: ['supervisor', 'exam_officer'],
  code: 'FE-DSK-254',
  replaces: true,
  nav: {
    group: 'Oversight',
    label: 'Escalations',
    icon: 'arrow-up',
    order: 1,
    groupOrder: 3,
    badge: () =>
      api
        .get('/v1/b8/desk/escalations', { quiet: true })
        .then((d) => (d.items || []).filter((e) => e.status !== 'resolved').length),
  },
  render(ctx) {
    const host = h('div', {});
    const view = withLoading(
      host,
      async () => {
        const d = await api.get('/v1/b8/desk/escalations', { signal: ctx.signal, quiet: true });
        const ids = (d.items || []).map((e) => e.id);
        let map = {};
        if (ids.length)
          map = (
            await api
              .get(`${D}/escalation-category-of`, { query: { ids: ids.join(',') }, quiet: true })
              .catch(() => ({ map: {} }))
          ).map;
        return { items: d.items || [], map };
      },
      (d) =>
        d.items.length
          ? h(
              'div',
              { class: 'stack stack-3' },
              d.items.map((e) =>
                card({
                  title: `${e.studentRef || 'A session'}: ${CATEGORY_WORDS[d.map[e.id]] || 'Handed up'}`,
                  subtitle: `From ${e.raisedBy || e.from || 'an invigilator'} · ${ago(e.createdAt || e.at)}`,
                  actions: [
                    e.severity === 'urgent' ? chip('bad', 'Urgent') : chip('neutral', 'Normal'),
                    chip(
                      { open: 'warn', taken: 'info', resolved: 'ok' }[e.status] || 'neutral',
                      fmt.words(e.status),
                    ),
                  ],
                  tone: e.severity === 'urgent' ? 'bad' : undefined,
                  body: h(
                    'div',
                    { class: 'stack stack-3' },
                    h('p', {}, e.reason),
                    e.resolution
                      ? banner({ kind: 'ok', title: 'Resolved', body: e.resolution })
                      : null,
                    h(
                      'div',
                      { class: 'cluster' },
                      e.sessionId
                        ? button({ label: 'Open the session', href: sessionHref(e.sessionId) })
                        : null,
                      e.status === 'open'
                        ? button({
                            label: 'Take it',
                            variant: 'primary',
                            onClick: async () => {
                              try {
                                await api.post(`/v1/b8/desk/escalations/${e.id}/take`, {});
                                toast('It is yours.');
                                view.reload();
                              } catch (err) {
                                toastError(err);
                              }
                            },
                          })
                        : null,
                      e.status !== 'resolved'
                        ? button({ label: 'Resolve…', onClick: () => resolve(e) })
                        : null,
                    ),
                  ),
                }),
              ),
            )
          : empty({
              icon: 'check-circle',
              title: 'Nothing handed up',
              message: 'When an invigilator hands something up, it appears here.',
            }),
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 8000, { signal: ctx.signal, immediate: false });

    async function resolve(e) {
      const outcomes = (await api.get(`${SUP}/escalation-outcomes`)).items;
      const res = await reasonDialog({
        title: 'How did this end?',
        intro:
          'Pick the closest outcome so escalations can be counted by how they ended. This is a label, not a finding about the candidate.',
        reasons: outcomes.map((o) => ({ value: o.code, label: o.label })),
        reasonLabel: 'Outcome',
        noteLabel: 'What was done',
        noteRequiredFor: outcomes.filter((o) => o.needsNote).map((o) => o.code),
        minNote: 10,
        confirmLabel: 'Resolve',
      });
      if (!res) return;
      try {
        await api.post(`${SUP}/escalations/${e.id}/resolve`, {
          outcomeCode: res.reason,
          note: res.note || undefined,
        });
        toast('Resolved.');
        announce('The escalation was resolved.');
        view.reload();
        summaryView?.reload();
        ageing?.reload?.();
      } catch (err) {
        toastError(err);
      }
    }

    const summary = h('div', {});
    const summaryView = withLoading(
      summary,
      () =>
        api
          .get(`${SUP}/escalation-summary`, { signal: ctx.signal, quiet: true })
          .catch(() => ({ total: 0, byOutcome: [] })),
      (d) =>
        d.total
          ? table({
              caption: 'How escalations ended this week',
              dense: true,
              columns: [
                { key: 'label', label: 'Outcome' },
                { key: 'count', label: 'Count', num: true },
                {
                  key: 'medianMinutes',
                  label: 'Typical time',
                  render: (r) => (r.medianMinutes === null ? '—' : minutesWords(r.medianMinutes)),
                },
              ],
              rows: d.byOutcome.filter((o) => o.count),
            })
          : muted('Nothing has been resolved with an outcome this week.'),
      { signal: ctx.signal },
    );
    let ageing = null;
    const t = tabs({
      persist: 'escalations',
      label: 'Escalation sections',
      active: 'open',
      tabs: [
        { id: 'open', label: 'Open', render: () => host },
        { id: 'ageing', label: 'How long they wait', render: () => (ageing = ageingChart(ctx)) },
        { id: 'outcomes', label: 'How they ended', render: () => summary },
      ],
    });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Escalations',
        lede: 'Things invigilators handed up. Take one so nobody else works on it, then say how it ended.',
      }),
      t,
    );
  },
});

/* ───────── FE-DSK-257 re-assign sessions ───────── */
route('/desk/reassign', {
  title: 'Move sessions',
  roles: ['supervisor'],
  code: 'FE-DSK-257',
  nav: { group: 'Oversight', label: 'Move sessions', icon: 'users', order: 3, groupOrder: 3 },
  render(ctx) {
    let from = '';
    let to = '';
    const picked = new Set();
    let people = [];
    let sessions = [];
    const host = h('div', {});

    async function load() {
      try {
        const d = await api.get(`${SUP}/reassign/holdings`, {
          query: { user: from || undefined },
          signal: ctx.signal,
          quiet: true,
        });
        people = d.people;
        sessions = d.sessions;
        for (const id of [...picked])
          if (!sessions.some((s) => s.sessionId === id)) picked.delete(id);
        paint();
      } catch (e) {
        if (e?.name !== 'AbortError')
          mount(host, banner({ kind: 'bad', title: 'Could not load the team', body: e.message }));
      }
    }

    function paint() {
      const sel = (label, value, onChange, skip) =>
        h(
          'label',
          { class: 'field' },
          h('span', { class: 'field-label' }, label),
          h(
            'select',
            { class: 'select', 'aria-label': label, onChange: (e) => onChange(e.target.value) },
            h('option', { value: '' }, 'Choose…'),
            people
              .filter((p) => p.user !== skip)
              .map((p) =>
                h(
                  'option',
                  { value: p.user, selected: p.user === value },
                  `${p.user} (${plural(p.sessions, 'live session')})`,
                ),
              ),
          ),
        );
      const count = h('span', { class: 'small', role: 'status' }, `${picked.size} chosen`);
      mount(
        host,
        card({
          title: 'Move live sessions from one invigilator to another',
          subtitle:
            'The old assignment is closed, not deleted. Speak to both people: the system does not tell them.',
          body: h(
            'div',
            { class: 'stack stack-4' },
            h(
              'div',
              { class: 'cluster' },
              sel(
                'Move from',
                from,
                (v) => {
                  from = v;
                  picked.clear();
                  load();
                },
                to,
              ),
              sel(
                'Move to',
                to,
                (v) => {
                  to = v;
                  paint();
                },
                from,
              ),
            ),
            from
              ? sessions.length
                ? h(
                    'div',
                    { class: 'stack stack-3' },
                    h(
                      'div',
                      { class: 'cluster' },
                      button({
                        label: 'Choose half of them',
                        size: 'sm',
                        onClick: () => {
                          sessions
                            .slice(0, Math.ceil(sessions.length / 2))
                            .forEach((s) => picked.add(s.sessionId));
                          paint();
                        },
                      }),
                      button({
                        label: 'Choose all',
                        size: 'sm',
                        onClick: () => {
                          sessions.forEach((s) => picked.add(s.sessionId));
                          paint();
                        },
                      }),
                      button({
                        label: 'Clear',
                        size: 'sm',
                        variant: 'tertiary',
                        onClick: () => {
                          picked.clear();
                          paint();
                        },
                      }),
                      count,
                    ),
                    h(
                      'div',
                      { class: 'g3-pick-grid' },
                      sessions.map((s) => {
                        const box = h('input', {
                          type: 'checkbox',
                          checked: picked.has(s.sessionId),
                          'aria-label': `Move ${s.studentRef}`,
                          onChange: () => {
                            box.checked ? picked.add(s.sessionId) : picked.delete(s.sessionId);
                            count.textContent = `${picked.size} chosen`;
                          },
                        });
                        return h(
                          'label',
                          { class: 'checkbox g3-pick' },
                          box,
                          h(
                            'span',
                            {},
                            h('strong', {}, s.studentRef),
                            ' ',
                            h('span', { class: 'small muted' }, stateWord(s.state)),
                          ),
                        );
                      }),
                    ),
                  )
                : muted(`${from} has no live sessions.`)
              : muted('Choose who the sessions are with now.'),
            button({
              label: 'See what would change…',
              variant: 'primary',
              icon: 'arrow-right',
              disabled: !from || !to || !picked.size,
              onClick: preview,
            }),
          ),
        }),
      );
    }

    async function preview() {
      let pl;
      try {
        pl = await api.post(`${SUP}/reassign/preview`, { from, to, sessionIds: [...picked] });
      } catch (e) {
        toastError(e);
        return;
      }
      const res = await reasonDialog({
        title: `Move ${plural(pl.sessions.length, 'session')} to ${to}?`,
        intro: 'Check the load after the move, then say why.',
        details: h(
          'div',
          { class: 'stack stack-3' },
          facts([
            [`${from} after`, plural(pl.load.fromAfter, 'live session')],
            [`${to} before`, plural(pl.load.toBefore, 'live session')],
            [`${to} after`, plural(pl.load.toAfter, 'live session')],
          ]),
          pl.warnings.length
            ? banner({
                kind: 'warn',
                title: 'Think about this',
                body: h(
                  'ul',
                  {},
                  pl.warnings.map((w) => h('li', {}, w)),
                ),
              })
            : null,
        ),
        noteLabel: 'Why are you moving them?',
        noteRequiredFor: [''],
        requireReason: false,
        minNote: 10,
        confirmLabel: 'Move them',
      });
      if (!res) return;
      const ok = await countConfirm({
        title: 'Move these sessions?',
        consequence: `${to} becomes responsible for them straight away.`,
        count: pl.sessions.length,
        noun: 'sessions',
        confirmLabel: 'Move',
      });
      if (!ok) return;
      try {
        const r = await api.post(`${SUP}/reassign`, {
          from,
          to,
          sessionIds: [...picked],
          expected: pl.sessions.length,
          reason: res.note,
        });
        toast(`${plural(r.moved, 'session')} moved. Tell ${from} and ${to}.`);
        picked.clear();
        load();
        history.reload();
      } catch (e) {
        toastError(e);
      }
    }

    const histHost = h('div', {});
    const history = withLoading(
      histHost,
      () => api.get(`${SUP}/reassign/history`, { signal: ctx.signal, quiet: true }),
      (d) =>
        d.items.length
          ? table({
              caption: 'Recent moves',
              dense: true,
              columns: [
                { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) },
                { key: 'from', label: 'From' },
                { key: 'to', label: 'To' },
                { key: 'count', label: 'Sessions', num: true },
                { key: 'by', label: 'By' },
                { key: 'reason', label: 'Reason' },
              ],
              rows: d.items,
            })
          : muted('Nothing has been moved yet.'),
      { signal: ctx.signal },
    );
    load();
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Move sessions',
        lede: 'Share the load when one invigilator has too much.',
      }),
      host,
      card({ title: 'Recent moves', body: histHost }),
    );
  },
});

/* ───────── FE-DSK-260 intervention review ───────── */
const KIND_WORDS = {
  warning_burst: 'Many messages to one candidate',
  waiting_hold: 'Held in the waiting room',
  waiting_refuse: 'Refused entry',
  pause_denied: 'Pause declined',
  termination: 'Attempt ended',
};
const SUGGEST_WORDS = {
  proportionate: 'Looks proportionate',
  too_strong: 'May be too strong for the record',
  too_weak: 'May be too weak',
  needs_discussion: 'Worth a conversation',
};

route('/desk/interventions-review', {
  title: 'Review of actions taken',
  roles: ['supervisor'],
  code: 'FE-DSK-260',
  nav: { group: 'Oversight', label: 'Review actions', icon: 'scale', order: 5, groupOrder: 3 },
  render(ctx) {
    let onlyNew = true;
    const host = h('div', {});
    const view = withLoading(
      host,
      () =>
        api.get(`${SUP}/interventions-review`, {
          query: { unreviewed: onlyNew ? '1' : undefined },
          signal: ctx.signal,
          quiet: true,
        }),
      (d) =>
        h(
          'div',
          { class: 'stack stack-4' },
          h(
            'div',
            { class: 'cluster' },
            chip('neutral', `${d.unreviewed} not reviewed`),
            chip(d.flagged ? 'warn' : 'ok', `${d.flagged} worth a closer look`),
            switchControl({
              label: 'Only ones not reviewed yet',
              checked: onlyNew,
              onChange: (on) => {
                onlyNew = on;
                view.reload();
              },
            }),
          ),
          banner({
            kind: 'info',
            title: 'What this is for',
            body: 'It asks whether the action matched what the record showed. It is about the action, not about the invigilator, and a "stronger than the record supports" answer is a reason to talk, not a mark against anyone.',
          }),
          d.items.length
            ? h(
                'div',
                { class: 'stack stack-3' },
                d.items.map((i) =>
                  card({
                    title: `${KIND_WORDS[i.kind] || fmt.words(i.kind)}: ${i.studentRef}`,
                    subtitle: `${i.actor || 'unknown'} · ${ago(i.at)}`,
                    actions: [
                      i.review
                        ? chip('ok', `Reviewed: ${fmt.words(i.review.verdict)}`)
                        : chip(
                            i.suggested === 'proportionate' ? 'neutral' : 'warn',
                            SUGGEST_WORDS[i.suggested],
                          ),
                    ],
                    body: h(
                      'div',
                      { class: 'stack stack-3' },
                      h('p', {}, i.summary),
                      facts(Object.entries(i.factors).map(([k, v]) => [fmt.words(k), String(v)])),
                      i.review
                        ? h('p', { class: 'small' }, `${i.review.by}: ${i.review.note}`)
                        : null,
                      h(
                        'div',
                        { class: 'cluster' },
                        button({ label: 'Open the session', href: sessionHref(i.sessionId) }),
                        i.review
                          ? null
                          : button({
                              label: 'Record my view…',
                              variant: 'primary',
                              onClick: () => review(i, d.verdicts),
                            }),
                      ),
                    ),
                  }),
                ),
              )
            : empty({
                icon: 'check-circle',
                title: 'Nothing to review',
                message: 'Messages, refusals, declined pauses and ended attempts are listed here.',
              }),
        ),
      { signal: ctx.signal },
    );
    async function review(i, verdicts) {
      const res = await reasonDialog({
        title: 'Was this proportionate?',
        intro: i.summary,
        reasons: verdicts.map((v) => ({ value: v.code, label: v.label })),
        reasonLabel: 'Your view',
        noteLabel: 'Why do you think so?',
        noteRequiredFor: verdicts.map((v) => v.code),
        minNote: 15,
        confirmLabel: 'Record',
      });
      if (!res) return;
      try {
        const r = await api.post(`${SUP}/interventions-review`, {
          kind: i.kind,
          id: i.id,
          verdict: res.reason,
          note: res.note,
        });
        toast(
          r.agreedWithAdvice
            ? 'Recorded. That matches the suggestion.'
            : 'Recorded. You differed from the suggestion and that is fine.',
        );
        view.reload();
      } catch (e) {
        toastError(e);
      }
    }
    const pauses = h('div', {});
    withLoading(
      pauses,
      () =>
        api
          .get(`${SUP}/pause-decisions`, { signal: ctx.signal, quiet: true })
          .catch(() => ({ items: [] })),
      (d) =>
        d.items.length
          ? table({
              caption: 'Pause decisions',
              dense: true,
              columns: [
                { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) },
                { key: 'by', label: 'Who' },
                {
                  key: 'decision',
                  label: 'Decision',
                  render: (r) =>
                    chip(r.decision === 'approved' ? 'ok' : 'warn', fmt.words(r.decision)),
                },
                {
                  key: 'advice',
                  label: 'Against the advice?',
                  render: (r) => (r.advisory?.overrode ? chip('warn', 'Yes') : 'No'),
                },
              ],
              rows: d.items,
            })
          : muted('No pause decisions yet.'),
      { signal: ctx.signal },
    );
    const usage = h('div', {});
    withLoading(
      usage,
      () => api.get(`${SUP}/answer-usage`, { signal: ctx.signal, quiet: true }),
      (d) =>
        d.items.length
          ? table({
              caption: 'Ready-made answers used',
              dense: true,
              columns: [
                { key: 'question', label: 'Question' },
                { key: 'uses', label: 'Used', num: true },
                { key: 'edited', label: 'Changed first', num: true },
              ],
              rows: d.items,
            })
          : muted('No ready-made answers have been used yet.'),
      { signal: ctx.signal },
    );
    const t = tabs({
      persist: 'review',
      label: 'Review sections',
      active: 'actions',
      tabs: [
        { id: 'actions', label: 'Actions taken', render: () => host },
        { id: 'pauses', label: 'Pause decisions', render: () => pauses },
        { id: 'answers', label: 'Ready-made answers', render: () => usage },
      ],
    });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Review of actions taken',
        lede: 'A second look at the strongest things done at the desk.',
      }),
      t,
    );
  },
});
