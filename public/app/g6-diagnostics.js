// MEASUR Proctoring frontend, Batch G6: Logs and certificates (FE-OPS-023), Build check (FE-OPS-026) and Record versions (FE-OPS-025).
// They replace three generated pages. The generated Logs page printed log lines as a raw table with no way to filter by how
// serious a line was or to follow one request through the log; its certificate panel had no way to run a check. The generated
// Build check page asked for a build record id typed from memory (the service could list them; G6 adds the read route) and could
// not record a build at all. The generated Record versions page asked for a "kind of record" typed from memory, from a list of
// five that the server accepts.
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
  segmented,
  searchBox,
  empty,
  refCell,
  whatThisIs,
  jsonView,
  tag,
  poll,
} from './g6-kit.js';
import { copyButton } from './g1-ui.js';

/* ═══════════════════════════ logs ═══════════════════════════ */

const LEVEL_WORDS = { debug: ['neutral', 'Detail'], info: ['info', 'Information'], warn: ['warn', 'Warning'], error: ['bad', 'Error'], fatal: ['bad', 'Fatal'] };
const levelChip = (l) => {
  const [tone, text] = LEVEL_WORDS[l] || ['neutral', words(l)];
  return chip(tone, text);
};
const LEVEL_RANK = { debug: 0, info: 1, warn: 2, error: 3, fatal: 4 };
const KNOWN = new Set(['ts', 'level', 'msg', 'correlationId', 'traceId', 'route']);

function logTab(ctx) {
  const state = { level: '', q: '', correlation: '', live: true };
  const holder = h('div', { class: 'g6-region' });
  let timer;
  const load = async () => {
    const qs = [];
    if (state.correlation) qs.push(`correlationId=${encodeURIComponent(state.correlation)}`);
    const r = await api.get(`/v1/admin/b6/logs${qs.length ? `?${qs.join('&')}` : ''}`, { signal: ctx.signal, quiet: true });
    return r.lines || [];
  };
  const paint = (lines) => {
    const min = state.level ? LEVEL_RANK[state.level] : -1;
    const shown = lines
      .filter((l) => (LEVEL_RANK[l.level] ?? 1) >= min)
      .filter((l) => !state.q || `${l.msg} ${l.route || ''} ${JSON.stringify(Object.fromEntries(Object.entries(l).filter(([k]) => !KNOWN.has(k))))}`.toLowerCase().includes(state.q.toLowerCase()))
      .slice()
      .reverse();
    const counts = lines.reduce((m, l) => ({ ...m, [l.level]: (m[l.level] || 0) + 1 }), {});
    holder.replaceChildren(
      h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Lines held', value: String(lines.length), hint: 'The newest 500 are kept in memory.' },
          { label: 'Errors', value: String((counts.error || 0) + (counts.fatal || 0)), tone: counts.error || counts.fatal ? 'bad' : 'ok' },
          { label: 'Warnings', value: String(counts.warn || 0), tone: counts.warn ? 'warn' : 'ok' },
        ]),
        table({
          caption: 'Recent log lines, newest first',
          pageSize: 25,
          exportName: 'log-lines',
          empty: { icon: 'file', title: 'No lines match', message: state.q || state.level || state.correlation ? 'Loosen the filters above.' : 'Nothing has been logged since the service started.' },
          onRowClick: (r) => showLine(r),
          columns: [
            { key: 'ts', label: 'When', sort: true, render: (r) => when(r.ts) },
            { key: 'level', label: 'How serious', sort: true, render: (r) => levelChip(r.level) },
            { key: 'msg', label: 'What happened', render: (r) => h('span', { class: 'g6-wrap' }, r.msg) },
            { key: 'route', label: 'Request', render: (r) => (r.route ? h('code', { class: 'small g6-wrap' }, r.route) : h('span', { class: 'faint' }, '—')) },
          ],
          rows: shown,
        }),
      ),
    );
  };
  const showLine = (r) => {
    const extra = Object.fromEntries(Object.entries(r).filter(([k]) => !KNOWN.has(k)));
    drawer({
      title: r.msg,
      description: `${LEVEL_WORDS[r.level]?.[1] || r.level}, ${new Date(r.ts).toLocaleString()}`,
      size: 'lg',
      body: h(
        'div',
        { class: 'stack stack-5' },
        kv([
          ['Request', r.route ? h('code', {}, r.route) : 'Not during a request'],
          ['Request number', r.correlationId ? h('span', { class: 'cluster' }, h('code', {}, r.correlationId), button({ label: 'Follow this request', size: 'sm', onClick: () => { state.correlation = r.correlationId; correlationBox.value = r.correlationId; refresh(); } })) : '—'],
          ['Trace', r.traceId ? h('code', {}, r.traceId) : '—'],
        ]),
        Object.keys(extra).length ? h('div', { class: 'stack' }, h('h3', {}, 'More detail'), jsonView(extra, { open: true })) : h('p', { class: 'muted' }, 'No more detail was recorded.'),
        note('Passwords, tokens and similar values are replaced with “[redacted]” before a line is stored.'),
      ),
    });
  };
  const refresh = async () => {
    try { paint(await load()); } catch (e) { holder.replaceChildren(banner({ kind: 'bad', title: 'Could not load the log', body: e.message, live: false })); }
  };
  const correlationBox = h('input', { class: 'input', type: 'text', 'aria-label': 'Request number', placeholder: 'Paste a request number to follow it', onChange: (e) => { state.correlation = e.target.value.trim(); refresh(); } });
  const live = h('input', { id: 'g6-log-live', type: 'checkbox', checked: true, onChange: (e) => { state.live = e.target.checked; } });
  refresh();
  timer = setInterval(() => { if (state.live && !ctx.signal.aborted) refresh(); }, 10000);
  ctx.signal.addEventListener('abort', () => clearInterval(timer));
  return h(
    'div',
    { class: 'stack stack-5' },
    h(
      'div',
      { class: 'g6-filter-row' },
      searchBox({ placeholder: 'Words in the message or detail', label: 'Search the log', onInput: (v) => { state.q = v; refresh(); }, delay: 200 }),
      segmented({ label: 'Show at least', options: [{ value: '', label: 'Everything' }, { value: 'info', label: 'Information' }, { value: 'warn', label: 'Warnings' }, { value: 'error', label: 'Errors' }], value: '', onChange: (v) => { state.level = v; refresh(); } }),
      h('div', { class: 'field' }, h('label', { class: 'label' }, 'Follow one request'), correlationBox),
      h('div', { class: 'field g6-check' }, live, h('label', { for: 'g6-log-live' }, 'Refresh every 10 seconds')),
    ),
    holder,
  );
}

/* ───────────── certificates ───────────── */
function daysTone(d) {
  if (d == null) return 'neutral';
  return d <= 14 ? 'bad' : d <= 30 ? 'warn' : 'ok';
}

function certTab(ctx) {
  const out = h('div', { 'aria-live': 'polite' });
  const host = region(ctx, {
    load: () => api.get('/v1/admin/b6/tls/history', { signal: ctx.signal, quiet: true }),
    render: (d) => {
      const checks = d.checks || [];
      const latest = new Map();
      for (const c of checks) if (!latest.has(c.target)) latest.set(c.target, c);
      const rows = [...latest.values()];
      const soon = rows.filter((c) => c.days_left != null && c.days_left <= 30);
      const parse = (p) => {
        try { return typeof p === 'string' ? JSON.parse(p) : p || []; } catch { return [String(p)]; }
      };
      const checkOwn = async () => {
        const r = await act(() => api.post('/v1/admin/b6/tls/check', {}, { quiet: true }), { success: 'Checked.', reload: () => host.reload() });
        if (r && r.applicable === false) out.replaceChildren(banner({ kind: 'info', title: 'Nothing to check here', body: r.note, live: false }));
      };
      const checkServer = async () => {
        const done = await dialogForm({
          title: 'Check another server’s certificate',
          description: 'Connects to the server and reads the certificate it presents. Nothing is sent to it.',
          submitLabel: 'Check',
          initial: { port: '443' },
          fields: [
            { name: 'host', label: 'Server name', type: 'text', required: true, pattern: '^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$', patternMessage: 'A server name such as portal.example.ac.ke, without https:// or a path.', maxLength: 253 },
            { name: 'port', label: 'Port', type: 'number', required: true, min: 1, max: 65535 },
          ],
          onSubmit: async (v) => {
            const r = await api.post('/v1/admin/b6/tls/check', { host: v.host.trim(), port: Number(v.port) }, { quiet: true });
            out.replaceChildren(
              banner({ kind: r.ok ? 'ok' : 'bad', title: r.ok ? `${r.target || v.host} has a good certificate` : `${r.target || v.host} has a problem`, body: r.ok ? (r.daysLeft != null ? `It is valid for another ${plural(r.daysLeft, 'day')}.` : 'It is valid.') : (r.problems || []).join(' '), live: true }),
            );
            return true;
          },
        });
        if (done) await host.reload();
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        h('div', { class: 'g6-actions-row' }, button({ label: 'Check this service’s certificate', onClick: checkOwn }), button({ label: 'Check another server', variant: 'primary', onClick: checkServer })),
        out,
        soon.length ? banner({ kind: soon.some((c) => c.days_left <= 14) ? 'bad' : 'warn', title: `${plural(soon.length, 'certificate')} expiring soon`, body: soon.map((c) => `${c.target} in ${plural(c.days_left, 'day')}`).join('; '), live: false }) : null,
        whatThisIs('A certificate that runs out stops browsers trusting the service, and candidates cannot start their exam. Renewal takes days with some providers, so act when one has 30 days left.'),
        rows.length
          ? table({
              caption: 'Latest check of each server',
              initialSort: { key: 'days_left', dir: 'asc' },
              columns: [
                { key: 'target', label: 'Server', sort: true, render: (r) => h('strong', {}, r.target) },
                { key: 'ok', label: 'Result', render: (r) => (r.ok ? chip('ok', 'Good') : chip('bad', 'Problem')) },
                { key: 'days_left', label: 'Valid for', num: true, sort: true, render: (r) => (r.days_left == null ? h('span', { class: 'faint' }, '—') : chip(daysTone(r.days_left), r.days_left < 0 ? `Ran out ${plural(-r.days_left, 'day')} ago` : plural(r.days_left, 'day'))) },
                { key: 'valid_to', label: 'Runs out', render: (r) => (r.valid_to ? whenBoth(r.valid_to) : '—') },
                { key: 'problems', label: 'Problems', render: (r) => { const p = parse(r.problems); return p.length ? h('ul', { class: 'g6-plain' }, p.map((x) => h('li', {}, x))) : h('span', { class: 'faint' }, 'None'); } },
                { key: 'at', label: 'Checked', sort: true, render: (r) => when(r.at) },
              ],
              rows,
            })
          : empty({ icon: 'lock', title: 'No certificate has been checked', message: 'Choose “Check another server” and enter the name candidates use to reach the exam site.' }),
      );
    },
  });
  return host;
}

route('/admin/platform/logs', {
  replaces: true,
  title: 'Logs and certificates',
  roles: ADMIN,
  code: 'FE-OPS-023',
  nav: { group: 'Platform', label: 'Logs and certificates', icon: 'file', order: 14, groupOrder: 6 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Logs and certificates', lede: 'What the service has been saying, and whether the certificates candidates rely on are in date.' }),
      tabs({ label: 'Logs', tabs: [{ id: 'log', label: 'Log', render: () => logTab(ctx) }, { id: 'certs', label: 'Certificates', render: () => certTab(ctx) }] }),
    );
  },
});

/* ═══════════════════════════ build check ═══════════════════════════ */

function buildPage(ctx) {
  const result = h('div', { 'aria-live': 'polite' });
  const host = region(ctx, {
    load: () => api.get('/v1/admin/b6/build-manifests', { signal: ctx.signal, quiet: true }),
    isEmpty: (d) => !d.manifests?.length,
    emptyState: {
      icon: 'shield',
      title: 'No build has been recorded',
      message: 'Record the build now to have something to compare against later.',
      action: button({ label: 'Record this build', variant: 'primary', onClick: () => record() }),
    },
    render: (d) => {
      const verify = async (m) => {
        result.replaceChildren(h('p', { class: 'muted', role: 'status' }, 'Comparing every file. This can take a few seconds.'));
        try {
          const r = await api.get(`/v1/admin/b6/build-manifests/${encodeURIComponent(m.id)}/verify`, { quiet: true });
          result.replaceChildren(
            card({
              title: r.matches ? 'The running build matches the record' : 'The running build is different from the record',
              subtitle: `Compared with release ${m.release} recorded ${new Date(m.created_at).toLocaleString()}.`,
              body: r.matches
                ? h('p', { class: 'g6-clean' }, 'Every file is exactly as it was when the build was recorded.')
                : h(
                    'div',
                    { class: 'stack' },
                    banner({ kind: 'warn', title: 'Something has changed since the record was made', body: 'This is expected after an update. It is not expected if nobody has updated the service.', live: false }),
                    fileList('Files changed', r.changed),
                    fileList('Files added', r.added),
                    fileList('Files removed', r.removed),
                  ),
            }),
          );
        } catch (e) {
          result.replaceChildren(banner({ kind: 'bad', title: 'Could not compare', body: e.message, live: false }));
        }
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([{ label: 'Builds recorded', value: String(d.manifests.length) }, { label: 'Latest', value: d.manifests[0].release, hint: new Date(d.manifests[0].created_at).toLocaleString() }]),
        result,
        table({
          caption: 'Recorded builds, newest first',
          columns: [
            { key: 'release', label: 'Release', sort: true, render: (r) => h('strong', {}, r.release) },
            { key: 'tree_hash', label: 'Fingerprint of every file', render: (r) => h('span', { class: 'cluster' }, h('code', { class: 'small' }, `${r.tree_hash.slice(0, 16)}…`), copyButton(r.tree_hash, { label: 'Copy' })) },
            { key: 'created_by', label: 'Recorded by', render: (r) => refCell(r.created_by) },
            { key: 'created_at', label: 'When', sort: true, render: (r) => whenBoth(r.created_at) },
            { key: 'id', label: '', render: (r) => button({ label: 'Compare with what is running', size: 'sm', onClick: () => verify(r) }) },
          ],
          rows: d.manifests,
        }),
      );
    },
  });
  const record = async () => {
    const ok = await confirmDialog({ title: 'Record the running build?', consequence: 'Writes down a fingerprint of every file the service is running. Later you can check that nothing has changed.', confirmLabel: 'Record it' });
    if (!ok) return;
    const r = await act(() => api.post('/v1/admin/b6/build-manifests', {}, { quiet: true }), { success: (x) => `Recorded ${x?.fileCount ?? ''} files.`.replace('  ', ' '), reload: () => host.reload(), action: 'release.manage' });
    if (r && r !== true && r.reproducible === false) toast('Recording the same build twice gave different fingerprints, so this build is not reproducible.', { kind: 'bad' });
  };
  return h(
    'div',
    { class: 'stack stack-5' },
    pageHead({ title: 'Build check', lede: 'Prove that the files the service is running are the files that were recorded when the release was made.', actions: [button({ label: 'Record this build', variant: 'primary', onClick: record })] }),
    whatThisIs('Before an exam you can compare what is running with the record made at release. If anything differs that you did not expect, stop and find out why.'),
    host,
  );
}

function fileList(title, files) {
  if (!files?.length) return null;
  return h('div', { class: 'stack stack-3' }, h('h4', {}, `${title} (${files.length})`), h('ul', { class: 'g6-plain' }, files.slice(0, 50).map((f) => h('li', {}, h('code', { class: 'g6-wrap' }, f)))), files.length > 50 ? h('p', { class: 'small muted' }, `And ${files.length - 50} more.`) : null);
}

route('/admin/platform/build-check', {
  replaces: true,
  title: 'Build check',
  roles: ADMIN,
  code: 'FE-OPS-026',
  nav: { group: 'Platform', label: 'Build check', icon: 'shield', order: 17, groupOrder: 6 },
  render: (ctx) => buildPage(ctx),
});

/* ═══════════════════════════ record versions ═══════════════════════════ */

const ENTITY = {
  service_ownership: { name: 'Owner of a service', list: async () => (await api.get('/v1/admin/services', { quiet: true })).services.map((s) => ({ id: s.id, label: s.name || s.id })) },
  job_schedule: { name: 'Schedule of a background job', list: async () => (await api.get('/v1/admin/job-schedules', { quiet: true })).schedules.map((s) => ({ id: s.name, label: s.name })) },
  feature_flag: { name: 'Feature switch', list: async () => (await api.get('/v1/admin/b6/flags', { quiet: true })).flags.map((f) => ({ id: f.name, label: f.name })) },
  risk: { name: 'Risk register entry', list: null, hint: 'Use the id shown on the risk register.' },
  policy_template: { name: 'Exam rule template', list: null, hint: 'Use the template code shown on the exam rules page.' },
};

route('/admin/platform/record-versions', {
  replaces: true,
  title: 'Record versions',
  roles: ADMIN,
  code: 'FE-OPS-025',
  nav: { group: 'Platform', label: 'Record versions', icon: 'history', order: 16, groupOrder: 6 },
  render(ctx) {
    const state = { entity: '', id: '' };
    const out = h('div', { 'aria-live': 'polite' });
    const idHost = h('div', { class: 'field' });
    const show = async () => {
      if (!state.entity || !state.id) { out.replaceChildren(); return; }
      try {
        const v = await api.get(`/v1/admin/b6/versions/${encodeURIComponent(state.entity)}/${encodeURIComponent(state.id)}`, { quiet: true });
        out.replaceChildren(
          card({
            title: v.version === 0 ? 'Never changed through the version check' : `Version ${v.version}`,
            subtitle: `${ENTITY[state.entity].name}: ${state.id}`,
            body: h(
              'div',
              { class: 'stack' },
              v.version === 0 ? whatThisIs('Nobody has changed this record since version checking began, so the next change will become version 1.') : whatThisIs(`This record has been changed ${plural(v.version, 'time')}. A screen that edits it asks for this version, so two people cannot overwrite each other without being told.`),
              kv([['Version token', h('span', { class: 'cluster' }, h('code', { class: 'g6-wrap' }, v.etag), copyButton(v.etag, { label: 'Copy' }))]]),
            ),
          }),
        );
      } catch (e) { out.replaceChildren(banner({ kind: 'bad', title: 'Could not read it', body: e.message, live: false })); }
    };
    const drawId = async () => {
      idHost.replaceChildren();
      state.id = '';
      out.replaceChildren();
      const def = ENTITY[state.entity];
      if (!def) return;
      if (def.list) {
        try {
          const opts = await def.list();
          idHost.append(h('label', { class: 'label', for: 'g6-rv-id' }, 'Which one'), h('select', { id: 'g6-rv-id', class: 'select', onChange: (e) => { state.id = e.target.value; show(); } }, h('option', { value: '' }, opts.length ? 'Choose one' : 'None exist yet'), opts.map((o) => h('option', { value: o.id }, o.label))));
          return;
        } catch { /* fall through to a typed id */ }
      }
      idHost.append(h('label', { class: 'label', for: 'g6-rv-id' }, 'Record id'), h('input', { id: 'g6-rv-id', class: 'input', type: 'text', maxlength: 120, onChange: (e) => { state.id = e.target.value.trim(); show(); } }), def.hint ? h('p', { class: 'field-hint' }, def.hint) : null);
    };
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Record versions', lede: 'How many times a record has been changed. The server uses this to stop two people overwriting each other.' }),
      h(
        'div',
        { class: 'stack stack-5 g6-narrow' },
        h('div', { class: 'field' }, h('label', { class: 'label', for: 'g6-rv-entity' }, 'What kind of record'), h('select', { id: 'g6-rv-entity', class: 'select', onChange: (e) => { state.entity = e.target.value; drawId(); } }, h('option', { value: '' }, 'Choose a kind'), Object.entries(ENTITY).map(([k, v]) => h('option', { value: k }, v.name)))),
        idHost,
      ),
      out,
    );
  },
});
