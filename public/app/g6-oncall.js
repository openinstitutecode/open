// MEASUR Proctoring frontend, Batch G6: On call and runbooks (FE-INT-005).
// It replaces a generated page whose "Put someone on call" form sent a user reference and an end time, when the server needs a person,
// a phone number or e-mail address, a start time and an end time, so that form could never succeed. The generated page also had no
// way to write or edit a runbook, none to follow one step by step (the service can step and finish a run but nothing could read
// one back, so G6 adds the read routes), none to change an escalation timing, and listed the 14-day coverage gaps as raw rows.
import { svg } from './g1-core.js';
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
  act,
  empty,
  refCell,
  whatThisIs,
  unitWords,
  scroller,
  groupBy,
} from './g6-kit.js';

const SEVERITY = { critical: ['bad', 'Critical'], high: ['warn', 'High'], medium: ['info', 'Medium'], low: ['neutral', 'Low'] };
const sevChip = (s) => {
  const [tone, text] = SEVERITY[s] || ['neutral', words(s)];
  return chip(tone, text);
};
const OUTCOME = { resolved: 'It is fixed', mitigated: 'It is under control but not fixed', escalated: 'Passed to someone else', aborted: 'Stopped without a result' };

const CONTACT = /^(\+?[0-9][0-9 ()-]{6,18}|[^\s@]+@[^\s@]+\.[^\s@]+)$/;
const nowLocal = (plusH = 0) => {
  const d = new Date(Date.now() + plusH * 3600000 - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
};

/* ───────────── who is on call ───────────── */
const DAY = 86400000;

/** One row per part: a strip across the next 14 days, shaded where nobody is on call. */
function coverageStrip(unit, gaps, from, days) {
  const W = 560;
  const H = 22;
  const total = days * DAY;
  const bars = gaps
    .filter((g) => g.unit === unit)
    .map((g) => {
      const x = Math.max(0, ((Date.parse(g.from) - from) / total) * W);
      const w = Math.min(W - x, ((Date.parse(g.to) - Math.max(from, Date.parse(g.from))) / total) * W);
      return svg('rect', { class: 'g6-gap', x, y: 2, width: Math.max(w, 1), height: H - 4, rx: 3 });
    });
  const ticks = Array.from({ length: days + 1 }, (_, i) => svg('line', { class: 'g6-tick', x1: (i / days) * W, x2: (i / days) * W, y1: 0, y2: H }));
  const covered = !gaps.some((g) => g.unit === unit);
  return svg('svg', { class: 'g6-strip', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': covered ? `${unitWords(unit)}: someone is on call for the whole 14 days` : `${unitWords(unit)}: gaps in cover, shown in red` }, svg('rect', { class: covered ? 'g6-covered' : 'g6-covered-part', x: 0, y: 2, width: W, height: H - 4, rx: 3 }), ...bars, ...ticks);
}

async function addShift(units, onDone, preset = {}) {
  const done = await dialogForm({
    title: 'Put someone on call',
    description: 'A shift can be at most 14 days. Two shifts for the same part cannot overlap.',
    submitLabel: 'Add the shift',
    initial: { unit: preset.unit || '', startsAt: nowLocal(0), endsAt: nowLocal(24 * 7) },
    fields: [
      { name: 'unit', label: 'For which part', type: 'select', required: true, options: units.map((u) => ({ value: u, label: unitWords(u) })) },
      { name: 'person', label: 'Who', type: 'text', required: true, minLength: 3, maxLength: 80, hint: 'A name people recognise.' },
      { name: 'contact', label: 'Phone number or e-mail', type: 'text', required: true, pattern: CONTACT.source, patternMessage: 'A phone number such as +254 700 000 000, or an e-mail address.', hint: 'This is where they are paged.' },
      { name: 'startsAt', label: 'From', type: 'datetime-local', required: true },
      { name: 'endsAt', label: 'Until', type: 'datetime-local', required: true },
    ],
    onSubmit: async (v) => {
      const s = Date.parse(v.startsAt);
      const e = Date.parse(v.endsAt);
      if (!(e > s)) throw new Error('The shift must end after it starts.');
      if (e - s > 14 * DAY) throw new Error('A shift can be at most 14 days. Add a second shift for the rest.');
      try {
        await api.post('/v1/admin/b7/oncall', { unit: v.unit, person: v.person.trim(), contact: v.contact.trim(), startsAt: new Date(s).toISOString(), endsAt: new Date(e).toISOString() }, { quiet: true });
      } catch (err) {
        if (err.code === 'shift_overlap') throw new Error(`That clashes with another shift: ${err.message}. Choose different times.`);
        throw err;
      }
      return true;
    },
  });
  if (done) {
    toast('Shift added.');
    await onDone();
  }
}

function rosterTab(ctx) {
  const host = region(ctx, {
    every: 60000,
    load: () => api.get('/v1/admin/b7/oncall', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const gaps = d.gaps?.gaps || [];
      const from = Date.parse(d.gaps?.createdAt || new Date().toISOString());
      const units = d.roster.map((r) => r.unit);
      const checked = new Set(d.gaps?.checkedUnits || units);
      const unattended = d.roster.filter((r) => !r.onCall && checked.has(r.unit));
      return h(
        'div',
        { class: 'stack stack-5' },
        h('div', { class: 'g6-actions-row' }, button({ label: 'Put someone on call', variant: 'primary', icon: 'plus', onClick: () => addShift(units, () => host.reload()) })),
        unattended.length
          ? banner({ kind: 'warn', title: `Nobody is on call right now for ${plural(unattended.length, 'part')}`, body: unattended.map((r) => unitWords(r.unit)).join(', '), live: false })
          : banner({ kind: 'ok', title: 'Someone is on call for every part right now', live: false }),
        !d.gaps?.covered ? banner({ kind: 'warn', title: `There are gaps in the next ${d.gaps?.days || 14} days`, body: 'Red stretches below show when nobody is on call. Add a shift to close them.', live: false }) : null,
        card({
          title: `Cover over the next ${d.gaps?.days || 14} days`,
          subtitle: 'Green is covered. Red is a stretch with nobody on call. Each division is one day.',
          body: scroller(
            h(
              'div',
              { class: 'g6-cover' },
              d.roster.map((r) =>
                h(
                  'div',
                  { class: 'g6-cover-row' },
                  h('div', { class: 'g6-cover-who' }, h('strong', {}, unitWords(r.unit)), r.onCall ? h('span', { class: 'small' }, `${r.onCall.person}${r.onCall.contact ? `, ${r.onCall.contact}` : ''}`) : checked.has(r.unit) ? chip('warn', 'Nobody now') : h('span', { class: 'small muted' }, 'Not staffed')),
                  checked.has(r.unit) ? coverageStrip(r.unit, gaps, from, d.gaps?.days || 14) : h('p', { class: 'small muted' }, 'Not part of the cover check. Provided by the platform, not by a person on call.'),
                  button({ label: 'Add shift', size: 'sm', onClick: () => addShift(units, () => host.reload(), { unit: r.unit }) }),
                ),
              ),
            ),
          ),
        }),
        gaps.length
          ? card({
              title: 'Every gap, in order',
              body: table({ caption: 'Gaps in on-call cover', initialSort: { key: 'from', dir: 'asc' }, columns: [{ key: 'unit', label: 'Part', sort: true, render: (r) => unitWords(r.unit) }, { key: 'from', label: 'From', sort: true, render: (r) => whenBoth(r.from) }, { key: 'to', label: 'Until', render: (r) => whenBoth(r.to) }, { key: 'len', label: 'Length', render: (r) => `${Math.round((Date.parse(r.to) - Date.parse(r.from)) / 3600000)} hours` }], rows: gaps }),
            })
          : null,
      );
    },
  });
  return host;
}

/* ───────────── escalation ───────────── */
function escalationTab(ctx) {
  const out = h('div', { 'aria-live': 'polite' });
  const host = region(ctx, {
    load: () => api.get('/v1/admin/b7/escalation/policy', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const bySev = [...groupBy(d.levels, (l) => l.severity)];
      const edit = async (l) => {
        const done = await dialogForm({
          title: `${SEVERITY[l.severity]?.[1] || words(l.severity)}: step ${l.level}`,
          description: 'If nobody has acknowledged an alert after this many minutes, this person or group is paged next.',
          submitLabel: 'Save',
          initial: { afterMinutes: String(l.after_minutes), target: l.target },
          fields: [
            { name: 'afterMinutes', label: 'Page after (minutes)', type: 'number', required: true, min: 0, max: 1440, step: 1 },
            { name: 'target', label: 'Who is paged', type: 'text', required: true, minLength: 3, maxLength: 80 },
          ],
          onSubmit: async (v) => { await inDialog('ops.manage', () => api.put(`/v1/admin/b7/escalation/policy/${encodeURIComponent(l.severity)}/${l.level}`, { afterMinutes: Number(v.afterMinutes), target: v.target.trim() }, { quiet: true })); return true; },
        });
        if (done) { toast('Saved.'); await host.reload(); }
      };
      const tick = async () => {
        const r = await act(() => api.post('/v1/admin/b7/escalation/tick', {}, { quiet: true }));
        if (r && r !== true) out.replaceChildren(banner({ kind: r.escalated?.length ? 'warn' : 'ok', title: r.escalated?.length ? `${plural(r.escalated.length, 'alert')} escalated just now` : 'Nobody needs paging', body: `${plural(r.open, 'alert')} open and waiting for someone to acknowledge ${r.open === 1 ? 'it' : 'them'}.`, live: true }));
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs('An alert pages the first step at once. If nobody acknowledges it, it pages the next step after the minutes shown, and so on. This is checked every minute on its own.'),
        h('div', { class: 'g6-actions-row' }, button({ label: 'Check who needs paging now', onClick: tick })),
        out,
        h(
          'div',
          { class: 'g6-escalation' },
          bySev.map(([sev, levels]) =>
            card({
              title: SEVERITY[sev]?.[1] || words(sev),
              actions: [sevChip(sev)],
              body: h(
                'ol',
                { class: 'g6-steps' },
                levels.sort((a, b) => a.level - b.level).map((l) => h('li', {}, h('div', { class: 'g6-step-main' }, h('strong', {}, l.target), h('span', { class: 'small muted' }, l.after_minutes === 0 ? 'Paged at once' : `Paged after ${plural(l.after_minutes, 'minute')} with no answer`)), button({ label: 'Change', size: 'sm', onClick: () => edit(l) }))),
              ),
            }),
          ),
        ),
      );
    },
  });
  return host;
}

/* ───────────── runbooks ───────────── */
async function editRunbook(existing, onDone) {
  let current = existing ? await api.get(`/v1/admin/b7/runbooks/${encodeURIComponent(existing.code)}`, { quiet: true }) : null;
  const done = await dialogForm({
    title: existing ? `Edit ${existing.code}` : 'Write a runbook',
    description: 'A runbook is the list of things to do, in order, when something specific goes wrong. Write it so someone half asleep can follow it.',
    size: 'lg',
    submitLabel: existing ? 'Save changes' : 'Save runbook',
    initial: { code: current?.code || '', title: current?.title || '', triggerKind: current?.trigger_kind || '', owner: current?.owner || '', steps: (current?.steps || []).join('\n') },
    fields: [
      { name: 'code', label: 'Code', type: 'text', required: true, disabled: !!existing, pattern: '^[A-Z0-9-]{3,40}$', patternMessage: 'Capital letters, digits and dashes, 3 to 40 characters. For example RB-DB-DOWN.' },
      { name: 'title', label: 'What goes wrong', type: 'text', required: true, maxLength: 200, hint: 'For example “The database stops answering”.' },
      { name: 'triggerKind', label: 'Alert kind it answers', type: 'text', required: false, maxLength: 60, hint: 'Optional. Matches the kind shown on an alert, so the alert can point here.' },
      { name: 'owner', label: 'Who keeps it up to date', type: 'text', required: false, maxLength: 80 },
      { name: 'steps', label: 'Steps, one per line', type: 'textarea', rows: 9, required: true, hint: 'Each line is one step, done in order. Up to 500 characters a line.' },
    ],
    onSubmit: async (v) => {
      const steps = v.steps.split('\n').map((s) => s.trim()).filter(Boolean);
      if (!steps.length) throw new Error('Write at least one step.');
      if (steps.some((s) => s.length > 500)) throw new Error('A step is longer than 500 characters. Split it.');
      await api.post('/v1/admin/b7/runbooks', { code: v.code || existing.code, title: v.title.trim(), triggerKind: v.triggerKind.trim() || null, owner: v.owner.trim() || null, steps }, { quiet: true });
      return true;
    },
  });
  if (done) { toast('Runbook saved.'); await onDone(); }
}

async function followRunbook(rb, onDone) {
  const start = await act(() => api.post(`/v1/admin/b7/runbooks/${encodeURIComponent(rb.code)}/runs`, {}, { quiet: true }), { success: 'Started. Tick each step as you finish it.' });
  if (!start || start === true) return;
  const runId = start.id || start.runId;
  const body = h('div', { class: 'stack stack-5' });
  const d = drawer({ title: rb.title, description: `Following ${rb.code}. Steps are done in order, and each one is recorded with your name.`, size: 'lg', body, onClose: () => onDone() });
  const draw = async () => {
    const r = await api.get(`/v1/admin/b7/runbook-runs/${encodeURIComponent(runId)}`, { quiet: true });
    const finished = !!r.run.finished_at;
    const next = r.steps.find((s) => !s.done);
    const finish = async () => {
      const f = await dialogForm({ title: 'How did it end?', submitLabel: 'Finish', initial: { outcome: 'resolved' }, fields: [{ name: 'outcome', label: 'Outcome', type: 'select', required: true, options: Object.entries(OUTCOME).map(([value, label]) => ({ value, label })) }], onSubmit: async (v) => { await api.post(`/v1/admin/b7/runbook-runs/${encodeURIComponent(runId)}/finish`, { outcome: v.outcome }, { quiet: true }); return true; } });
      if (f) await draw();
    };
    body.replaceChildren(
      finished ? banner({ kind: 'ok', title: `Finished: ${OUTCOME[r.run.outcome] || words(r.run.outcome)}`, live: false }) : null,
      h(
        'ol',
        { class: 'g6-run' },
        r.steps.map((s) =>
          h(
            'li',
            { class: ['g6-run-step', s.done ? 'g6-run-done' : s === next ? 'g6-run-next' : ''] },
            h('div', { class: 'g6-step-main' }, h('span', {}, s.text), s.done ? h('span', { class: 'small muted' }, `Done by `, refCell(s.done.by), ` ${when(s.done.at).textContent || ''}${s.done.note ? `. ${s.done.note}` : ''}`) : null),
            s.done ? chip('ok', 'Done') : s === next && !finished ? button({ label: 'Done, next', variant: 'primary', size: 'sm', onClick: async () => { const nf = await dialogForm({ title: `Step ${s.index + 1} done`, submitLabel: 'Record it', fields: [{ name: 'note', label: 'Note (optional)', type: 'text', required: false, maxLength: 300, hint: 'What you saw or did, for the record.' }], onSubmit: async (v) => { await api.post(`/v1/admin/b7/runbook-runs/${encodeURIComponent(runId)}/steps/${s.index}`, { note: v.note || '' }, { quiet: true }); return true; } }); if (nf) await draw(); } }) : null,
          ),
        ),
      ),
      !finished ? h('div', { class: 'g6-actions-row' }, button({ label: 'Finish this run', variant: next ? 'secondary' : 'primary', onClick: finish })) : null,
    );
  };
  await draw();
}

function runbookTab(ctx) {
  const host = region(ctx, {
    load: async () => {
      const [rb, runs] = await Promise.all([api.get('/v1/admin/b7/runbooks', { signal: ctx.signal, quiet: true }), api.get('/v1/admin/b7/runbook-runs?limit=10', { signal: ctx.signal, quiet: true })]);
      return { rb, runs };
    },
    render: ({ rb, runs }) => {
      const gaps = rb.gaps || {};
      const reload = () => host.reload();
      const importGuide = async () => {
        const ok = await confirmDialog({ title: 'Load runbooks from the operations guide?', consequence: 'Adds the runbooks written in the operations guide. Runbooks you already have keep their owner and review date.', confirmLabel: 'Load them' });
        if (!ok) return;
        const r = await act(() => api.post('/v1/admin/b7/runbooks/import', {}, { quiet: true }), { success: (x) => `${plural(x?.imported ?? x?.count ?? 0, 'runbook')} loaded.`, reload });
        return r;
      };
      const review = async (r) => {
        const done = await dialogForm({ title: `Mark ${r.code} as reviewed`, description: 'Say you have read it and it is still right.', submitLabel: 'Mark as reviewed', fields: [{ name: 'drilled', label: 'We also practised it', type: 'checkbox', required: false, hint: 'Tick this if someone followed it step by step in a rehearsal.' }], onSubmit: async (v) => { await api.post(`/v1/admin/b7/runbooks/${encodeURIComponent(r.code)}/reviewed`, { drilled: v.drilled === true }, { quiet: true }); return true; } });
        if (done) { toast('Recorded.'); await reload(); }
      };
      const stale = new Set(gaps.notReviewedRecently || []);
      return h(
        'div',
        { class: 'stack stack-5' },
        h('div', { class: 'g6-actions-row' }, button({ label: 'Write a runbook', variant: 'primary', icon: 'plus', onClick: () => editRunbook(null, reload) }), button({ label: 'Load from the operations guide', onClick: importGuide })),
        figures([
          { label: 'Runbooks', value: String(gaps.total ?? rb.runbooks.length) },
          { label: 'Nobody keeps up to date', value: String(gaps.unowned?.length || 0), tone: gaps.unowned?.length ? 'warn' : 'ok' },
          { label: 'Not read lately', value: String(gaps.notReviewedRecently?.length || 0), tone: gaps.notReviewedRecently?.length ? 'warn' : 'ok', hint: 'Over 90 days, or never.' },
          { label: 'Alerts with no runbook', value: String(gaps.alertKindsWithoutRunbook?.length || 0), tone: gaps.alertKindsWithoutRunbook?.length ? 'warn' : 'ok' },
        ]),
        gaps.alertKindsWithoutRunbook?.length ? banner({ kind: 'warn', title: 'These alerts happen, and nobody has written down what to do', body: gaps.alertKindsWithoutRunbook.map(words).join(', '), live: false }) : null,
        rb.runbooks.length
          ? table({
              caption: 'Runbooks',
              filter: { placeholder: 'Find a runbook', keys: ['code', 'title', 'owner'] },
              columns: [
                { key: 'title', label: 'What goes wrong', sort: true, render: (r) => h('div', { class: 'g6-stack-tight' }, h('strong', {}, r.title), h('code', { class: 'small' }, r.code)) },
                { key: 'owner', label: 'Kept up to date by', sort: true, render: (r) => (r.owner ? r.owner : chip('warn', 'Nobody')) },
                { key: 'last_reviewed_at', label: 'Last read', sort: true, render: (r) => (r.last_reviewed_at ? (stale.has(r.code) ? chip('warn', 'Long ago') : when(r.last_reviewed_at)) : chip('warn', 'Never')) },
                { key: 'last_drilled_at', label: 'Last practised', render: (r) => (r.last_drilled_at ? when(r.last_drilled_at) : h('span', { class: 'faint' }, 'Never')) },
                { key: 'id', label: '', render: (r) => h('span', { class: 'cluster' }, button({ label: 'Follow it', size: 'sm', variant: 'primary', onClick: () => followRunbook(r, reload) }), button({ label: 'Edit', size: 'sm', onClick: () => editRunbook(r, reload) }), button({ label: 'Mark as read', size: 'sm', onClick: () => review(r) })) },
              ],
              rows: rb.runbooks,
            })
          : empty({ icon: 'book', title: 'No runbooks yet', message: 'Load the ones in the operations guide, or write your own.', action: button({ label: 'Load from the operations guide', variant: 'primary', onClick: importGuide }) }),
        runs.runs?.length
          ? card({ title: 'Recent runs', body: table({ caption: 'Recent runbook runs', columns: [{ key: 'runbook_code', label: 'Runbook', render: (r) => h('code', {}, r.runbook_code) }, { key: 'started_by', label: 'Started by', render: (r) => refCell(r.started_by) }, { key: 'started_at', label: 'Started', render: (r) => when(r.started_at) }, { key: 'outcome', label: 'Outcome', render: (r) => (r.finished_at ? chip(r.outcome === 'resolved' ? 'ok' : 'info', OUTCOME[r.outcome] || words(r.outcome)) : chip('warn', 'Still going')) }], rows: runs.runs }) })
          : null,
      );
    },
  });
  return host;
}

/* ───────────── dependencies ───────────── */
function dependencyTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/admin/b7/dependencies', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const r = d.review || {};
      return h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs('Every outside company or system the service relies on should be written down with who owns the relationship, what happens when they fail, and when the contract ends. This finds what is missing.'),
        figures([
          { label: 'Written down', value: String(r.registered || 0) },
          { label: 'In use but not written down', value: String(r.undocumented?.length || 0), tone: r.undocumented?.length ? 'warn' : 'ok' },
          { label: 'Contract ends soon', value: String(r.renewingSoon?.length || 0), tone: r.renewingSoon?.length ? 'warn' : 'ok', hint: 'Within 60 days.' },
          { label: 'Missing details', value: String(r.missingDetail?.length || 0), tone: r.missingDetail?.length ? 'warn' : 'ok' },
        ]),
        card({ title: 'In use but not written down', body: findings(r.undocumented, { key: 'none', describe: (x) => `${words(typeof x === 'string' ? x : x.provider)} is configured and used, but nobody has written down who owns it or what happens when it fails.`, clean: 'Everything that is in use has been written down.' }) }),
        r.renewingSoon?.length ? card({ title: 'Contracts ending soon', body: table({ caption: 'Contracts ending soon', columns: [{ key: 'provider', label: 'Who', render: (x) => h('strong', {}, words(x.provider)) }, { key: 'on', label: 'Renews or ends', render: (x) => whenBoth(x.on) }], rows: r.renewingSoon }) }) : null,
        card({ title: 'Written down', body: (d.dependencies || []).length ? table({ caption: 'Outside dependencies', columns: [{ key: 'provider', label: 'Who', render: (x) => h('strong', {}, words(x.provider)) }, { key: 'owner', label: 'Owned by' }, { key: 'sla', label: 'They promise' }, { key: 'fallback', label: 'If they fail' }, { key: 'contract_renews_on', label: 'Contract', render: (x) => (x.contract_renews_on ? when(x.contract_renews_on) : '—') }], rows: d.dependencies }) : h('p', { class: 'muted' }, 'Nothing has been written down yet.') }),
      );
    },
  });
}

route('/admin/integration/on-call', {
  replaces: true,
  title: 'On call and runbooks',
  roles: ADMIN,
  code: 'FE-INT-005',
  nav: { group: 'Integration', label: 'On call and runbooks', icon: 'users', order: 5, groupOrder: 8 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'On call and runbooks', lede: 'Who is on call for each part, who gets paged when nobody answers, and what to do step by step when something breaks.' }),
      tabs({
        label: 'On call',
        tabs: [
          { id: 'roster', label: 'Who is on call', render: () => rosterTab(ctx) },
          { id: 'escalation', label: 'Who gets paged next', render: () => escalationTab(ctx) },
          { id: 'runbooks', label: 'Runbooks', render: () => runbookTab(ctx) },
          { id: 'deps', label: 'Outside dependencies', render: () => dependencyTab(ctx) },
        ],
      }),
    );
  },
});
