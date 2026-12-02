// MEASUR Proctoring frontend, Batch G6: Staffing plan (FE-PLN-001) and Review turnaround (FE-PLN-002).
// Two screens for features that did not exist in any earlier batch, found by comparing the register with what proctoring providers publish:
//  - Staffing plan: invigilators were only ever recorded against live sessions, so nobody could see before an exam whether there would be
//    enough of them. This shows each exam opening soon with how many candidates are enrolled, who is rostered, and how many more are needed at the ratio chosen.
//  - Review turnaround: a case had only the deadlines the candidate sees. This gives each exam a tier (urgent, priority, standard) that says how fast a
//    case must be decided, and a board of what is overdue, what is about to be, and how often decisions were on time.
// Loaded for supervisors, exam officers and reviewers as well as administrators, so it imports only from g6-kit.js and never from an admin-only module.
import {
  route,
  h,
  api,
  auth,
  fmt,
  button,
  chip,
  banner,
  toast,
  card,
  pageHead,
  tabs,
  table,
  kv,
  drawer,
  timeline,
  when,
  whenBoth,
  figures,
  dialogForm,
  confirmDialog,
  region,
  findings,
  detailButton,
  words,
  plural,
  act,
  inDialog,
  empty,
  refCell,
  whatThisIs,
  gauge,
  announce,
  segmented,
  percent,
} from './g6-kit.js';

const PLAN_ROLES = ['supervisor', 'exam_officer', 'admin'];
const TURN_ROLES = ['exam_officer', 'supervisor', 'reviewer', 'admin'];

/* ═══════════════════════════ staffing ═══════════════════════════ */
const STAFF_STATE = {
  covered: ['ok', 'Enough people'],
  short: ['warn', 'Not enough people'],
  no_staff: ['bad', 'Nobody rostered'],
  no_candidates: ['neutral', 'Nobody enrolled'],
};
const staffChip = (s) => {
  const [tone, text] = STAFF_STATE[s] || ['neutral', words(s)];
  return chip(tone, text);
};

const opensWord = (m) => {
  if (m <= 0) return 'Open now';
  if (m < 60) return `Opens in ${plural(m, 'minute')}`;
  if (m < 48 * 60) return `Opens in ${plural(Math.round(m / 60), 'hour')}`;
  return `Opens in ${plural(Math.round(m / 1440), 'day')}`;
};

function staffingPage(ctx) {
  const canManage = auth.hasRole('supervisor', 'admin');
  const state = { days: 7 };
  const holder = h('div', { class: 'g6-region' });
  const draw = () => {
    holder.replaceChildren(
      region(ctx, {
        every: 60000,
        load: () => api.get(`/v1/g6/staffing?days=${state.days}`, { signal: ctx.signal, quiet: true }),
        isEmpty: (d) => !d.exams.length,
        emptyState: { icon: 'users', title: 'No exam is open or opening soon', message: `Nothing is scheduled in the next ${plural(state.days, 'day')}. Choose a longer period above.` },
        render: (d, helpers, host) => {
          const reload = () => host.reload();
          const addPerson = async (e) => {
            const done = await dialogForm({
              title: `Roster an invigilator for ${e.title}`,
              description: 'Write the name the invigilator signs in with. They will see the exam on their desk once candidates start.',
              submitLabel: 'Add to the roster',
              fields: [{ name: 'person', label: 'Who', type: 'text', required: true, minLength: 3, maxLength: 80, hint: 'The invigilator’s sign-in name.' }],
              onSubmit: async (v) => {
                try {
                  await inDialog('staffing.manage', () => api.post(`/v1/g6/staffing/exams/${encodeURIComponent(e.examId)}/staff`, { person: v.person.trim() }, { quiet: true }));
                } catch (err) {
                  if (err.code === 'already_rostered') throw new Error(`${v.person.trim()} is already on this exam’s roster.`);
                  throw err;
                }
                return true;
              },
            });
            if (done) { toast('Added to the roster.'); announce('Added to the roster'); await reload(); }
          };
          const removePerson = async (e, person) => {
            const ok = await confirmDialog({ title: `Take ${person} off ${e.title}?`, consequence: 'They stay on any live session they are already watching. Only the plan changes.', confirmLabel: 'Take off the roster' });
            if (!ok) return;
            await act(() => api.del(`/v1/g6/staffing/exams/${encodeURIComponent(e.examId)}/staff?person=${encodeURIComponent(person)}`, { quiet: true }), { success: 'Taken off the roster.', reload });
          };
          const setRatio = async (e) => {
            const done = await dialogForm({
              title: `How many candidates for each invigilator, ${e.title}?`,
              description: `The usual figure for remote proctoring is ${d.limits.defaultRatio}. Fewer is stricter and needs more people.`,
              submitLabel: 'Save',
              initial: { ratio: String(e.ratio) },
              fields: [{ name: 'ratio', label: 'Candidates for each invigilator', type: 'number', required: true, min: d.limits.min, max: d.limits.max, step: 1, hint: `A whole number from ${d.limits.min} to ${d.limits.max}.` }],
              onSubmit: async (v) => {
                await inDialog('staffing.manage', () => api.put(`/v1/g6/staffing/exams/${encodeURIComponent(e.examId)}/target`, { candidatesPerInvigilator: Number(v.ratio) }, { quiet: true }));
                return true;
              },
            });
            if (done) { toast('Saved.'); await reload(); }
          };
          const t = d.totals;
          return h(
            'div',
            { class: 'stack stack-5' },
            t.short ? banner({ kind: 'warn', title: `${plural(t.short, 'exam')} short of invigilators`, body: `${plural(t.missingInvigilators, 'more invigilator')} needed across them, at the ratios chosen.`, live: false }) : banner({ kind: 'ok', title: 'Every exam in this period has enough invigilators rostered', live: false }),
            figures([{ label: 'Exams in the period', value: String(t.exams) }, { label: 'Short', value: String(t.short), tone: t.short ? 'warn' : 'ok' }, { label: 'More people needed', value: String(t.missingInvigilators), tone: t.missingInvigilators ? 'bad' : 'ok' }]),
            h(
              'div',
              { class: 'g6-staff-list' },
              d.exams.map((e) =>
                card({
                  title: e.title,
                  subtitle: `${opensWord(e.opensInMinutes)}. ${fmt.dateTime ? fmt.dateTime(e.opensAt) : e.opensAt}`,
                  actions: [staffChip(e.state)],
                  body: h(
                    'div',
                    { class: 'stack stack-5' },
                    figures([
                      { label: 'Candidates enrolled', value: String(e.expected) },
                      { label: 'Invigilators on hand', value: String(e.onHand), tone: e.shortfall ? 'warn' : undefined },
                      { label: 'Needed', value: String(e.needed), hint: e.spareRecommended ? 'Includes one spare, so one absence does not break the ratio.' : `At ${e.ratio} for each invigilator.` },
                      { label: 'Short by', value: String(e.shortfall), tone: e.shortfall ? 'bad' : 'ok' },
                    ]),
                    e.expected && e.onHand ? h('p', { class: ['small', e.actualRatio > e.ratio ? 'g6-over' : ''] }, e.actualRatio > e.ratio ? `With the people on hand each invigilator would watch ${e.actualRatio} candidates, over the ${e.ratio} chosen.` : `With the people on hand each invigilator would watch ${e.actualRatio} candidates, within the ${e.ratio} chosen.`) : null,
                    e.shortfall ? whatThisIs(`Add ${plural(e.shortfall, 'more invigilator')} or loosen the ratio. With the people on hand each would watch ${e.actualRatio ?? 'all'} candidates.`, { kind: 'warn' }) : null,
                    h('h4', {}, 'Rostered'),
                    e.rostered.length
                      ? h('ul', { class: 'g6-staff-people' }, e.rostered.map((r) => h('li', {}, h('strong', {}, r.person), h('span', { class: 'small muted' }, ` added by ${r.addedBy}`), canManage ? button({ label: 'Remove', size: 'sm', onClick: () => removePerson(e, r.person) }) : null)))
                      : h('p', { class: 'muted' }, 'Nobody has been rostered yet.'),
                    e.assignedLive.length
                      ? h('div', { class: 'stack' }, h('h4', {}, 'Watching sessions now'), table({ caption: `Invigilators watching sessions of ${e.title}`, columns: [{ key: 'person', label: 'Invigilator', render: (r) => h('strong', {}, r.person) }, { key: 'sessions', label: 'Sessions', num: true }, { key: 'overloaded', label: 'Load', render: (r) => (r.overloaded ? chip('bad', 'Too many') : chip('ok', 'Fine')) }], rows: e.assignedLive }))
                      : null,
                    canManage ? h('div', { class: 'g6-actions-row' }, button({ label: 'Roster an invigilator', variant: 'primary', icon: 'plus', onClick: () => addPerson(e) }), button({ label: `Change the ratio (${e.ratio})`, onClick: () => setRatio(e) })) : null,
                  ),
                }),
              ),
            ),
          );
        },
      }),
    );
  };
  draw();
  return h(
    'div',
    { class: 'stack stack-5' },
    pageHead({ title: 'Staffing plan', lede: 'For every exam opening soon: how many candidates are enrolled, who is rostered to invigilate, and how many more are needed.' }),
    whatThisIs('Enough invigilators is decided before candidates arrive, not after. The ratio is the number of candidates one invigilator can watch properly. When three or more are needed one spare is added, because one absence would otherwise put the exam over ratio.'),
    segmented({ label: 'Look ahead', options: [{ value: '1', label: 'Today' }, { value: '7', label: '7 days' }, { value: '14', label: '14 days' }, { value: '30', label: '30 days' }], value: '7', onChange: (v) => { state.days = Number(v); draw(); } }),
    holder,
  );
}

route('/planning/staffing', {
  title: 'Staffing plan',
  roles: PLAN_ROLES,
  code: 'FE-PLN-001',
  nav: { group: 'Planning', label: 'Staffing plan', icon: 'users', order: 1, groupOrder: 3 },
  render: (ctx) => staffingPage(ctx),
});

/* ═══════════════════════════ review turnaround ═══════════════════════════ */
const CASE_STATE = { overdue: ['bad', 'Overdue'], due_soon: ['warn', 'Due soon'], on_track: ['ok', 'On track'] };
const caseChip = (s) => {
  const [tone, text] = CASE_STATE[s] || ['neutral', words(s)];
  return chip(tone, text);
};
const left = (m) => {
  const a = Math.abs(m);
  const t = a < 60 ? plural(a, 'minute') : a < 48 * 60 ? `${Math.round(a / 60)} hours` : `${Math.round(a / 1440)} days`;
  return m < 0 ? `${t} late` : `${t} left`;
};
const CASE_STATUS = { open: 'Open', assigned: 'Assigned', under_review: 'Under review', awaiting_candidate: 'Waiting for the candidate' };

async function showHistory(exam) {
  const r = await api.get(`/v1/g6/turnaround/exams/${encodeURIComponent(exam.examId)}/history`, { quiet: true });
  drawer({
    title: `Tier history: ${exam.title}`,
    description: 'Every time the tier was changed, newest first, with the reason given.',
    size: 'lg',
    body: r.history.length ? timeline(r.history.map((x) => ({ at: x.setAt, title: `${words(x.tier)} (${x.hours} hours)`, body: `${x.setBy}: ${x.reason}` })), { empty: 'Never changed.' }) : h('p', { class: 'muted' }, 'The tier has never been set, so the default applies.'),
  });
}

function turnaroundPage(ctx) {
  const canManage = auth.hasRole('exam_officer', 'admin');
  const host = region(ctx, {
    every: 60000,
    load: () => api.get('/v1/g6/turnaround', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const reload = () => host.reload();
      const examTitle = new Map(d.exams.map((e) => [e.examId, e.title]));
      const setTier = async (e) => {
        const done = await dialogForm({
          title: `How fast must cases of ${e.title} be decided?`,
          description: 'This applies to every case of this exam, including ones already open. The reason is kept.',
          submitLabel: 'Save the tier',
          initial: { tier: e.tier },
          fields: [
            { name: 'tier', label: 'Tier', type: 'select', required: true, options: d.tiers.map((t) => ({ value: t.id, label: `${t.name}: within ${t.hours} hours` })) },
            { name: 'reason', label: 'Why', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 300, hint: 'At least 10 characters. For example “licensing exam, results needed the same day”.' },
          ],
          onSubmit: async (v) => {
            await inDialog('turnaround.manage', () => api.put(`/v1/g6/turnaround/exams/${encodeURIComponent(e.examId)}/tier`, { tier: v.tier, reason: v.reason.trim() }, { quiet: true }));
            return true;
          },
        });
        if (done) { toast('Tier saved.'); announce('Tier saved'); await reload(); }
      };
      const t = d.totals;
      return h(
        'div',
        { class: 'stack stack-5' },
        t.overdue ? banner({ kind: 'bad', title: `${plural(t.overdue, 'case')} overdue`, body: 'A candidate is waiting for a decision that should already have been made. Start with the first case below.', live: false }) : t.dueSoon ? banner({ kind: 'warn', title: `${plural(t.dueSoon, 'case')} due soon`, live: false }) : banner({ kind: 'ok', title: t.waiting ? 'Every waiting case is on track' : 'No case is waiting for a decision', live: false }),
        figures([{ label: 'Waiting for a decision', value: String(t.waiting) }, { label: 'Overdue', value: String(t.overdue), tone: t.overdue ? 'bad' : 'ok' }, { label: 'Due soon', value: String(t.dueSoon), tone: t.dueSoon ? 'warn' : 'ok' }]),
        whatThisIs('Each exam has a tier that says how long the institution gives itself to decide a case, counted from when the case was opened. A candidate flagged on an exam that decides a licence cannot wait three days, so tiers differ by exam.'),
        card({
          title: 'The tiers',
          body: h('div', { class: 'g6-tools' }, d.tiers.map((x) => h('div', { class: 'g6-fact' }, h('strong', { class: 'g6-fact-value' }, `${x.name}: ${x.hours} hours`), h('span', { class: 'small muted' }, x.blurb)))),
        }),
        card({
          title: 'Cases waiting for a decision',
          subtitle: 'Most urgent first.',
          body: d.cases.length
            ? table({ caption: 'Cases waiting for a decision', pageSize: 20, columns: [{ key: 'caseNo', label: 'Case', sort: true, render: (c) => h('strong', {}, c.caseNo) }, { key: 'examId', label: 'Exam', sort: true, render: (c) => examTitle.get(c.examId) || c.examId }, { key: 'status', label: 'State', render: (c) => chip('neutral', CASE_STATUS[c.status] || words(c.status)) }, { key: 'assignee', label: 'With', render: (c) => (c.assignee ? refCell(c.assignee) : chip('warn', 'Nobody')) }, { key: 'tier', label: 'Tier', render: (c) => words(c.tier) }, { key: 'minutesLeft', label: 'Time', sort: true, render: (c) => h('span', {}, caseChip(c.state), ' ', h('span', { class: 'small' }, left(c.minutesLeft))) }], rows: d.cases, initialSort: { key: 'minutesLeft', dir: 'asc' } })
            : h('p', { class: 'g6-clean' }, 'No case is waiting for a decision.'),
        }),
        card({
          title: 'By exam',
          subtitle: 'The share of decisions made within the tier over the last 30 days.',
          body: d.exams.length
            ? table({
                caption: 'Turnaround by exam',
                columns: [
                  { key: 'title', label: 'Exam', sort: true, render: (e) => h('div', { class: 'g6-stack-tight' }, h('strong', {}, e.title), e.tierIsDefault ? h('span', { class: 'small muted' }, 'Default tier') : null) },
                  { key: 'tier', label: 'Tier', render: (e) => chip(e.tier === 'urgent' ? 'bad' : e.tier === 'priority' ? 'warn' : 'neutral', `${words(e.tier)}, ${e.hours} h`) },
                  { key: 'waiting', label: 'Waiting', num: true, sort: true },
                  { key: 'overdue', label: 'Overdue', num: true, sort: true, render: (e) => (e.overdue ? chip('bad', String(e.overdue)) : '0') },
                  { key: 'oldestWaitingMinutes', label: 'Longest wait', num: true, render: (e) => (e.waiting ? left(-e.oldestWaitingMinutes).replace(' late', '') : '—') },
                  { key: 'onTimePercent', label: 'Decided on time', num: true, sort: true, render: (e) => (e.onTimePercent == null ? h('span', { class: 'faint' }, 'No decisions yet') : chip(e.onTimePercent >= 90 ? 'ok' : e.onTimePercent >= 70 ? 'warn' : 'bad', `${e.onTimePercent}% of ${e.decided30d}`)) },
                  { key: 'actions', label: '', render: (e) => h('span', { class: 'cluster' }, canManage ? button({ label: 'Change tier', size: 'sm', onClick: () => setTier(e) }) : null, button({ label: 'History', size: 'sm', onClick: () => showHistory(e) })) },
                ],
                rows: d.exams,
              })
            : empty({ icon: 'clock', title: 'No exam has a tier or a case yet', message: 'An exam appears here once it has a case, or once someone sets its tier.' }),
        }),
      );
    },
  });
  return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Review turnaround', lede: 'How fast cases must be decided, which are late, and how often decisions were on time.' }), host);
}

route('/planning/turnaround', {
  title: 'Review turnaround',
  roles: TURN_ROLES,
  code: 'FE-PLN-002',
  nav: { group: 'Planning', label: 'Review turnaround', icon: 'clock', order: 2, groupOrder: 3 },
  render: (ctx) => turnaroundPage(ctx),
});
