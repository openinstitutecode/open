// MEASUR Proctoring frontend, Batch G3: alerts. FE-DSK-229 triage with a suggested route, 230 alert detail with acknowledge
// and dismiss reasons, 231 grouping, 232 snooze and 245 the quick-reference card for each kind of indicator.
// An alert is an indicator for a person to look at. Nothing on these pages calls it a finding.
import { h, route, api, fmt, mount, poll, parseHash, setQuery } from './g1-core.js';
import {
  pageHead,
  card,
  chip,
  button,
  banner,
  empty,
  segmented,
  switchControl,
  modal,
  tag,
  toast,
  toastError,
  table,
  confirmDialog,
} from './g1-ui.js';
import {
  announce,
  D,
  sessionHref,
  severityChip,
  plural,
  ago,
  minutesWords,
  muted,
  facts,
  reasonDialog,
  countConfirm,
  SEVERITY_KIND,
  withLoading,
} from './g3-kit.js';

const DISPOSITIONS = [
  { value: 'acknowledged', label: 'I have seen it', variant: 'secondary' },
  { value: 'investigate', label: 'Look into it', variant: 'primary' },
  { value: 'dismissed', label: 'Nothing here', variant: 'tertiary' },
  { value: 'irrelevant', label: 'Not relevant', variant: 'tertiary' },
  { value: 'inconclusive', label: 'Cannot tell', variant: 'tertiary' },
];
const DISPOSITION_WORDS = {
  acknowledged: 'Acknowledge this alert',
  investigate: 'Look into this alert',
  dismissed: 'Mark this alert as nothing',
  irrelevant: 'Mark this alert as not relevant',
  inconclusive: 'Mark this alert as inconclusive',
};

let snoozeLimits = null;
async function limits() {
  if (!snoozeLimits) {
    try {
      snoozeLimits = (await api.get(`${D}/snooze-limits`, { quiet: true })).limits;
    } catch {
      snoozeLimits = { critical: 5, high: 15, medium: 30, low: 60, info: 60 };
    }
  }
  return snoozeLimits;
}

/* ───────── FE-DSK-232 snooze ───────── */
export async function snoozeAlert(alert, onDone) {
  const caps = await limits();
  const cap = caps[alert.severity] ?? 30;
  const options = [1, 2, 5, 10, 15, 30, 60].filter((m) => m <= cap);
  const choices = options.map((m) => ({
    value: String(m),
    label: `${m} minute${m === 1 ? '' : 's'}`,
  }));
  const res = await reasonDialog({
    title: `Snooze "${alert.title}"?`,
    intro: `It leaves your queue for a short time and comes back by itself. It is not resolved. A ${alert.severity} alert can be snoozed for ${cap} minutes at most.`,
    reasons: choices,
    reasonLabel: 'For how long',
    initialReason: String(Math.min(5, cap)),
    noteLabel: 'Why are you snoozing it?',
    noteRequiredFor: choices.map((c) => c.value),
    minNote: 5,
    confirmLabel: 'Snooze',
  });
  if (!res) return;
  try {
    const out = await api.post(`${D}/alerts/${alert.id}/snooze`, {
      minutes: Number(res.reason),
      reason: res.note,
    });
    toast(`Snoozed for ${out.minutes} minutes. It will come back by itself.`);
    announce(`Alert snoozed for ${out.minutes} minutes.`);
    onDone?.();
  } catch (e) {
    toastError(e);
  }
}

/* ───────── FE-DSK-230 detail drawer ───────── */
export async function openAlertDetail(alertId, onChanged) {
  const dlg = modal({
    title: 'Alert detail',
    side: true,
    size: 'lg',
    body: h('p', { class: 'muted' }, 'Loading the alert…'),
    actions: [],
  });
  let d;
  try {
    d = await api.get(`${D}/alerts/${alertId}/detail`);
  } catch (e) {
    mount(dlg.body, banner({ kind: 'bad', title: 'Could not load this alert', body: e.message }));
    return;
  }
  const quick = d.quickReasons;

  async function act(disposition) {
    const strong = disposition === 'dismissed' && d.rules.dismissNeedsNote;
    const reasons = (quick[disposition] || []).map((text) => ({ value: text, label: text }));
    const res = await reasonDialog({
      title: DISPOSITION_WORDS[disposition],
      intro: strong
        ? `This is a ${d.severity} alert, so say what you checked. At least ${d.rules.minimumNoteLength} characters.`
        : null,
      reasons,
      reasonLabel: 'A ready-made reason (or write your own below)',
      requireReason: false,
      noteLabel: strong ? 'What you checked' : 'A note (optional)',
      noteRequiredFor: strong ? [''] : [],
      minNote: d.rules.minimumNoteLength || 1,
      confirmLabel: DISPOSITION_WORDS[disposition].split(' ')[0],
    });
    if (!res) return;
    try {
      await api.post(`${D}/alerts/${alertId}/act`, {
        disposition,
        quickReason: res.reason || undefined,
        note: res.note || undefined,
      });
      toast('Done.');
      announce('The alert was updated.');
      dlg.close();
      onChanged?.();
    } catch (e) {
      toastError(e);
    }
  }

  const open = d.status === 'open' || d.status === 'acknowledged';
  mount(
    dlg.body,
    h(
      'div',
      { class: 'stack stack-4' },
      h(
        'div',
        { class: 'cluster between' },
        h(
          'div',
          {},
          h('h3', {}, d.title),
          h('p', { class: 'small muted' }, `${d.studentRef} · raised ${ago(d.at)}`),
        ),
        h(
          'div',
          { class: 'cluster cluster-2' },
          severityChip(d.severity),
          d.advisory ? chip('info', 'Advice only') : null,
          chip(open ? 'warn' : 'neutral', fmt.words(d.status)),
        ),
      ),
      d.snoozedUntil
        ? banner({
            kind: 'info',
            title: `Snoozed until ${fmt.time(d.snoozedUntil)}`,
            body: 'It is hidden from the queue until then.',
          })
        : null,
      card({
        title: 'What it may mean',
        body: facts([
          ['It may mean', d.means],
          ['It does not mean', d.doesNotMean],
          ['Do this first', d.firstStep],
        ]),
      }),
      d.observed.length
        ? card({
            title: 'What the system noticed',
            body: facts(d.observed.map((o) => [fmt.words(o.factor), String(o.value)])),
          })
        : null,
      card({
        title: 'Around that time',
        subtitle: 'Two minutes either side',
        body: d.around.length
          ? h(
              'ul',
              { class: 'g3-around' },
              d.around.map((e) =>
                h('li', {}, h('span', { class: 'num small muted' }, fmt.time(e.at)), ' ', e.words),
              ),
            )
          : muted('Nothing else was recorded in that window.'),
      }),
      d.sameKind.length
        ? card({
            title: `${plural(d.sameKind.length, 'earlier alert')} of the same kind`,
            body: h(
              'ul',
              { class: 'small' },
              d.sameKind.map((x) => h('li', {}, `${fmt.words(x.status)}, ${ago(x.at)}`)),
            ),
          })
        : null,
      d.otherOpen.length
        ? card({
            title: `${plural(d.otherOpen.length, 'other open alert')} on this session`,
            body: h(
              'ul',
              { class: 'small' },
              d.otherOpen.map((x) =>
                h('li', {}, h('span', {}, `${x.title} `), severityChip(x.severity)),
              ),
            ),
          })
        : null,
      d.resolution
        ? banner({
            kind: 'ok',
            title: `Looked at by ${d.resolution.by}`,
            body: d.resolution.note || 'No note was left.',
          })
        : null,
      open
        ? h(
            'div',
            { class: 'cluster' },
            DISPOSITIONS.map((x) =>
              button({ label: x.label, variant: x.variant, onClick: () => act(x.value) }),
            ),
            button({
              label: 'Snooze…',
              icon: 'clock',
              onClick: () =>
                snoozeAlert({ id: alertId, title: d.title, severity: d.severity }, () => {
                  dlg.close();
                  onChanged?.();
                }),
            }),
          )
        : null,
      h(
        'p',
        {},
        h('a', { href: sessionHref(d.sessionId), onClick: () => dlg.close() }, 'Open the session'),
      ),
    ),
  );
}

/* ───────── FE-DSK-272 mark a group of low alerts as seen ───────── */
async function markGroupSeen(scope, group, reload) {
  let plan;
  try {
    plan = await api.post(`${D}/alerts-bulk-seen/preview`, scope);
  } catch (e) {
    toastError(e);
    return;
  }
  if (!plan.eligible.length) {
    toast(plan.excluded[0]?.why || 'Nothing here can be marked seen together.', { kind: 'warn' });
    return;
  }
  const ok = await countConfirm({
    title: `Mark ${plural(plan.eligible.length, 'alert')} as seen?`,
    consequence:
      'They are marked "I have seen it", not dismissed. They stay on the session and a reviewer can still see them.',
    count: plan.eligible.length,
    noun: 'alerts',
    confirmLabel: 'Mark as seen',
    list: plan.excluded.length
      ? h(
          'p',
          { class: 'small' },
          `${plural(plan.excluded.length, 'alert')} stay in your queue: ${plan.excluded[0].why}`,
        )
      : null,
  });
  if (!ok) return;
  try {
    const r = await api.post(`${D}/alerts-bulk-seen`, { ...scope, expected: plan.eligible.length });
    toast(
      `${plural(r.marked, 'alert')} marked as seen.${r.failed.length ? ` ${r.failed.length} could not be.` : ''}`,
    );
    announce(`${plural(r.marked, 'alert')} marked as seen.`);
    reload();
  } catch (e) {
    toastError(e);
  }
}

/* ───────── FE-DSK-231 grouped queue ───────── */
function alertRow(a, reload) {
  return h(
    'li',
    { class: ['g3-alert-row', a.snoozed ? 'g3-snoozed' : ''] },
    h(
      'div',
      { class: 'g3-alert-main' },
      h('strong', {}, a.title),
      h('span', { class: 'small muted' }, ` ${a.studentRef} · ${ago(a.at)}`),
    ),
    h(
      'div',
      { class: 'cluster cluster-2' },
      severityChip(a.severity),
      a.snoozed ? chip('neutral', 'Snoozed') : null,
      button({
        label: 'Details',
        size: 'sm',
        variant: 'primary',
        onClick: () => openAlertDetail(a.id, reload),
      }),
      button({
        label: 'Seen',
        size: 'sm',
        onClick: async () => {
          try {
            await api.post(`${D}/alerts/${a.id}/act`, { disposition: 'acknowledged' });
            reload();
          } catch (e) {
            toastError(e);
          }
        },
      }),
      a.snoozed
        ? button({
            label: 'Bring back',
            size: 'sm',
            onClick: async () => {
              await api.del(`${D}/alerts/${a.id}/snooze`);
              reload();
            },
          })
        : button({
            label: 'Snooze',
            size: 'sm',
            variant: 'tertiary',
            onClick: () => snoozeAlert(a, reload),
          }),
    ),
  );
}

route('/desk/alerts', {
  title: 'Alerts',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-231',
  replaces: true,
  nav: {
    group: 'Live desk',
    label: 'Alerts',
    icon: 'bell',
    order: 6,
    badge: () => api.get(`${D}/alert-groups`, { quiet: true }).then((d) => d.total),
  },
  render(ctx) {
    const q = parseHash().query;
    const state = {
      by: q.by || 'candidate',
      severity: q.severity || '',
      snoozed: q.snoozed === '1',
    };
    const host = h('div', {});
    const load = () =>
      api.get(`${D}/alert-groups`, {
        query: {
          by: state.by === 'list' ? 'candidate' : state.by,
          severity: state.severity || undefined,
          snoozed: state.snoozed ? '1' : undefined,
        },
        signal: ctx.signal,
        quiet: true,
      });
    const view = withLoading(
      host,
      load,
      (d) => {
        if (!d.total) {
          return empty({
            icon: 'check',
            title: 'No open alerts',
            message: d.snoozedHidden
              ? `${plural(d.snoozedHidden, 'alert is', 'alerts are')} snoozed and will come back.`
              : 'Indicators are advice for a person to look at. None are waiting.',
          });
        }
        const reload = () => view.reload();
        if (state.by === 'list') {
          const flat = d.groups
            .flatMap((g) => g.alerts)
            .sort((x, y) => new Date(x.at) - new Date(y.at));
          return h(
            'ul',
            { class: 'g3-alert-list' },
            flat.map((a) => alertRow(a, reload)),
          );
        }
        return h(
          'div',
          { class: 'stack stack-3' },
          d.snoozedHidden
            ? h(
                'p',
                { class: 'small muted' },
                `${plural(d.snoozedHidden, 'alert is', 'alerts are')} snoozed and hidden.`,
              )
            : null,
          d.groups.map((g) =>
            h(
              'details',
              { class: 'card g3-group', open: g.worst === 'critical' || g.worst === 'high' },
              h(
                'summary',
                { class: 'g3-group-head' },
                h('strong', {}, g.label),
                h(
                  'span',
                  { class: 'cluster cluster-2' },
                  severityChip(g.worst),
                  chip('neutral', plural(g.count, 'alert')),
                  g.oldestMinutes ? tag(`oldest ${minutesWords(g.oldestMinutes)}`) : null,
                  state.by === 'kind' ? tag(plural(g.sessions, 'candidate')) : null,
                ),
              ),
              h(
                'ul',
                { class: 'g3-alert-list' },
                g.alerts.map((a) => alertRow(a, reload)),
              ),
              g.count > 1 && g.worst !== 'critical' && g.worst !== 'high'
                ? h(
                    'div',
                    { class: 'g3-group-foot' },
                    button({
                      label: `Mark these ${g.count} as seen together…`,
                      size: 'sm',
                      onClick: () =>
                        markGroupSeen(
                          state.by === 'kind' ? { ruleId: g.key } : { sessionId: g.sessionId },
                          g,
                          reload,
                        ),
                    }),
                  )
                : null,
            ),
          ),
        );
      },
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 8000, { signal: ctx.signal, immediate: false });

    const grouping = segmented({
      label: 'Group alerts',
      value: state.by,
      options: [
        { value: 'candidate', label: 'By candidate' },
        { value: 'kind', label: 'By kind' },
        { value: 'list', label: 'One list' },
      ],
      onChange: (v) => {
        state.by = v;
        setQuery({ by: v });
        view.reload();
      },
    });
    const severity = segmented({
      label: 'Severity',
      value: state.severity,
      options: [
        { value: '', label: 'All' },
        { value: 'critical', label: 'Critical' },
        { value: 'high', label: 'High' },
        { value: 'medium', label: 'Medium' },
        { value: 'low', label: 'Low' },
      ],
      onChange: (v) => {
        state.severity = v;
        setQuery({ severity: v || undefined });
        view.reload();
      },
    });
    const showSnoozed = switchControl({
      label: 'Show snoozed alerts',
      checked: state.snoozed,
      onChange: (on) => {
        state.snoozed = on;
        view.reload();
      },
    });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Alerts',
        lede: 'These are indicators, not findings. You decide what each one means. Snoozing hides one for a few minutes and does not resolve it.',
        actions: [
          button({ label: 'What does each kind mean?', icon: 'book', href: '#/desk/alert-guide' }),
          button({ label: 'My snoozed alerts', icon: 'clock', href: '#/desk/snoozed' }),
        ],
      }),
      h('div', { class: 'cluster' }, grouping, severity, showSnoozed),
      host,
    );
  },
});

/* ───────── FE-DSK-232 my snoozed alerts ───────── */
route('/desk/snoozed', {
  title: 'Snoozed alerts',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-232',
  render(ctx) {
    const host = h('div', {});
    const view = withLoading(
      host,
      () => api.get(`${D}/snoozed`, { signal: ctx.signal, quiet: true }),
      (d) =>
        table({
          caption: 'Alerts you have snoozed',
          columns: [
            { key: 'title', label: 'Alert' },
            { key: 'severity', label: 'Severity', render: (r) => severityChip(r.severity) },
            { key: 'reason', label: 'Why you snoozed it' },
            {
              key: 'secondsLeft',
              label: 'Comes back in',
              num: true,
              sort: true,
              render: (r) => fmt.duration(r.secondsLeft * 1000),
            },
            {
              key: 'act',
              label: '',
              render: (r) =>
                h(
                  'div',
                  { class: 'cluster cluster-2' },
                  button({
                    label: 'Details',
                    size: 'sm',
                    onClick: () => openAlertDetail(r.alertId, () => view.reload()),
                  }),
                  button({
                    label: 'Bring back now',
                    size: 'sm',
                    onClick: async () => {
                      await api.del(`${D}/alerts/${r.alertId}/snooze`);
                      view.reload();
                    },
                  }),
                ),
            },
          ],
          rows: d.items,
          empty: {
            icon: 'clock',
            title: 'Nothing is snoozed',
            message: 'When you snooze an alert it is listed here until it comes back.',
          },
        }),
      { signal: ctx.signal },
    );
    poll(() => view.reload(), 10000, { signal: ctx.signal, immediate: false });
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Snoozed alerts',
        lede: 'These are hidden from the queue for now. They come back on their own.',
      }),
      host,
    );
  },
});

/* ───────── FE-DSK-245 quick reference ───────── */
route('/desk/alert-guide', {
  title: 'What each alert means',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-245',
  nav: { group: 'Live desk', label: 'Alert guide', icon: 'book', order: 14 },
  render(ctx) {
    const host = h('div', {});
    withLoading(
      host,
      () => api.get(`${D}/alert-reference`, { signal: ctx.signal }),
      (d) =>
        h(
          'div',
          { class: 'stack stack-4' },
          banner({ kind: 'info', title: 'Read this first', body: d.reminder }),
          h(
            'div',
            { class: 'grid grid-auto' },
            d.cards.map((c) =>
              card({
                title: c.topic,
                actions: [
                  c.raisedLastWeek
                    ? chip(c.highestSeen ? 'warn' : 'neutral', `${c.raisedLastWeek} this week`)
                    : chip('neutral', 'None this week'),
                ],
                body: facts([
                  ['It may mean', c.means],
                  ['It does not mean', c.doesNotMean],
                  ['Do this first', c.firstStep],
                  ['Hand it up when', c.escalateWhen],
                ]),
              }),
            ),
          ),
          d.uncovered.length
            ? banner({
                kind: 'warn',
                title: 'Indicators with no card yet',
                body: `These kinds were raised but this guide has nothing written for them: ${d.uncovered.join(', ')}. Treat them as a prompt to look and tell your supervisor.`,
              })
            : null,
        ),
      { signal: ctx.signal },
    );
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'What each alert means',
        lede: 'A quick reference you can keep open next to the queue.',
      }),
      host,
    );
  },
});

/* ───────── FE-DSK-229 incident triage ───────── */
route('/desk/incident/:iid/triage', {
  title: 'Incident triage',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-229',
  render(ctx) {
    const iid = ctx.params.iid;
    const host = h('div', {});
    withLoading(
      host,
      () => api.get(`${D}/incidents/${iid}/triage-route`, { signal: ctx.signal }),
      (d) =>
        h(
          'div',
          { class: 'stack stack-4' },
          banner({
            kind: 'ok',
            title: `Case ${d.caseNo} is open`,
            body: `It was opened ${minutesWords(d.ageMinutes)} ago. ${d.note}`,
          }),
          card({
            title: 'Where it probably should go',
            actions: [chip('info', d.suggestedRoute.label)],
            body: h(
              'div',
              { class: 'stack stack-3' },
              h('p', {}, d.suggestedRoute.why),
              h(
                'ul',
                {},
                d.because.map((b) => h('li', {}, b)),
              ),
            ),
          }),
          card({
            title: 'What it rests on',
            body: facts([
              ['Kind of case', fmt.words(d.classification)],
              ['Status', fmt.words(d.status)],
              ['Events linked', String(d.linked.event || 0)],
              ['Alerts linked', String(d.linked.alert || 0)],
              ['Evidence linked', String(d.linked.evidence || 0)],
              d.triage ? ['Triage band', fmt.words(d.triage.band)] : ['Triage', 'Not done yet'],
            ]),
          }),
          card({
            title: 'All the routes',
            body: h(
              'ul',
              { class: 'stack stack-2' },
              d.allRoutes.map((r) =>
                h(
                  'li',
                  {},
                  h('strong', {}, r.label),
                  ' ',
                  h('span', { class: 'small muted' }, r.why),
                ),
              ),
            ),
          }),
        ),
      { signal: ctx.signal },
    );
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({
        title: 'Incident triage',
        lede: 'This is a suggestion. Opening this page does not assign the case to anyone.',
        back: { href: '#/desk/board', label: 'Live board' },
      }),
      host,
    );
  },
});
