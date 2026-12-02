// MEASUR Proctoring frontend, Batch G6: AI controls (FE-OPS-010), Model drift (FE-OPS-024) and Threshold history (FE-ADM-060).
// They replace three generated pages. The generated AI controls page asked the administrator to type the name of the AI ability
// to switch off, although the one place that matters most in an emergency should show every ability with its state and a single
// button. The generated drift page sent a "metric" and a "value", but the server builds a baseline from a window of dates with at
// least 50 recorded observations, so neither of its two actions could succeed. The threshold page needed a rule name typed from
// memory. G6 adds two small backend reads (the list of abilities that can be switched, and the list of rules that have thresholds).
import {
  route,
  h,
  api,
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
  ADMIN,
  when,
  whenBoth,
  statusPill,
  figures,
  perform,
  inDialog,
  dialogForm,
  confirmDialog,
  region,
  findings,
  verdict,
  detailButton,
  panelTitle,
  note,
  words,
  plural,
  percent,
  act,
  segmented,
  empty,
  refCell,
  whatThisIs,
  gauge,
} from './g6-kit.js';
import { lineChart, barChart } from './g1-charts.js';

/* ───────────── plain words ───────────── */
const ABILITY = {
  all: { name: 'All AI abilities at once', what: 'Every advisory AI indicator stops. Use this when you do not trust any of them.' },
  face_presence: { name: 'Is a face in view', what: 'Warns when no face is seen on the camera.' },
  face_count: { name: 'More than one face', what: 'Warns when more than one face is seen.' },
  head_pose: { name: 'Where the head is turned', what: 'Warns when the candidate looks away for a long time.' },
  obstruction: { name: 'Camera blocked', what: 'Warns when the camera looks covered or dark.' },
};
const abilityName = (c) => ABILITY[c]?.name || words(c);

const MODEL_STATE = {
  healthy: ['ok', 'Working'],
  degraded: ['warn', 'Slow or failing sometimes'],
  down: ['bad', 'Not answering'],
  unknown: ['neutral', 'Not checked yet'],
};
const modelState = (s) => {
  const [tone, text] = MODEL_STATE[s] || ['neutral', words(s)];
  return chip(tone, text);
};

const PSI = {
  stable: ['ok', 'Steady', 'The model is behaving as it did when the baseline was taken.'],
  watch: ['warn', 'Starting to differ', 'Worth watching. Look again in a few days.'],
  drifted: ['bad', 'Has changed', 'The model now behaves clearly differently from the baseline. Ask whoever owns it to review it before the next exam.'],
  insufficient_data: ['neutral', 'Not enough data', 'Too few readings in the window to say anything yet.'],
};
const psiChip = (s) => {
  const [tone, text] = PSI[s] || ['neutral', words(s)];
  return chip(tone, text);
};

const GROUP_WORDS = {
  with_accommodation: 'Candidates with an accommodation',
  without_accommodation: 'Candidates without one',
};
const groupWord = (g) => GROUP_WORDS[g] || words(g);

/* ═══════════════════════════ AI controls ═══════════════════════════ */

async function flip(ability, current, reload) {
  const turningOff = !current?.disabled;
  const done = await dialogForm({
    title: turningOff ? `Switch off “${abilityName(ability)}”?` : `Switch “${abilityName(ability)}” back on?`,
    description: turningOff
      ? 'Candidates’ sessions, evidence, timers and human invigilation are not affected. Only this AI indicator stops.'
      : 'The indicator starts again at once for every exam that uses it.',
    submitLabel: turningOff ? 'Switch off' : 'Switch on',
    danger: turningOff,
    fields: [{ name: 'reason', label: 'Why', type: 'textarea', rows: 3, required: true, minLength: 10, maxLength: 300, hint: 'At least 10 characters. It is written to the audit log and shown to the next person.' }],
    onSubmit: async (v) => {
      await inDialog('ai.kill_switch', () => api.put(`/v1/admin/ai/kill-switches/${encodeURIComponent(ability)}`, { disabled: turningOff, reason: v.reason.trim() }, { quiet: true }));
      return true;
    },
  });
  if (done) {
    toast(turningOff ? 'Switched off.' : 'Switched on.');
    await reload();
  }
}

function switchesTab(ctx) {
  const host = region(ctx, {
    every: 30000,
    load: () => api.get('/v1/admin/ai/kill-switches', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const state = new Map((d.switches || []).map((s) => [s.capability, s]));
      const abilities = d.abilities?.length ? d.abilities : ['all', ...state.keys()];
      const off = abilities.filter((a) => state.get(a)?.disabled);
      return h(
        'div',
        { class: 'stack stack-5' },
        off.length
          ? banner({ kind: 'warn', title: off.includes('all') ? 'All AI indicators are switched off' : `${plural(off.length, 'AI indicator')} switched off`, body: 'Human invigilators and reviewers still see everything else. Nothing here stops an exam.', live: false })
          : banner({ kind: 'ok', title: 'Every AI indicator is on', body: 'AI indicators only advise. A person always decides.', live: false }),
        h(
          'div',
          { class: 'g6-switches' },
          abilities.map((a) => {
            const s = state.get(a);
            const disabled = !!s?.disabled;
            return card({
              title: abilityName(a),
              subtitle: ABILITY[a]?.what,
              actions: [chip(disabled ? 'bad' : 'ok', disabled ? 'Off' : 'On')],
              body: h(
                'div',
                { class: 'stack' },
                s ? h('p', { class: 'small' }, `${disabled ? 'Switched off' : 'Switched on'} ${fmt.relative ? fmt.relative(s.changed_at) : ''} by `, refCell(s.changed_by), s.reason ? `. “${s.reason}”` : '') : h('p', { class: 'small muted' }, 'Never switched off.'),
                button({ label: disabled ? 'Switch on' : 'Switch off', variant: disabled ? 'primary' : 'danger', onClick: () => flip(a, s, () => host.reload()) }),
              ),
            });
          }),
        ),
      );
    },
  });
  return host;
}

function healthTab(ctx) {
  return region(ctx, {
    every: 20000,
    load: async () => {
      const [health, queue, errors] = await Promise.all([api.get('/v1/admin/b7/ai/health', { signal: ctx.signal, quiet: true }), api.get('/v1/admin/b7/ai/queue', { signal: ctx.signal, quiet: true }), api.get('/v1/admin/b7/ai/errors', { signal: ctx.signal, quiet: true })]);
      return { health, queue, errors };
    },
    render: ({ health, queue, errors }) => {
      const models = health.models || [];
      const spikes = errors.spikes || [];
      const down = models.filter((m) => m.state === 'down');
      return h(
        'div',
        { class: 'stack stack-5' },
        down.length ? banner({ kind: 'bad', title: `${plural(down.length, 'model')} not answering`, body: `${down.map((m) => m.model).join(', ')}. AI indicators from them are missing; invigilators see nothing wrong with the candidate.`, live: false }) : null,
        figures([
          { label: 'Models checked', value: String(models.length) },
          { label: 'Not well', value: String(models.filter((m) => m.state !== 'healthy' && m.state !== 'unknown').length), tone: models.some((m) => m.state === 'down') ? 'bad' : models.some((m) => m.state === 'degraded') ? 'warn' : 'ok' },
          { label: 'Failing more than usual', value: String(spikes.length), tone: spikes.length ? 'warn' : 'ok' },
        ]),
        card({
          title: 'Are the models answering?',
          body: models.length
            ? table({ caption: 'Model health', columns: [{ key: 'model', label: 'Model', render: (r) => h('strong', {}, r.model) }, { key: 'state', label: 'Now', render: (r) => modelState(r.state) }, { key: 'consecutiveFailures', label: 'Failed in a row', num: true }], rows: models })
            : h('p', { class: 'muted' }, 'No model has been checked yet. Checks run on their own once a model is in use.'),
        }),
        card({
          title: 'Work waiting for the models',
          subtitle: 'AI indicators are worked out in the background so a slow model never slows an exam.',
          body: h(
            'div',
            { class: 'stack' },
            gauge({ label: 'Running now', value: queue.running, max: queue.limit || 1, warnAt: 0.8, badAt: 1, hint: `Up to ${queue.limit} at a time.` }),
            gauge({ label: 'Waiting in line', value: queue.queued, max: queue.maxQueue || 1, warnAt: 0.3, badAt: 0.7, hint: `Room for ${queue.maxQueue}.` }),
            queue.dropped ? whatThisIs(`${plural(queue.dropped, 'job')} were dropped because the line was full. Candidates were not affected; some AI indicators were never produced.`, { kind: 'warn' }) : null,
            Object.keys(queue.byClass || {}).length ? table({ caption: 'Waiting work by kind', columns: [{ key: 'name', label: 'Kind', render: (r) => abilityName(r.name) }, { key: 'n', label: 'Waiting', num: true }], rows: Object.entries(queue.byClass).map(([name, n]) => ({ name, n })) }) : null,
          ),
        }),
        card({
          title: 'Models failing more than usual',
          subtitle: 'Flagged when a model fails at least 5% of the time and twice as often as before, or more than 25% of the time.',
          body: spikes.length ? table({ caption: 'Failing models', columns: [{ key: 'model', label: 'Model', render: (r) => h('strong', {}, r.model) }, { key: 'rate', label: 'Failing now', num: true, render: (r) => percent(r.rate ?? r.failureRate ?? r.current) }, { key: 'prev', label: 'Before', num: true, render: (r) => percent(r.previous ?? r.previousRate ?? r.prev) }, { key: 'detail', label: '', render: (r) => detailButton(r.model, r, 'Detail') }], rows: spikes }) : h('p', { class: 'g6-clean' }, 'No model is failing more than usual.'),
        }),
      );
    },
  });
}

function groupTable(title, block) {
  const groups = block?.groups || [];
  return card({
    title,
    body: groups.length
      ? h(
          'div',
          { class: 'stack' },
          !block.sufficientData ? whatThisIs('There is not yet enough reviewed data to compare groups. Groups with fewer than 20 reviewed alerts are shown but never judged.', { kind: 'info' }) : null,
          table({
            caption: title,
            columns: [
              { key: 'group', label: 'Group', render: (r) => h('strong', {}, groupWord(r.group)) },
              { key: 'n', label: 'Reviewed alerts', num: true, sort: true, render: (r) => String(r.n ?? r.total ?? r.judgedCount ?? '—') },
              { key: 'falsePositiveRate', label: 'Dismissed as nothing', num: true, sort: true, render: (r) => (r.falsePositiveRate == null ? '—' : percent(r.falsePositiveRate)) },
              { key: 'ratioToBest', label: 'Compared with the best group', num: true, render: (r) => (r.ratioToBest == null ? '—' : `${r.ratioToBest}×`) },
              { key: 'flagged', label: 'Verdict', render: (r) => (!r.judged ? chip('neutral', 'Too few to judge') : r.flagged ? chip('bad', 'Uneven: review thresholds') : chip('ok', 'Even')) },
            ],
            rows: groups,
          }),
        )
      : h('p', { class: 'muted' }, 'No reviewed alerts yet.'),
  });
}

function fairnessTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/admin/b7/ai/fairness', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const flagged = [...(d.byAccommodation?.flagged || []), ...(d.byProfile?.flagged || [])];
      return h(
        'div',
        { class: 'stack stack-5' },
        flagged.length ? banner({ kind: 'warn', title: 'Some groups get more false alarms than others', body: `${flagged.map(groupWord).join(', ')}. Reviewers should look at the thresholds. This does not mean anyone did anything wrong.`, live: false }) : null,
        whatThisIs(d.note || 'AI indicators only advise. A group that gets more false alarms than the best group should have its thresholds looked at.'),
        groupTable('By accommodation', d.byAccommodation),
        groupTable('By exam profile', d.byProfile),
      );
    },
  });
}

const CAL_WORDS = { no_data: ['neutral', 'No data yet'], well_calibrated: ['ok', 'Confidence matches reality'], acceptable: ['info', 'Close enough'], poorly_calibrated: ['bad', 'Confidence does not match reality'] };

function calibrationTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/admin/b7/ai/calibration', { signal: ctx.signal, quiet: true }),
    render: (c) => {
      const [tone, text] = CAL_WORDS[c.level] || ['neutral', words(c.level)];
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Reviewed alerts', value: String(c.samples) },
          { label: 'Verdict', value: text, tone: tone === 'info' ? undefined : tone },
          { label: 'Average gap', value: c.ece == null ? '—' : percent(c.ece), hint: 'How far confidence is from how often it was right.' },
          { label: 'Over-confident bands', value: String(c.overconfident), tone: c.overconfident ? 'warn' : 'ok' },
        ]),
        whatThisIs('When a model says it is 80% sure, it should be right about 80% of the time. A model that says 90% and is right half the time makes reviewers chase false alarms.'),
        c.note ? whatThisIs(c.note, { kind: 'warn' }) : null,
        c.table?.length
          ? card({
              title: 'Stated confidence against how often it was right',
              body: h(
                'div',
                { class: 'stack' },
                barChart({ label: 'Observed accuracy by confidence band', unit: '%', data: c.table.map((r) => ({ label: `${Math.round(r.from * 100)}–${Math.round(r.to * 100)}%`, value: Math.round(r.observedAccuracy * 100) })) }),
                table({
                  caption: 'Confidence bands',
                  columns: [
                    { key: 'from', label: 'Model said', render: (r) => `${Math.round(r.from * 100)} to ${Math.round(r.to * 100)}%` },
                    { key: 'count', label: 'Alerts', num: true },
                    { key: 'meanConfidence', label: 'Average confidence', num: true, render: (r) => percent(r.meanConfidence) },
                    { key: 'observedAccuracy', label: 'Right', num: true, render: (r) => percent(r.observedAccuracy) },
                    { key: 'gap', label: 'Gap', num: true, render: (r) => chip(r.gap > 0.1 ? 'warn' : 'neutral', `${r.gap > 0 ? '+' : ''}${(r.gap * 100).toFixed(0)} points`) },
                  ],
                  rows: c.table,
                }),
              ),
            })
          : null,
      );
    },
  });
}

function costTab(ctx) {
  const state = { by: 'exam' };
  const holder = h('div', {});
  const draw = () => {
    holder.replaceChildren(
      region(ctx, {
        load: async () => ({ cost: await api.get(`/v1/admin/b7/ai/cost?by=${state.by}`, { signal: ctx.signal, quiet: true }), audit: await api.get('/v1/admin/b7/ai/minimisation-audit', { signal: ctx.signal, quiet: true }) }),
        render: ({ cost, audit }) =>
          h(
            'div',
            { class: 'stack stack-5' },
            figures([
              { label: 'Total cost', value: cost.ratesConfigured ? String(cost.total) : 'No prices set', hint: cost.ratesConfigured ? undefined : 'Set PROCTOR_AI_RATES to price calls.', tone: cost.ratesConfigured ? undefined : 'warn' },
              { label: 'Calls counted', value: String(cost.rows.reduce((n, r) => n + r.calls, 0)) },
              { label: 'Events checked for extra data', value: String(audit.examined) },
              { label: 'Holding more than needed', value: String(audit.violations), tone: audit.violations ? 'bad' : 'ok' },
            ]),
            card({
              title: 'What AI use costs',
              body: cost.rows.length
                ? table({ caption: 'AI cost', columns: [{ key: 'key', label: { exam: 'Exam', model: 'Model', capability: 'Ability' }[state.by], sort: true, render: (r) => h('strong', {}, r.key) }, { key: 'calls', label: 'Calls', num: true, sort: true }, { key: 'units', label: 'Units used', num: true, sort: true }, { key: 'cost', label: 'Cost', num: true, sort: true, render: (r) => (cost.ratesConfigured ? String(r.cost) : '—') }], rows: cost.rows })
                : h('p', { class: 'muted' }, 'No AI call has been counted yet.'),
            }),
            card({
              title: 'Is the service keeping only what it needs?',
              subtitle: 'Events from AI models should hold a confidence figure and nothing else. Anything more, such as a picture or a name, is a breach of the rule.',
              body: audit.violations
                ? table({ caption: 'Events holding more than they should', columns: [{ key: 'sessionId', label: 'Session', render: (r) => refCell(r.sessionId) }, { key: 'type', label: 'Event', render: (r) => words(r.type) }, { key: 'keys', label: 'Extra data found', render: (r) => h('span', { class: 'g6-needs' }, r.keys.map((k) => h('code', {}, k))) }], rows: audit.sample })
                : h('p', { class: 'g6-clean' }, `${plural(audit.examined, 'event')} checked. Nothing extra was kept.`),
            }),
          ),
      }),
    );
  };
  draw();
  return h('div', { class: 'stack stack-5' }, segmented({ label: 'Group cost by', options: [{ value: 'exam', label: 'Exam' }, { value: 'model', label: 'Model' }, { value: 'capability', label: 'Ability' }], value: 'exam', onChange: (v) => { state.by = v; draw(); } }), holder);
}

route('/admin/platform/ai-controls', {
  replaces: true,
  title: 'AI controls',
  roles: ADMIN,
  code: 'FE-OPS-010',
  nav: { group: 'Platform', label: 'AI controls', icon: 'brain', order: 10, groupOrder: 6 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'AI controls', lede: 'Switch an AI indicator off at once, and see whether the models are answering, fair, honest about their confidence, and holding only what they need.' }),
      tabs({
        label: 'AI controls',
        tabs: [
          { id: 'switches', label: 'Switches', render: () => switchesTab(ctx) },
          { id: 'health', label: 'Are they working', render: () => healthTab(ctx) },
          { id: 'fair', label: 'Fairness', render: () => fairnessTab(ctx) },
          { id: 'cal', label: 'Confidence', render: () => calibrationTab(ctx) },
          { id: 'cost', label: 'Cost and data', render: () => costTab(ctx) },
        ],
      }),
    );
  },
});

/* ═══════════════════════════ model drift ═══════════════════════════ */

const isoDay = (d) => new Date(d).toISOString();
const dayInput = (daysAgo) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);

function driftPanel(ctx, model, bodyHost) {
  const view = region(ctx, {
    load: () => api.get(`/v1/admin/b6/ai/drift/${encodeURIComponent(model)}`, { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const history = d.history || [];
      const latest = history[0];
      const setBaseline = async () => {
        const done = await dialogForm({
          title: `Set the baseline for ${model}`,
          description: 'The baseline is what “normal” looks like: how confident the model was over a period you trust. Later checks compare against it. Replacing a baseline starts the comparison again.',
          submitLabel: 'Set baseline',
          initial: { from: dayInput(30), to: dayInput(0) },
          fields: [
            { name: 'from', label: 'Trusted period starts', type: 'date', required: true },
            { name: 'to', label: 'Trusted period ends', type: 'date', required: true },
          ],
          onSubmit: async (v) => {
            if (Date.parse(v.to) <= Date.parse(v.from)) throw new Error('The period must end after it starts.');
            try {
              const r = await inDialog('models.manage', () => api.post('/v1/admin/b6/ai/drift/baseline', { model, feature: 'confidence', fromIso: isoDay(v.from), toIso: isoDay(new Date(Date.parse(v.to) + 86400000)) }, { quiet: true }));
              toast(`Baseline set from ${plural(r.n, 'reading')}.`);
            } catch (e) {
              if (/at least 50/.test(e.message || '')) throw new Error(`That period holds only ${e.details?.found ?? 'a few'} readings. A baseline needs at least 50. Choose a longer period.`);
              throw e;
            }
            return true;
          },
        });
        if (done) await view.reload();
      };
      const check = async () => {
        const done = await dialogForm({
          title: `Check ${model} now`,
          description: 'Compares how confident the model has been recently with the baseline.',
          submitLabel: 'Check',
          initial: { days: '7' },
          fields: [{ name: 'days', label: 'Look at the last', type: 'select', options: [{ value: '1', label: '1 day' }, { value: '3', label: '3 days' }, { value: '7', label: '7 days' }, { value: '14', label: '14 days' }, { value: '30', label: '30 days' }], required: true }],
          onSubmit: async (v) => {
            try {
              const r = await api.post('/v1/admin/b6/ai/drift/check', { model, feature: 'confidence', windowMs: Number(v.days) * 86400000 }, { quiet: true });
              result.replaceChildren(
                banner({
                  kind: r.status === 'drifted' ? 'bad' : r.status === 'watch' ? 'warn' : r.status === 'insufficient_data' ? 'info' : 'ok',
                  title: PSI[r.status]?.[1] || words(r.status),
                  body: r.status === 'insufficient_data' ? `Only ${r.n} readings in that window; ${r.needed} are needed. Try a longer window.` : `${PSI[r.status]?.[2] || ''} Difference score ${Number(r.psi).toFixed(3)} from ${plural(r.n, 'reading')}.`,
                  live: true,
                }),
              );
            } catch (e) {
              if (e.status === 404) throw new Error('No baseline has been set for this model yet. Set one first.');
              throw e;
            }
            return true;
          },
        });
        if (done) await view.reload();
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        h('div', { class: 'g6-actions-row' }, button({ label: 'Set the baseline', onClick: setBaseline }), button({ label: 'Check now', variant: 'primary', onClick: check })),
        result,
        latest
          ? figures([
              { label: 'Last check', value: when(latest.at) },
              { label: 'Result', value: PSI[latest.status]?.[1] || words(latest.status), tone: latest.status === 'drifted' ? 'bad' : latest.status === 'watch' ? 'warn' : 'ok' },
              { label: 'Difference score', value: Number(latest.psi).toFixed(3), hint: '0.10 and above: watch. 0.25 and above: changed.' },
              { label: 'Checks so far', value: String(history.length) },
            ])
          : whatThisIs('This model has never been checked. Set a baseline from a period you trust, then check now. Checking needs at least 50 readings in the window.'),
        history.length > 1
          ? card({ title: 'Difference over time', subtitle: 'Lower is steadier. Above 0.10 is worth watching; above 0.25 the model has changed.', body: lineChart({ label: 'Difference score over time', points: history.slice().reverse().map((r) => ({ x: fmt.date ? fmt.date(r.at) : r.at, y: Number(r.psi) })) }) })
          : null,
        history.length
          ? table({ caption: 'Past checks', initialSort: { key: 'at', dir: 'desc' }, columns: [{ key: 'at', label: 'When', sort: true, render: (r) => whenBoth(r.at) }, { key: 'status', label: 'Result', render: (r) => psiChip(r.status) }, { key: 'psi', label: 'Difference score', num: true, sort: true, render: (r) => Number(r.psi).toFixed(3) }, { key: 'n', label: 'Readings', num: true }], rows: history })
          : null,
      );
    },
  });
  const result = h('div', { 'aria-live': 'polite' });
  bodyHost.replaceChildren(view);
}

route('/admin/platform/model-drift', {
  replaces: true,
  title: 'Model drift',
  roles: ADMIN,
  code: 'FE-OPS-024',
  nav: { group: 'Platform', label: 'Model drift', icon: 'cpu', order: 15, groupOrder: 6 },
  render(ctx) {
    const body = h('div', {});
    const top = region(ctx, {
      load: async () => {
        const [models, health] = await Promise.all([api.get('/v1/admin/models', { signal: ctx.signal, quiet: true }), api.get('/v1/admin/b7/ai/health', { signal: ctx.signal, quiet: true })]);
        const names = new Set();
        for (const m of models.models || []) names.add(m.name || m.id);
        for (const m of health.models || []) names.add(m.model);
        return [...names].filter(Boolean).sort();
      },
      isEmpty: (n) => !n.length,
      emptyState: { icon: 'cpu', title: 'No models yet', message: 'Register a model on the AI models page. Drift can be checked once it has produced readings.' },
      render: (names) => {
        const pick = h('select', { class: 'select', 'aria-label': 'Model', onChange: (e) => (e.target.value ? driftPanel(ctx, e.target.value, body) : body.replaceChildren()) }, h('option', { value: '' }, 'Choose a model'), names.map((n) => h('option', { value: n }, n)));
        return h('div', { class: 'stack stack-5' }, whatThisIs('A model can slowly behave differently from the day it was approved, for example because cameras or lighting changed. This page compares how confident a model is today with how confident it was in a period you trust.'), h('div', { class: 'field g6-narrow' }, h('label', { class: 'label' }, 'Model'), pick), body);
      },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Model drift', lede: 'Whether a model is behaving differently from the way it behaved when you last trusted it.' }), top);
  },
});

/* ═══════════════════════════ threshold history ═══════════════════════════ */

const TH_STATUS = { active: ['ok', 'Live'], proposed: ['warn', 'Waiting for a second person'], rejected: ['neutral', 'Refused'], retired: ['neutral', 'Replaced'], superseded: ['neutral', 'Replaced'] };
const thStatus = (s) => {
  const [tone, text] = TH_STATUS[s] || ['neutral', words(s)];
  return chip(tone, text);
};

async function openRule(rule) {
  const [active, history] = await Promise.all([api.get(`/v1/admin/thresholds/${encodeURIComponent(rule)}/active`, { quiet: true }), api.get(`/v1/admin/thresholds/${encodeURIComponent(rule)}/history`, { quiet: true })]);
  const versions = history.versions || [];
  drawer({
    title: words(rule.replace(/\./g, ' ')),
    description: rule,
    size: 'lg',
    body: h(
      'div',
      { class: 'stack stack-5' },
      figures([
        { label: 'Live value', value: active.value == null ? 'None set' : percent(active.value, 0), hint: active.version ? `Version ${active.version}` : 'The built-in default is used.' },
        { label: 'Versions', value: String(versions.length) },
        { label: 'Waiting', value: String(versions.filter((v) => v.status === 'proposed').length), tone: versions.some((v) => v.status === 'proposed') ? 'warn' : undefined },
      ]),
      versions.length > 1 ? card({ title: 'Value over time', body: lineChart({ label: 'Threshold value by version', unit: '', points: versions.slice().reverse().map((v) => ({ x: `v${v.version}`, y: Number(v.value) })) }) }) : null,
      table({
        caption: `Every value of ${rule}`,
        columns: [
          { key: 'version', label: 'Version', num: true, render: (r) => h('strong', {}, `v${r.version}`) },
          { key: 'value', label: 'Value', num: true, render: (r) => percent(r.value, 0) },
          { key: 'status', label: 'State', render: (r) => thStatus(r.status) },
          { key: 'proposed_by', label: 'Proposed by', render: (r) => refCell(r.proposed_by) },
          { key: 'approved_by', label: 'Approved by', render: (r) => (r.approved_by ? refCell(r.approved_by) : h('span', { class: 'faint' }, '—')) },
          { key: 'reason', label: 'Why', render: (r) => r.reason || h('span', { class: 'faint' }, '—') },
          { key: 'created_at', label: 'When', render: (r) => when(r.created_at) },
        ],
        rows: versions,
      }),
    ),
  });
}

route('/admin/ai/threshold-history', {
  replaces: true,
  title: 'Threshold history',
  roles: ADMIN,
  code: 'FE-ADM-060',
  nav: { group: 'Operations', label: 'Threshold history', icon: 'history', order: 30, groupOrder: 4 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Threshold history', lede: 'Every rule that has a threshold, the value it uses today, and every value it has had.' }),
      region(ctx, {
        load: () => api.get('/v1/admin/thresholds', { signal: ctx.signal, quiet: true }),
        isEmpty: (d) => !d.rules?.length,
        emptyState: { icon: 'sliders', title: 'No rule has a threshold yet', message: 'Rules use their built-in value until someone proposes one.' },
        render: (d) => {
          const waiting = d.rules.filter((r) => r.pending);
          return h(
            'div',
            { class: 'stack stack-5' },
            figures([
              { label: 'Rules with a threshold', value: String(d.rules.length) },
              { label: 'Waiting for a second person', value: String(waiting.length), tone: waiting.length ? 'warn' : 'ok', hint: waiting.length ? 'A change is not live until someone else approves it.' : undefined },
            ]),
            table({
              caption: 'Rules and their thresholds',
              filter: { placeholder: 'Find a rule', keys: ['rule'] },
              onRowClick: (r) => openRule(r.rule),
              initialSort: { key: 'lastChangedAt', dir: 'desc' },
              columns: [
                { key: 'rule', label: 'Rule', sort: true, render: (r) => h('div', { class: 'g6-stack-tight' }, h('strong', {}, words(r.rule.replace(/\./g, ' '))), h('code', { class: 'small' }, r.rule)) },
                { key: 'active', label: 'Live value', render: (r) => (r.active ? percent(r.active.value, 0) : h('span', { class: 'faint' }, 'Built-in default')) },
                { key: 'versions', label: 'Versions', num: true, sort: true },
                { key: 'pending', label: 'Waiting', render: (r) => (r.pending ? chip('warn', `${r.pending} waiting`) : h('span', { class: 'faint' }, '—')) },
                { key: 'lastChangedAt', label: 'Last changed', sort: true, render: (r) => when(r.lastChangedAt) },
              ],
              rows: d.rules,
            }),
          );
        },
      }),
    );
  },
});
