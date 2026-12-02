// MEASUR Proctoring frontend, Batch G6: Message templates (FE-OPS-006) and Send and track messages (FE-OPS-007).
// They replace two generated pages. The template page asked for a code, a purpose and a language typed from memory, could not
// show what an earlier version said, and offered no way to see what a message would look like. The notifications page could only
// look up one message by an id the person had to have copied from somewhere else, and could not schedule anything although the
// service can. G6 adds two read routes (one earlier template version; a list of recent messages) and builds these pages on them.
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
  dialogForm,
  confirmDialog,
  region,
  findings,
  detailButton,
  panelTitle,
  note,
  words,
  plural,
  percent,
  act,
  segmented,
  empty,
  groupBy,
  refCell,
  whatThisIs,
  rowActions,
  gauge,
  announce,
} from './g6-kit.js';

/* ───────────── wording ───────────── */
const PURPOSE_WORDS = {
  submission_receipt: { name: 'Receipt for a submitted exam', who: 'Candidate', must: true },
  technical_notice: { name: 'Notice about a technical problem', who: 'Candidate', must: true },
  appeal_status: { name: 'Update on an appeal', who: 'Candidate', must: true },
  exam_reminder: { name: 'Exam reminder', who: 'Candidate', must: false },
  staff_assignment: { name: 'Told about an assignment', who: 'Staff', must: true },
  security_alert: { name: 'Security alert', who: 'Operations team', must: true },
  ops_alert: { name: 'Operations alert', who: 'Operations team', must: true },
};
const purposeName = (p) => PURPOSE_WORDS[p]?.name || words(p);
const LOCALE_WORDS = { en: 'English', sw: 'Swahili' };
const localeName = (l) => LOCALE_WORDS[l] || String(l).toUpperCase();
const CHANNEL_WORDS = { email: 'Email', sms: 'Text message', ops: 'Operations channel', pager: 'Pager', helpdesk: 'Help desk' };
const channelName = (c) => (c === 'none' ? 'Not chosen yet' : CHANNEL_WORDS[c] || words(c));
const STATUS_WORDS = {
  queued: 'Waiting to go',
  sending: 'Being sent',
  sent: 'Sent',
  delivered: 'Delivered',
  failed: 'Failed, will retry',
  suppressed: 'Not sent',
  dead: 'Gave up',
};
const statusWord = (s) => STATUS_WORDS[s] || words(s);
const STATUS_TONE = { queued: 'info', sending: 'info', sent: 'ok', delivered: 'ok', failed: 'warn', suppressed: 'neutral', dead: 'bad' };
const statusChip = (s) => chip(STATUS_TONE[s] || 'neutral', statusWord(s));

/** What each {{placeholder}} is filled with. */
const PLACEHOLDERS = {
  examId: { label: 'Exam code', sample: 'MMEN422-2026' },
  receipt: { label: 'Receipt code', sample: 'RCP-7Q2K-91' },
  reference: { label: 'Reference number', sample: 'REF-20481' },
  startsAtText: { label: 'Start time, in words', sample: 'Monday 9 November at 9:00' },
  assignedBy: { label: 'Who made the assignment', sample: 'Supervisor' },
  attempts: { label: 'Number of attempts', sample: '3' },
  count: { label: 'A count', sample: '12' },
  jobId: { label: 'Job number', sample: 'JOB-5521' },
  jobType: { label: 'Kind of job', sample: 'report export' },
  kind: { label: 'Kind', sample: 'alert' },
  status: { label: 'State', sample: 'failed' },
};
const TOKEN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
export const tokensIn = (text) => [...new Set([...String(text || '').matchAll(TOKEN)].map((m) => m[1]))];
export const fillSample = (text, values = {}) => String(text || '').replace(TOKEN, (_, k) => values[k] ?? PLACEHOLDERS[k]?.sample ?? `[${k}]`);

/* ───────────── a line-by-line comparison ───────────── */
/** Longest-common-subsequence line diff, small and exact. Returns rows of { kind: 'same'|'add'|'del', text }. */
export function lineDiff(a, b) {
  const x = String(a ?? '').split('\n');
  const y = String(b ?? '').split('\n');
  const dp = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i -= 1) for (let j = y.length - 1; j >= 0; j -= 1) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { out.push({ kind: 'same', text: x[i] }); i += 1; j += 1; } else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ kind: 'del', text: x[i] }); i += 1; } else { out.push({ kind: 'add', text: y[j] }); j += 1; }
  }
  while (i < x.length) { out.push({ kind: 'del', text: x[i] }); i += 1; }
  while (j < y.length) { out.push({ kind: 'add', text: y[j] }); j += 1; }
  return out;
}

/** Splits a long line into words so a one-word change shows as one word, not as a whole replaced paragraph. */
export function wordDiff(a, b) {
  const x = String(a ?? '').split(/(\s+)/);
  const y = String(b ?? '').split(/(\s+)/);
  const dp = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i -= 1) for (let j = y.length - 1; j >= 0; j -= 1) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { out.push({ kind: 'same', text: x[i] }); i += 1; j += 1; } else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ kind: 'del', text: x[i] }); i += 1; } else { out.push({ kind: 'add', text: y[j] }); j += 1; }
  }
  while (i < x.length) { out.push({ kind: 'del', text: x[i] }); i += 1; }
  while (j < y.length) { out.push({ kind: 'add', text: y[j] }); j += 1; }
  return out;
}

function diffView(a, b) {
  const parts = wordDiff(a, b);
  return h(
    'p',
    { class: 'g6-diff' },
    parts.map((p) => (p.kind === 'same' ? document.createTextNode(p.text) : h(p.kind === 'add' ? 'ins' : 'del', { class: `g6-diff-${p.kind}` }, p.text))),
  );
}

/* ───────────── templates ───────────── */
function placeholderChips(text) {
  const found = tokensIn(text);
  if (!found.length) return h('span', { class: 'small muted' }, 'No placeholders in this wording.');
  return h('span', { class: 'g6-needs' }, found.map((k) => chip(PLACEHOLDERS[k] ? 'info' : 'warn', PLACEHOLDERS[k] ? `${PLACEHOLDERS[k].label}` : `${k} (not a known placeholder)`)));
}

/** Preview of the wording with sample values, as the person would read it. */
function preview(subject, body) {
  return h(
    'div',
    { class: 'g6-preview', role: 'group', 'aria-label': 'How the message will read' },
    h('p', { class: 'small muted' }, 'Sample values are filled in so you can see how it reads.'),
    h('p', { class: 'g6-preview-subject' }, fillSample(subject)),
    h('p', { class: 'g6-preview-body' }, fillSample(body)),
  );
}

async function openEditor({ existing, onDone }) {
  const code = existing?.code;
  const locale = existing?.locale || 'en';
  let current = null;
  if (existing) current = (await api.get(`/v1/admin/notification-templates/${encodeURIComponent(code)}/versions/${existing.latestVersion}?locale=${locale}`, { quiet: true }).catch(() => null))?.template || null;
  const purposes = Object.keys(PURPOSE_WORDS);
  const done = await dialogForm({
    title: existing ? `Change the wording of “${code}”` : 'Write a new message template',
    description: existing
      ? `This publishes version ${Number(existing.latestVersion) + 1} in ${localeName(locale)}. Messages already sent keep the wording they were sent with.`
      : 'The first version goes live as soon as you publish it.',
    size: 'lg',
    submitLabel: existing ? 'Publish new version' : 'Publish',
    initial: { code: code || '', locale, purpose: current?.purpose || existing?.purpose || '', subject: current?.subject || '', body: current?.body || '' },
    columns: 1,
    intro: banner({ kind: 'info', title: 'Placeholders', body: `Write {{examId}} where the exam code should appear. Known placeholders: ${Object.keys(PLACEHOLDERS).map((k) => `{{${k}}}`).join(', ')}.`, live: false }),
    fields: [
      { name: 'code', label: 'Template code', type: 'text', required: true, disabled: !!existing, pattern: '^[a-z0-9_]{3,60}$', patternMessage: 'Use 3 to 60 lowercase letters, digits or underscores.', hint: existing ? 'The code cannot change.' : 'For example exam_reminder_24h.' },
      { name: 'locale', label: 'Language', type: 'select', required: true, disabled: !!existing, options: [{ value: 'en', label: 'English' }, { value: 'sw', label: 'Swahili' }] },
      { name: 'purpose', label: 'What it is for', type: 'select', required: true, disabled: !!existing, options: purposes.map((p) => ({ value: p, label: `${purposeName(p)} (${PURPOSE_WORDS[p].who})` })), hint: 'The purpose decides who may receive it and whether a person can opt out.' },
      { name: 'subject', label: 'Subject line', type: 'text', required: true, maxLength: 200 },
      { name: 'body', label: 'Message', type: 'textarea', rows: 8, required: true, maxLength: 2000, hint: 'Up to 2,000 characters. Text messages are cut short by phones, so keep the first line useful on its own.' },
    ],
    onSubmit: async (v) => {
      const unknown = tokensIn(`${v.subject} ${v.body}`).filter((k) => !PLACEHOLDERS[k]);
      if (unknown.length) throw new Error(`These placeholders are not known and would be sent as they are: ${unknown.map((k) => `{{${k}}}`).join(', ')}.`);
      await api.post('/v1/admin/notification-templates', { code: v.code || code, locale: v.locale || locale, purpose: v.purpose || existing?.purpose, subject: v.subject, body: v.body }, { quiet: true });
      return true;
    },
  });
  if (done) {
    toast('New version published.');
    await onDone();
  }
}

async function openHistory(t) {
  const { versions } = await api.get(`/v1/admin/notification-templates/${encodeURIComponent(t.code)}/history?locale=${t.locale}`, { quiet: true });
  const body = h('div', { class: 'stack stack-5' });
  const compareHost = h('div', {});
  const cache = new Map();
  const load = async (v) => {
    if (!cache.has(v)) cache.set(v, (await api.get(`/v1/admin/notification-templates/${encodeURIComponent(t.code)}/versions/${v}?locale=${t.locale}`, { quiet: true })).template);
    return cache.get(v);
  };
  const show = async (v) => {
    const cur = await load(v);
    const prev = versions.find((x) => x.version === v - 1) ? await load(v - 1) : null;
    compareHost.replaceChildren(
      card({
        title: `Version ${v}`,
        subtitle: prev ? `Changes since version ${v - 1} are underlined or struck through.` : 'This is the first version.',
        body: h(
          'div',
          { class: 'stack' },
          h('h4', {}, 'Subject'),
          prev ? diffView(prev.subject, cur.subject) : h('p', {}, cur.subject),
          h('h4', {}, 'Message'),
          prev ? diffView(prev.body, cur.body) : h('p', { class: 'g6-preview-body' }, cur.body),
          placeholderChips(cur.body),
        ),
      }),
    );
    announce(`Showing version ${v}`);
  };
  body.append(
    table({
      caption: `Versions of ${t.code}`,
      columns: [
        { key: 'version', label: 'Version', num: true, sort: true, render: (r) => h('strong', {}, `v${r.version}`) },
        { key: 'status', label: 'State', render: (r) => (r.status === 'active' ? chip('ok', 'In use') : chip('neutral', 'Replaced')) },
        { key: 'created_by', label: 'Published by', render: (r) => (r.created_by === 'system' ? 'Built in' : refCell(r.created_by)) },
        { key: 'created_at', label: 'When', render: (r) => whenBoth(r.created_at) },
        { key: 'id', label: '', render: (r) => button({ label: 'Show wording', size: 'sm', onClick: () => show(r.version) }) },
      ],
      rows: versions,
      initialSort: { key: 'version', dir: 'desc' },
    }),
    compareHost,
  );
  drawer({ title: `History of “${t.code}”`, description: `${localeName(t.locale)}. Every version ever published, newest first.`, size: 'lg', body });
  if (versions[0]) await show(versions[0].version);
}

function templatesTab(ctx) {
  const host = region(ctx, {
    load: () => api.get('/v1/admin/notification-templates', { signal: ctx.signal, quiet: true }),
    isEmpty: (d) => !d.templates?.length,
    emptyState: { icon: 'mail', title: 'No templates yet', message: 'The built-in wording is added when the service first starts. Write your own with “New template”.', action: button({ label: 'New template', variant: 'primary', onClick: () => openEditor({ onDone: () => host.reload() }) }) },
    render: (d) => {
      const byCode = [...groupBy(d.templates, (t) => t.code)].map(([code, list]) => ({ code, purpose: list[0].purpose, list }));
      const rows = byCode.map((g) => ({ ...g, en: g.list.find((x) => x.locale === 'en'), sw: g.list.find((x) => x.locale === 'sw') }));
      const missingSw = rows.filter((r) => !r.sw);
      const cell = (t) =>
        t
          ? h('div', { class: 'g6-stack-tight' }, chip('ok', `v${t.latestVersion}`), rowActions(button({ label: 'Change', size: 'sm', onClick: () => openEditor({ existing: t, onDone: () => host.reload() }) }), button({ label: 'History', size: 'sm', onClick: () => openHistory(t) })))
          : null;
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Templates', value: String(rows.length) },
          { label: 'Without Swahili', value: String(missingSw.length), tone: missingSw.length ? 'warn' : 'ok', hint: missingSw.length ? 'Swahili-speaking candidates get English.' : 'Every template is in both languages.' },
        ]),
        whatThisIs('Wording is never edited in place. A change publishes a new version, and every message already sent keeps the version it used. Use “History” to see what changed and when.'),
        table({
          caption: 'Message templates',
          filter: { placeholder: 'Find a template', keys: ['code', 'purpose'] },
          exportName: 'message-templates',
          columns: [
            { key: 'code', label: 'Template', sort: true, render: (r) => h('div', { class: 'g6-stack-tight' }, h('strong', {}, purposeName(r.purpose)), h('code', { class: 'small' }, r.code)) },
            { key: 'purpose', label: 'Goes to', sort: true, render: (r) => PURPOSE_WORDS[r.purpose]?.who || '—' },
            { key: 'must', label: 'Can a person opt out?', render: (r) => (PURPOSE_WORDS[r.purpose]?.must ? chip('info', 'No, always sent') : chip('neutral', 'Yes')) },
            { key: 'en', label: 'English', render: (r) => cell(r.en) },
            { key: 'sw', label: 'Swahili', render: (r) => cell(r.sw) || chip('warn', 'Missing') },
          ],
          rows,
        }),
      );
    },
  });
  return h('div', { class: 'stack stack-5' }, panelTitle('Wording of every message', button({ label: 'New template', icon: 'plus', variant: 'primary', onClick: () => openEditor({ onDone: () => host.reload() }) })), host);
}

function previewTab(ctx) {
  const state = { code: '', locale: 'en' };
  const out = h('div', { 'aria-live': 'polite' });
  const host = region(ctx, {
    load: () => api.get('/v1/admin/notification-templates', { signal: ctx.signal, quiet: true }),
    isEmpty: (d) => !d.templates?.length,
    emptyState: { icon: 'mail', title: 'No templates to preview' },
    render: (d) => {
      const codes = [...new Set(d.templates.map((t) => t.code))];
      const show = async () => {
        if (!state.code) { out.replaceChildren(h('p', { class: 'muted' }, 'Choose a template.')); return; }
        try {
          const t = d.templates.find((x) => x.code === state.code && x.locale === state.locale);
          if (!t) { out.replaceChildren(banner({ kind: 'warn', title: 'Not written in this language yet', body: 'Candidates who prefer this language will receive the English wording.', live: false })); return; }
          const full = (await api.get(`/v1/admin/notification-templates/${encodeURIComponent(t.code)}/versions/${t.latestVersion}?locale=${t.locale}`, { quiet: true })).template;
          out.replaceChildren(
            card({
              title: purposeName(full.purpose),
              subtitle: `Version ${full.version}, ${localeName(full.locale)}. Goes by ${(full.channels || []).map(channelName).join(' or ') || 'no channel'}.`,
              body: h('div', { class: 'stack' }, preview(full.subject, full.body), placeholderChips(full.body)),
            }),
          );
        } catch (e) { out.replaceChildren(banner({ kind: 'bad', title: 'Could not load it', body: e.message, live: false })); }
      };
      const pickCode = h('select', { class: 'select', 'aria-label': 'Template', onChange: (e) => { state.code = e.target.value; show(); } }, h('option', { value: '' }, 'Choose a template'), codes.map((c) => h('option', { value: c }, `${purposeName(d.templates.find((t) => t.code === c).purpose)} (${c})`)));
      return h('div', { class: 'stack stack-5' }, h('div', { class: 'g6-filter-row' }, h('div', { class: 'field' }, h('label', { class: 'label' }, 'Template'), pickCode), segmented({ label: 'Language', options: [{ value: 'en', label: 'English' }, { value: 'sw', label: 'Swahili' }], value: 'en', onChange: (v) => { state.locale = v; show(); } })), out);
    },
  });
  return host;
}

route('/admin/platform/notification-templates', {
  replaces: true,
  title: 'Message templates',
  roles: ADMIN,
  code: 'FE-OPS-006',
  nav: { group: 'Platform', label: 'Message templates', icon: 'mail', order: 6, groupOrder: 6 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Message templates', lede: 'The wording of every email and text message, in both languages, with a history of every change.' }),
      tabs({
        label: 'Templates',
        tabs: [
          { id: 'all', label: 'Templates', render: () => templatesTab(ctx) },
          { id: 'preview', label: 'See how one reads', render: () => previewTab(ctx) },
        ],
      }),
    );
  },
});

/* ═══════════════════════════ notifications ═══════════════════════════ */

async function openMessage(n, reload) {
  const detail = await api.get(`/v1/admin/notifications/${encodeURIComponent(n.id)}`, { quiet: true });
  const events = (detail.history || []).map((e) => ({ at: e.at, title: statusWord(e.status), body: reasonOf(e.detail), tone: e.status === 'failed' || e.status === 'dead' ? 'bad' : e.status === 'suppressed' ? 'warn' : undefined }));
  const cancel = async () => {
    const ok = await confirmDialog({ title: 'Stop this message?', consequence: 'It has not gone yet. It will never be sent, and the candidate is not told.', confirmLabel: 'Stop it', danger: true });
    if (!ok) return;
    const out = await act(() => api.post(`/v1/admin/notifications/${encodeURIComponent(n.id)}/cancel`, {}, { quiet: true }), { success: 'The message will not be sent.', reload });
    if (out) d.close();
  };
  const d = drawer({
    title: n.subject || 'Message',
    description: `${purposeName(n.purpose)} to ${PURPOSE_WORDS[n.purpose]?.who?.toLowerCase() || n.recipient_kind}`,
    size: 'lg',
    body: h(
      'div',
      { class: 'stack stack-5' },
      h('div', { class: 'cluster' }, statusChip(n.status), n.status === 'queued' ? button({ label: 'Stop this message', variant: 'danger', onClick: cancel }) : null),
      kv([
        ['Reference', refCell(n.id)],
        ['Template', `${n.template_code} (version ${n.template_version}, ${localeName(n.locale)})`],
        ['Sent by', channelName(n.channel)],
        ['Planned for', when(n.send_at)],
        ['Tries so far', String(n.attempts)],
        ['Last problem', n.last_error || h('span', { class: 'faint' }, 'None')],
      ]),
      h('h3', {}, 'What happened to it'),
      timeline(events, { reverse: false, empty: 'Nothing has happened to it yet.' }),
    ),
  });
}

function reasonOf(detail) {
  let x = detail;
  try { x = typeof detail === 'string' ? JSON.parse(detail) : detail; } catch { return String(detail || ''); }
  if (!x || typeof x !== 'object') return '';
  return x.reason || x.error || (x.channel ? `by ${channelName(x.channel)}` : '') || '';
}

function recentTab(ctx) {
  const state = { status: '' };
  const holder = h('div', {});
  const draw = async () => {
    const view = region(ctx, {
      every: 30000,
      load: () => api.get(`/v1/admin/notifications?limit=100${state.status ? `&status=${state.status}` : ''}`, { signal: ctx.signal, quiet: true }),
      isEmpty: (d) => !d.items?.length && !state.status,
      emptyState: { icon: 'send', title: 'No messages yet', message: 'Messages appear here as the service sends them.' },
      render: (d) => {
        const c = d.counts || {};
        const waiting = (c.queued || 0) + (c.sending || 0);
        const bad = (c.failed || 0) + (c.dead || 0);
        return h(
          'div',
          { class: 'stack stack-5' },
          figures([
            { label: 'Waiting to go', value: String(waiting) },
            { label: 'Sent or delivered', value: String((c.sent || 0) + (c.delivered || 0)), tone: 'ok' },
            { label: 'Failing or given up', value: String(bad), tone: bad ? 'bad' : 'ok' },
            { label: 'Not sent on purpose', value: String(c.suppressed || 0), hint: 'Opted out, stopped by staff, or a duplicate.' },
          ]),
          table({
            caption: 'Recent messages, newest first',
            exportName: 'messages',
            filter: { placeholder: 'Find by subject or template', keys: ['subject', 'template_code', 'purpose'] },
            onRowClick: (r) => openMessage(r, () => view.reload()),
            empty: { icon: 'send', title: 'No messages in this state' },
            columns: [
              { key: 'created_at', label: 'Created', sort: true, render: (r) => when(r.created_at) },
              { key: 'subject', label: 'Subject', render: (r) => h('div', { class: 'g6-stack-tight' }, h('strong', {}, r.subject), h('span', { class: 'small muted' }, purposeName(r.purpose))) },
              { key: 'channel', label: 'By', render: (r) => channelName(r.channel) },
              { key: 'status', label: 'State', sort: true, render: (r) => statusChip(r.status) },
              { key: 'attempts', label: 'Tries', num: true, sort: true },
              { key: 'last_error', label: 'Last problem', render: (r) => r.last_error || h('span', { class: 'faint' }, '—') },
            ],
            rows: d.items,
          }),
        );
      },
    });
    holder.replaceChildren(view);
  };
  draw();
  return h(
    'div',
    { class: 'stack stack-5' },
    segmented({ label: 'Show', options: [{ value: '', label: 'All' }, { value: 'queued', label: 'Waiting' }, { value: 'failed', label: 'Failing' }, { value: 'dead', label: 'Gave up' }, { value: 'suppressed', label: 'Not sent' }, { value: 'delivered', label: 'Delivered' }], value: '', onChange: (v) => { state.status = v; draw(); } }),
    holder,
  );
}

/* ───────────── schedule a reminder ───────────── */
function scheduleTab(ctx) {
  const SCHEDULABLE = ['exam_reminder', 'appeal_status', 'technical_notice'];
  const result = h('div', { 'aria-live': 'polite' });
  return region(ctx, {
    load: () => api.get('/v1/admin/notification-templates', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const options = d.templates.filter((t) => t.locale === 'en' && SCHEDULABLE.includes(t.purpose));
      if (!options.length) return empty({ icon: 'clock', title: 'Nothing can be scheduled', message: 'Only reminder-type templates (exam reminder, appeal update, technical notice) can be scheduled.' });
      const varsHost = h('div', { class: 'stack' });
      let formRef;
      const drawVars = async (code) => {
        varsHost.replaceChildren();
        if (!code) return;
        const t = options.find((o) => o.code === code);
        const full = (await api.get(`/v1/admin/notification-templates/${encodeURIComponent(code)}/versions/${t.latestVersion}?locale=en`, { quiet: true })).template;
        const keys = tokensIn(`${full.subject} ${full.body}`);
        varsHost.append(h('p', { class: 'small muted' }, keys.length ? 'These are filled in for this one candidate:' : 'This wording needs no extra details.'), ...keys.map((k) => h('div', { class: 'field' }, h('label', { class: 'label', for: `g6v-${k}` }, PLACEHOLDERS[k]?.label || k), h('input', { id: `g6v-${k}`, class: 'input', type: 'text', 'data-var': k, maxlength: 200 }))), preview(full.subject, full.body));
      };
      const select = h('select', { class: 'select', id: 'g6-sched-code', 'aria-label': 'Which message', onChange: (e) => drawVars(e.target.value) }, h('option', { value: '' }, 'Choose a message'), options.map((o) => h('option', { value: o.code }, `${purposeName(o.purpose)} (${o.code})`)));
      const recipient = h('input', { class: 'input', id: 'g6-sched-to', type: 'text', maxlength: 120, 'aria-label': 'Candidate reference' });
      const when2 = h('input', { class: 'input', id: 'g6-sched-at', type: 'datetime-local', 'aria-label': 'Send at' });
      const lang = h('select', { class: 'select', id: 'g6-sched-lang', 'aria-label': 'Language' }, h('option', { value: 'en' }, 'English'), h('option', { value: 'sw' }, 'Swahili'));
      const submit = async () => {
        const code = select.value;
        if (!code) return toast('Choose which message to send.', { kind: 'bad' });
        if (!recipient.value.trim()) return toast('Enter the candidate reference.', { kind: 'bad' });
        const at = Date.parse(when2.value);
        if (Number.isNaN(at)) return toast('Choose when to send it.', { kind: 'bad' });
        if (at < Date.now()) return toast('That time has passed.', { kind: 'bad' });
        if (at > Date.now() + 30 * 86400000) return toast('A message can be planned at most 30 days ahead.', { kind: 'bad' });
        const vars = {};
        for (const el of varsHost.querySelectorAll('[data-var]')) if (el.value.trim()) vars[el.dataset.var] = el.value.trim();
        const r = await act(() => api.post('/v1/admin/notifications', { templateCode: code, recipientRef: recipient.value.trim(), sendAt: new Date(at).toISOString(), vars, locale: lang.value }, { quiet: true }), { success: 'Message planned.' });
        if (r && r !== true) result.replaceChildren(banner({ kind: 'ok', title: r.duplicate ? 'Already planned' : 'Planned', body: `Reference ${fmt.shortId(r.id)}. Find it under “Recent messages” to follow it or stop it.`, live: false }));
      };
      formRef = h(
        'div',
        { class: 'stack stack-5 g6-narrow' },
        whatThisIs('The candidate must have agreed to receive it, and a message planned twice for the same person and time is only sent once.'),
        h('div', { class: 'field' }, h('label', { class: 'label', for: 'g6-sched-code' }, 'Which message'), select),
        h('div', { class: 'field' }, h('label', { class: 'label', for: 'g6-sched-to' }, 'Candidate reference'), recipient),
        h('div', { class: 'field' }, h('label', { class: 'label', for: 'g6-sched-at' }, 'Send at'), when2),
        h('div', { class: 'field' }, h('label', { class: 'label', for: 'g6-sched-lang' }, 'Language'), lang),
        varsHost,
        button({ label: 'Plan this message', variant: 'primary', onClick: submit }),
        result,
      );
      return formRef;
    },
  });
}

/* ───────────── delivery ───────────── */
function deliveryTab(ctx) {
  const host = region(ctx, {
    every: 60000,
    load: async () => {
      const [report, providers, costs] = await Promise.all([
        api.get('/v1/admin/b7/notifications/report', { signal: ctx.signal, quiet: true }),
        api.get('/v1/admin/b7/notifications/providers', { signal: ctx.signal, quiet: true }),
        api.get('/v1/admin/b6/notification-costs', { signal: ctx.signal, quiet: true }),
      ]);
      return { report, providers, costs };
    },
    render: ({ report, providers, costs }) => {
      const probe = async () => {
        const out = await act(() => api.post('/v1/admin/b7/notifications/providers/probe', {}, { quiet: true }), { success: 'Providers tested.', reload: () => host.reload() });
        if (out && out.probes && !out.probes.length) toast('No outside provider is set up, so there was nothing to test.');
      };
      const setBudget = async (channel) => {
        const done = await dialogForm({
          title: `Monthly limit for ${channelName(channel)}`,
          description: 'You are warned at 80% of the limit and again at 100%. Messages are not stopped.',
          submitLabel: 'Save limit',
          fields: [
            { name: 'monthlyLimit', label: 'Most to spend in a month', type: 'number', required: true, min: 1, step: 1 },
            { name: 'currency', label: 'Currency', type: 'text', required: true, value: 'KES', minLength: 3, maxLength: 3, pattern: '^[A-Za-z]{3}$', patternMessage: 'Three letters, for example KES.' },
          ],
          onSubmit: async (v) => { await api.put(`/v1/admin/b6/notification-budgets/${encodeURIComponent(channel)}`, { monthlyLimit: Number(v.monthlyLimit), currency: v.currency.toUpperCase() }, { quiet: true }); return true; },
        });
        if (done) { toast('Limit saved.'); await host.reload(); }
      };
      const channels = report.channels || [];
      return h(
        'div',
        { class: 'stack stack-5' },
        (report.alerts || []).length
          ? banner({ kind: 'bad', title: 'Delivery needs attention', body: report.alerts.map((a) => (a.kind === 'channel_failing' ? `${channelName(a.channel)} is failing ${a.failurePercent}% of the time.` : `The oldest message has waited ${a.minutes} minutes.`)).join(' '), live: false })
          : null,
        figures([
          { label: 'Oldest waiting', value: report.oldestWaitingMinutes ? `${report.oldestWaitingMinutes} min` : 'Nothing waiting', tone: report.oldestWaitingMinutes > 30 ? 'bad' : report.oldestWaitingMinutes > 10 ? 'warn' : 'ok' },
          { label: 'Messages in 24 hours', value: String(channels.reduce((n, c) => n + c.total, 0)) },
          { label: 'Failures in 24 hours', value: String(channels.reduce((n, c) => n + c.bad, 0)), tone: channels.some((c) => c.bad) ? 'warn' : 'ok' },
        ]),
        card({
          title: 'Each channel in the last 24 hours',
          body: channels.length
            ? table({
                caption: 'Delivery by channel',
                columns: [
                  { key: 'channel', label: 'Channel', render: (r) => h('strong', {}, channelName(r.channel)) },
                  { key: 'total', label: 'Messages', num: true },
                  { key: 'ok', label: 'Went through', num: true },
                  { key: 'bad', label: 'Failed', num: true },
                  { key: 'queued', label: 'Waiting', num: true },
                  { key: 'failurePercent', label: 'Failure rate', num: true, render: (r) => chip(r.failurePercent >= 20 ? 'bad' : r.failurePercent >= 5 ? 'warn' : 'ok', `${r.failurePercent}%`) },
                ],
                rows: channels,
              })
            : h('p', { class: 'muted' }, 'No messages were sent in the last 24 hours.'),
        }),
        (report.topErrors || []).length
          ? card({ title: 'Most common problems', body: table({ caption: 'Most common problems', columns: [{ key: 'error', label: 'What went wrong' }, { key: 'count', label: 'Times', num: true }], rows: report.topErrors }) })
          : null,
        card({
          title: 'Outside providers',
          subtitle: 'The email, text and paging services this one relies on.',
          actions: [button({ label: 'Test them now', onClick: probe })],
          body: (providers.providers || []).length
            ? table({
                caption: 'Providers',
                columns: [
                  { key: 'provider', label: 'Provider', render: (r) => h('strong', {}, channelName(r.provider === 'smtp' ? 'email' : r.provider)) },
                  { key: 'state', label: 'State', render: (r) => (r.state === 'healthy' ? chip('ok', 'Healthy') : r.state === 'degraded' ? chip('warn', 'Slow or unsteady') : r.state === 'reachable_but_failing' ? chip('warn', 'Reachable, but messages fail') : chip('bad', 'Not reachable')) },
                  { key: 'reachablePercent', label: 'Answered tests', num: true, render: (r) => (r.reachablePercent === null ? '—' : `${r.reachablePercent}%`) },
                  { key: 'messages', label: 'Messages good / bad', render: (r) => `${r.messages?.good ?? 0} / ${r.messages?.bad ?? 0}` },
                ],
                rows: providers.providers,
              })
            : h('p', { class: 'muted' }, 'No provider has been tested yet. Choose “Test them now”. If none is set up, there is nothing to test.'),
        }),
        card({
          title: 'Spending this month',
          subtitle: 'What messages cost, against the limit you set.',
          body: (costs.usage || []).length
            ? table({
                caption: 'Spending by channel',
                columns: [
                  { key: 'channel', label: 'Channel', render: (r) => channelName(r.channel) },
                  { key: 'units', label: 'Messages', num: true },
                  { key: 'cost', label: 'Cost', num: true, render: (r) => (r.cost === 'unknown' ? chip('warn', 'No price set') : `${r.cost} ${r.currency || ''}`) },
                  { key: 'id', label: '', render: (r) => button({ label: 'Set monthly limit', size: 'sm', onClick: () => setBudget(r.channel) }) },
                ],
                rows: costs.usage,
              })
            : h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'No message has been billed this month.'), h('div', { class: 'cluster' }, ['email', 'sms'].map((c) => button({ label: `Set a limit for ${channelName(c).toLowerCase()}`, size: 'sm', onClick: () => setBudget(c) })))),
        }),
      );
    },
  });
  return host;
}

route('/admin/platform/notifications', {
  replaces: true,
  title: 'Send and track messages',
  roles: ADMIN,
  code: 'FE-OPS-007',
  nav: { group: 'Platform', label: 'Messages', icon: 'send', order: 7, groupOrder: 6 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Send and track messages', lede: 'What has been sent, what is stuck, what it costs, and how to plan or stop a message.' }),
      tabs({
        label: 'Messages',
        tabs: [
          { id: 'recent', label: 'Recent messages', render: () => recentTab(ctx) },
          { id: 'plan', label: 'Plan a message', render: () => scheduleTab(ctx) },
          { id: 'delivery', label: 'Delivery and cost', render: () => deliveryTab(ctx) },
        ],
      }),
    );
  },
});
