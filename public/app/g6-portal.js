// MEASUR Proctoring frontend, Batch G6: School portal link (FE-INT-001).
// It replaces a generated page with three problems. "Check the agreed shapes" sent an empty request, and the server refuses a
// check with no interactions to check (400, "contract.interactions must be a non-empty list"), so the button could only fail. "Release a
// case outcome" and the readiness panel needed a case id typed from memory. The agreed message shapes (the schema registry) could be
// listed but not added to. G6 adds one read route (cases with whether each is ready to release) and builds the page on it.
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
  jsonView,
  scroller,
} from './g6-kit.js';

/* ───────────── wording ───────────── */
const CAUSE = {
  timeout: ['The school portal is slow or not answering', 'Check whether the portal is up, and our outgoing network.'],
  dns: ['The portal’s address cannot be found', 'The web address set up for the portal does not resolve. Check the address in the settings.'],
  connection: ['Nothing is listening at the portal’s address', 'The portal is down or a firewall is blocking us.'],
  authentication: ['The portal refuses our signature', 'The shared secret differs on the two sides, or the clocks are out of step.'],
  client_error: ['The portal rejects what we send', 'Compare what we send with the agreed message shape on the “Agreed shapes” tab.'],
  server_error: ['The portal fails when we send', 'The problem is on the portal’s side. Tell the portal team.'],
  tls: ['The portal’s security certificate is wrong', 'The certificate is out of date or does not match the address. See Logs and certificates.'],
  other: ['Something else went wrong', 'Open the example below for the exact message.'],
};
const causeName = (c) => CAUSE[c]?.[0] || words(c);
const causeAdvice = (c) => CAUSE[c]?.[1] || '';

const REASON = {
  no_decision_recorded: 'No decision has been recorded yet.',
  appeal_pending: 'An appeal has not been decided yet.',
  appeal_window_open: 'The candidate can still appeal.',
  legal_hold: 'A legal hold covers this case.',
  status_appealed: 'The case is marked as appealed.',
};
const reasonWord = (r) => REASON[r] || words(r);

const STATUS_WORDS = { open: 'Open', assigned: 'Assigned', under_review: 'Under review', awaiting_candidate: 'Waiting for the candidate', finding_recorded: 'Finding recorded', closed: 'Closed', appealed: 'Appealed', decided: 'Decided' };
const statusWord = (s) => STATUS_WORDS[s] || words(s);
const FINDING = { substantiated: 'Concern upheld', unsubstantiated: 'Concern not upheld', inconclusive: 'Inconclusive', technically_invalid: 'Technical fault, not misconduct' };

/* ───────────── delivery problems ───────────── */
function failuresTab(ctx) {
  const host = region(ctx, {
    every: 60000,
    load: () => api.get('/v1/admin/b7/integration/failures', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const t = d.totals || {};
      const groups = d.groups || [];
      const backfill = async () => {
        const ok = await confirmDialog({ title: 'Send the outcomes the portal missed?', consequence: 'Every finished exam whose outcome the portal has not received is queued to be sent now. Outcomes already delivered are not sent twice.', confirmLabel: 'Send them' });
        if (!ok) return;
        const r = await act(() => api.post('/v1/admin/b7/integration/outcomes/backfill', {}, { quiet: true }), { action: 'integration.manage' });
        if (r && r !== true) toast(r.queued ? `${plural(r.queued, 'outcome')} queued, out of ${r.examined} checked.` : `Checked ${plural(r.examined, 'exam')}. Nothing was missing.`);
        await host.reload();
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        h('div', { class: 'g6-actions-row' }, button({ label: 'Send outcomes the portal missed', onClick: backfill })),
        t.dead ? banner({ kind: 'bad', title: `${plural(t.dead, 'message')} given up on`, body: 'These were tried until the limit and never arrived. The portal does not know about them. Find the cause below, then ask for them to be sent again.', live: false }) : null,
        figures([
          { label: 'Failing, still being retried', value: String(t.failing || 0), tone: t.failing ? 'warn' : 'ok' },
          { label: 'Given up on', value: String(t.dead || 0), tone: t.dead ? 'bad' : 'ok' },
          { label: 'Waiting to go', value: String(t.pending || 0) },
          { label: 'Counted since', value: when(d.since), hint: 'Failures in the last day.' },
        ]),
        groups.length
          ? card({
              title: 'What is going wrong',
              subtitle: 'Failures are grouped by where they were going and why they failed.',
              body: h(
                'div',
                { class: 'stack' },
                groups.map((g) =>
                  card({
                    title: causeName(g.cause),
                    subtitle: `${g.channel === 'pull' ? 'Fetching' : 'Sending'} ${g.target}`,
                    actions: [g.dead ? chip('bad', `${g.dead} given up`) : null, g.failing ? chip('warn', `${g.failing} failing`) : null],
                    body: h('div', { class: 'stack' }, h('p', {}, g.advice || causeAdvice(g.cause)), kv([['First seen', g.firstSeen ? whenBoth(g.firstSeen) : '—'], ['Last seen', g.lastSeen ? whenBoth(g.lastSeen) : '—']]), g.example ? h('details', {}, h('summary', {}, 'Show the exact message'), h('p', { class: 'g6-wrap small' }, h('code', {}, g.example))) : null),
                  }),
                ),
              ),
            })
          : card({ title: 'Everything is arriving', body: h('p', { class: 'g6-clean' }, 'Nothing has failed in the last day.') }),
      );
    },
  });
  return host;
}

/* ───────────── case release ───────────── */
function releaseTab(ctx) {
  const host = region(ctx, {
    load: () => api.get('/v1/admin/b7/integration/incidents', { signal: ctx.signal, quiet: true }),
    isEmpty: (d) => !d.items?.length,
    emptyState: { icon: 'file', title: 'No cases yet', message: 'Cases appear here as they are opened.' },
    render: (d) => {
      const release = async (c) => {
        const ok = await confirmDialog({
          title: `Release case ${c.case_no} to the portal?`,
          consequence: `The portal receives only the case number, the session and the final result (${FINDING[c.finding] || statusWord(c.status)}). It does not receive the reasons, the evidence or any reviewer’s name. A case can be released once.`,
          confirmLabel: 'Release it',
        });
        if (!ok) return;
        await act(() => api.post(`/v1/admin/b7/integration/incidents/${encodeURIComponent(c.id)}/release`, {}, { quiet: true }), { success: 'Queued for the portal.', reload: () => host.reload(), action: 'incident.govern' });
      };
      const ready = d.items.filter((c) => c.readiness?.ready);
      return h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs('The portal is told the final result of a case only when a decision has been made, no appeal is pending or still possible, and no legal hold applies. This list shows which cases can be released and why the others cannot.'),
        figures([
          { label: 'Cases listed', value: String(d.items.length) },
          { label: 'Ready to release', value: String(ready.length), tone: ready.length ? 'ok' : undefined },
          { label: 'Not ready', value: String(d.items.length - ready.length) },
        ]),
        table({
          caption: 'Cases and whether they can go to the portal',
          filter: { placeholder: 'Find a case number', keys: ['case_no', 'status'] },
          initialSort: { key: 'created_at', dir: 'desc' },
          columns: [
            { key: 'case_no', label: 'Case', sort: true, render: (c) => h('strong', {}, c.case_no) },
            { key: 'classification', label: 'Kind', render: (c) => (c.classification === 'technical' ? 'Technical problem' : 'Integrity concern') },
            { key: 'status', label: 'State', sort: true, render: (c) => chip('neutral', statusWord(c.status)) },
            { key: 'finding', label: 'Result', render: (c) => (c.readiness?.finalOutcome ? words(c.readiness.finalOutcome) : c.finding ? FINDING[c.finding] : h('span', { class: 'faint' }, 'Not decided')) },
            { key: 'readiness', label: 'Can it be released?', render: (c) => (c.readiness?.ready ? chip('ok', 'Yes') : h('ul', { class: 'g6-plain' }, (c.readiness?.reasons || []).map((r) => h('li', {}, reasonWord(r))))) },
            { key: 'created_at', label: 'Opened', sort: true, render: (c) => when(c.created_at) },
            { key: 'id', label: '', render: (c) => (c.readiness?.ready ? button({ label: 'Release to portal', size: 'sm', variant: 'primary', onClick: () => release(c) }) : null) },
          ],
          rows: d.items,
        }),
      );
    },
  });
  return host;
}

/* ───────────── agreed message shapes ───────────── */
const SAMPLE_CONTRACT = JSON.stringify(
  { consumer: 'school-portal', interactions: [{ method: 'GET', path: '/v1/b8/desk/sessions', auth: 'jwt', responseFields: ['items'] }] },
  null,
  2,
);
const FIELD_TYPES = ['string', 'number', 'integer', 'boolean', 'object', 'array'];
const SAMPLE_FIELDS = 'examId string required\nreceipt string\nattempts integer';

/** One field per line: "name type" or "name type required". Turns the lines into the shape the server stores. */
export function parseFields(text) {
  const fields = {};
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error('Write at least one field.');
  for (const [i, line] of lines.entries()) {
    const [name, type, flag, extra] = line.split(/\s+/);
    if (!/^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(name || '')) throw new Error(`Line ${i + 1}: “${name || ''}” is not a usable field name. Use letters, digits and underscores.`);
    if (!FIELD_TYPES.includes(type)) throw new Error(`Line ${i + 1}: the type after “${name}” must be one of ${FIELD_TYPES.join(', ')}.`);
    if (flag && flag !== 'required') throw new Error(`Line ${i + 1}: after the type you can only write “required”.`);
    if (extra) throw new Error(`Line ${i + 1}: there is something extra at the end.`);
    if (fields[name]) throw new Error(`Line ${i + 1}: “${name}” is written twice.`);
    fields[name] = { type, required: flag === 'required' };
  }
  return { fields };
}

function parseJson(text, what) {
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
    return v;
  } catch (e) {
    throw new Error(`${what} is not valid JSON${e.message && e.message !== 'not an object' ? ` (${e.message})` : '. It must be an object in curly braces'}.`);
  }
}

function shapesTab(ctx) {
  const out = h('div', { 'aria-live': 'polite' });
  const host = region(ctx, {
    load: () => api.get('/v1/admin/b7/integration/contracts', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const list = d.contracts || [];
      const register = async () => {
        const done = await dialogForm({
          title: 'Add a version of an agreed message shape',
          description: 'A new version must have a higher number than the last. A change that would break the portal needs a new version, not an edit.',
          size: 'lg',
          submitLabel: 'Add the version',
          initial: { version: String((list.reduce((m, c) => Math.max(m, c.version), 0) || 0) + 1), schema: SAMPLE_FIELDS },
          fields: [
            { name: 'name', label: 'Name of the message', type: 'text', required: true, pattern: '^[a-z][a-z0-9._-]{1,60}$', patternMessage: 'Lowercase letters, digits, dots, dashes or underscores, starting with a letter. For example exam.outcome.', maxLength: 61 },
            { name: 'version', label: 'Version number', type: 'number', required: true, min: 1, step: 1 },
            { name: 'schema', label: 'Fields, one per line', type: 'textarea', rows: 8, required: true, hint: `Write the name, then the type (${FIELD_TYPES.join(', ')}), then “required” if it must always be there. For example: examId string required` },
          ],
          onSubmit: async (v) => {
            const schema = parseFields(v.schema);
            try {
              await inDialog('integration.manage', () => api.post('/v1/admin/b7/integration/contracts', { name: v.name.trim(), version: Number(v.version), schema }, { quiet: true }));
            } catch (e) {
              if (e.code === 'version_not_increasing') throw new Error(`${e.message}. Use a higher version number.`);
              if (e.code === 'breaking_change') throw new Error('This change would break anything built on the earlier version. Give it a new version number.');
              throw e;
            }
            return true;
          },
        });
        if (done) { toast('Version added.'); await host.reload(); }
      };
      const check = async () => {
        const done = await dialogForm({
          title: 'Check what a partner expects',
          description: 'Paste what the other system says it will call. Each call is checked against the real routes and the published shapes. Nothing is called.',
          size: 'lg',
          submitLabel: 'Check',
          initial: { contract: SAMPLE_CONTRACT },
          fields: [{ name: 'contract', label: 'What the partner expects, as JSON', type: 'textarea', rows: 12, required: true, hint: 'A name for the partner, and a list of calls: method, path, and optionally the fields it sends and reads.' }],
          onSubmit: async (v) => {
            const contract = parseJson(v.contract, 'The text');
            if (!Array.isArray(contract.interactions) || !contract.interactions.length) throw new Error('Add at least one call under “interactions”.');
            const r = await api.post('/v1/admin/b7/integration/contracts/verify', contract, { quiet: true });
            out.replaceChildren(
              card({
                title: r.ok ? `Everything ${r.consumer} expects is there` : `${r.consumer} expects things that do not match`,
                subtitle: `${plural(r.checked, 'call')} checked, ${r.failed} with problems.`,
                body: table({ caption: 'Each call checked', columns: [{ key: 'method', label: 'Method', render: (x) => chip('neutral', x.method) }, { key: 'path', label: 'Address', render: (x) => h('code', { class: 'g6-wrap' }, x.path) }, { key: 'ok', label: 'Result', render: (x) => (x.ok ? chip('ok', 'Matches') : chip('bad', 'Does not match')) }, { key: 'problems', label: 'What is wrong', render: (x) => (x.problems.length ? h('ul', { class: 'g6-plain' }, x.problems.map((p) => h('li', {}, p))) : h('span', { class: 'faint' }, 'Nothing')) }], rows: r.results }),
              }),
            );
            return true;
          },
        });
        void done;
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        h('div', { class: 'g6-actions-row' }, button({ label: 'Add a version', variant: 'primary', icon: 'plus', onClick: register }), button({ label: 'Check what a partner expects', onClick: check })),
        out,
        whatThisIs('Every message sent to the school portal has an agreed shape. When the shape has to change, a new version is added and the old one stays supported for a while, so the portal is never surprised.'),
        list.length
          ? table({
              caption: 'Agreed message shapes',
              initialSort: { key: 'name', dir: 'asc' },
              columns: [
                { key: 'name', label: 'Message', sort: true, render: (c) => h('strong', {}, c.name) },
                { key: 'version', label: 'Version', num: true, sort: true, render: (c) => `v${c.version}` },
                { key: 'status', label: 'State', render: (c) => (c.status === 'current' ? chip('ok', 'Current') : c.status === 'supported' ? chip('info', 'Still supported') : c.status === 'deprecated' ? chip('warn', 'Going away') : chip('neutral', words(c.status))) },
                { key: 'sunset_at', label: 'Stops being supported', render: (c) => (c.sunset_at ? when(c.sunset_at, { future: true }) : h('span', { class: 'faint' }, '—')) },
                { key: 'created_at', label: 'Added', sort: true, render: (c) => when(c.created_at) },
              ],
              rows: list,
            })
          : empty({ icon: 'file', title: 'No agreed shapes yet', message: 'Add the first version of each message the portal receives.', action: button({ label: 'Add a version', variant: 'primary', onClick: register }) }),
      );
    },
  });
  return host;
}

/* ───────────── support patterns ───────────── */
function patternsTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/admin/b7/support/audit-patterns', { signal: ctx.signal, quiet: true }),
    render: (d) =>
      h(
        'div',
        { class: 'stack stack-5' },
        whatThisIs('Support staff may look at a candidate’s record to help them. This shows who looks at records most often, and records many different people have looked at, which is unusual and worth asking about.'),
        card({
          title: 'Who looks at records most',
          body: d.busiestViewers?.length ? table({ caption: 'Busiest viewers', columns: [{ key: 'actor', label: 'Who', render: (r) => refCell(r.actor) }, { key: 'views', label: 'Records viewed', num: true, sort: true }], rows: d.busiestViewers, initialSort: { key: 'views', dir: 'desc' } }) : h('p', { class: 'muted' }, 'No support member has viewed a record yet.'),
        }),
        card({
          title: 'Records many different people have looked at',
          subtitle: 'Three or more different people viewed the same record.',
          body: d.widelyViewedTargets?.length ? table({ caption: 'Widely viewed records', columns: [{ key: 'target', label: 'Record', render: (r) => refCell(r.target) }, { key: 'people', label: 'Different people', num: true, sort: true }, { key: 'views', label: 'Views', num: true, sort: true, render: (r) => String(r.views ?? r.n ?? '') }], rows: d.widelyViewedTargets }) : h('p', { class: 'g6-clean' }, 'No record has been looked at by three or more people.'),
        }),
      ),
  });
}

route('/admin/integration/portal', {
  replaces: true,
  title: 'School portal link',
  roles: ADMIN,
  code: 'FE-INT-001',
  nav: { group: 'Integration', label: 'School portal link', icon: 'link', order: 1, groupOrder: 8 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'School portal link', lede: 'Whether results and cases are reaching the school portal, which cases can be released to it, and the agreed shape of every message.' }),
      tabs({
        label: 'School portal',
        tabs: [
          { id: 'failures', label: 'Is it arriving', render: () => failuresTab(ctx) },
          { id: 'release', label: 'Release a case', render: () => releaseTab(ctx) },
          { id: 'shapes', label: 'Agreed shapes', render: () => shapesTab(ctx) },
          { id: 'support', label: 'Support access', render: () => patternsTab(ctx) },
        ],
      }),
    );
  },
});
