// MEASUR Proctoring frontend, Batch G6: the API catalogue (FE-OPS-003).
// It replaces a generated page that dumped about 1,200 routes as seven columns of raw fields, showed the permission table as
// one more raw dump, and had no way to mark an address as retiring although the service can (POST) and could not take the
// mark back (no route existed; G6 adds DELETE /v1/admin/api/deprecations). The page answers the questions an administrator
// actually asks: which addresses can the public reach, what can each kind of person call, what is going away, and what has
// been answered in a way that broke the agreed shape.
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
  unitWords,
  act,
  segmented,
  searchBox,
  empty,
  groupBy,
  refCell,
} from './g6-kit.js';
import { copyButton as copyBtn } from './g1-ui.js';

/* ───────────── plain words for the catalogue ───────────── */
const AUTH_WORDS = {
  jwt: 'Signed-in person',
  session: 'Exam session',
  public: 'Anyone, no sign-in',
  signed_webhook: 'Signed message from another system',
  launch_token: 'Exam launch link',
  pairing_token: 'Phone pairing code',
};
const authWord = (a) => AUTH_WORDS[a] || words(a);

const ROLE_WORDS = {
  candidate: 'Candidate',
  invigilator: 'Invigilator',
  supervisor: 'Supervisor',
  exam_officer: 'Exam officer',
  reviewer: 'Reviewer',
  support: 'Support',
  registrar: 'Registrar',
  admin: 'Administrator',
};
const ROLES = Object.keys(ROLE_WORDS);
const roleWord = (r) => ROLE_WORDS[r] || words(r);

/** What a route's requirement string means for a person. */
export function requirementWords(req) {
  const r = String(req || '');
  if (r === 'public' || r.startsWith('none')) return 'Anyone can call it';
  if (r === 'self') return 'Only for the signed-in person’s own record';
  if (r === 'any authenticated role') return 'Any signed-in person';
  if (r.startsWith('session action:')) return `A candidate during an exam (${words(r.slice('session action:'.length))})`;
  if (r.startsWith('permission:')) return `Needs the “${words(r.slice('permission:'.length))}” permission`;
  if (r.includes('.')) return `Needs the “${words(r.replace('.', ' '))}” permission`;
  return words(r);
}

const AREA_BY_FIRST = {
  admin: 'Administration',
  g3: 'Invigilator and supervisor desk',
  g2: 'Candidate and officer pages',
  b8: 'Desks, reviewers and candidates',
  b9: 'Recovery and model checks',
  live: 'Live exam monitoring',
  sessions: 'Exam sessions',
  exams: 'Exams',
  incidents: 'Cases',
  evidence: 'Evidence',
  support: 'Support',
  reports: 'Reports',
  sync: 'School portal link',
  integration: 'School portal link',
  media: 'Video',
  qa: 'Quality checks',
  ai: 'AI',
  security: 'Security',
  practical: 'Practical assessments',
  kiosk: 'Exam kiosk',
  me: 'Candidate',
  healthz: 'Health checks',
  readyz: 'Health checks',
};
export function areaOf(path) {
  const seg = String(path).split('/').filter(Boolean);
  const first = seg[0] === 'v1' ? seg[1] : seg[0];
  return AREA_BY_FIRST[first] || 'Other';
}

const METHOD_TONE = { GET: 'info', POST: 'ok', PUT: 'warn', PATCH: 'warn', DELETE: 'bad' };
const methodChip = (m) => chip(METHOD_TONE[m] || 'neutral', m);

/* ───────────── a picker for one route ───────────── */
function pickRoute(items) {
  return new Promise((resolve) => {
    let dlg;
    let query = '';
    const list = h('ul', { class: 'g6-pick-list', 'aria-label': 'Matching addresses' });
    const paint = () => {
      const q = query.trim().toLowerCase();
      const hits = q.length < 2 ? [] : items.filter((r) => `${r.method} ${r.path}`.toLowerCase().includes(q)).slice(0, 15);
      list.replaceChildren(
        ...(hits.length
          ? hits.map((r) => h('li', {}, button({ label: `${r.method} ${r.path}`, onClick: () => dlg.close(r), class: 'g6-pick-row' })))
          : [h('li', { class: 'muted small' }, q.length < 2 ? 'Type at least two letters of the address.' : 'No address matches.')]),
      );
    };
    const box = searchBox({ placeholder: 'Part of an address, for example /v1/admin/b6/logs', label: 'Find an address', onInput: (v) => { query = v; paint(); }, delay: 120 });
    paint();
    dlg = drawer({ title: 'Choose an address', description: 'Pick the address that is going away.', size: 'md', body: h('div', { class: 'stack' }, box, list), onClose: (r) => resolve(r && r.path ? r : null) });
  });
}

/* ───────────── routes ───────────── */
function routeDetail(r, perm, deprecation) {
  const roles = perm?.roles || [];
  const body = h(
    'div',
    { class: 'stack stack-5' },
    h('div', { class: 'cluster' }, methodChip(r.method), h('code', { class: 'g6-wrap' }, r.path), copyBtn(`${r.method} ${r.path}`, { label: 'Copy address' })),
    kv([
      ['Area', areaOf(r.path)],
      ['Who may call it', requirementWords(r.requirement)],
      ['How they prove who they are', authWord(r.auth)],
      ['Roles that hold the permission', roles.length ? h('span', { class: 'g6-needs' }, roles.map((x) => chip('neutral', roleWord(x)))) : r.auth === 'public' ? 'Not needed' : 'Decided per request'],
      ['Needs a second sign-in step', perm?.mfaRequired ? 'Yes' : 'No'],
      ['Parts that handle it', r.services?.length ? r.services.map(words).join(', ') : 'Handled directly'],
      ['Sends files, not text', r.binary ? 'Yes' : 'No'],
      ['Fingerprint of the code', h('code', {}, r.handlerHash)],
    ]),
    deprecation
      ? banner({ kind: 'warn', title: 'This address is going away', body: `Marked retiring${deprecation.since ? ` since ${fmt.date ? fmt.date(deprecation.since) : deprecation.since}` : ''}${deprecation.sunset ? `, stops working on ${fmt.date ? fmt.date(deprecation.sunset) : deprecation.sunset}` : ''}${deprecation.successor ? `. Use ${deprecation.successor} instead.` : '.'}`, live: false })
      : null,
    r.auth === 'public' ? banner({ kind: 'info', title: 'Open to anyone', body: 'This address answers without a sign-in. It should return nothing private and should not change anything.', live: false }) : null,
    h('div', { class: 'g6-actions-row' }, detailButton(`${r.method} ${r.path}`, { route: r, permission: perm }, 'Technical detail')),
  );
  return drawer({ title: 'About this address', description: `${r.method} ${r.path}`, size: 'lg', body });
}

function routesTab(ctx, shared) {
  const state = { q: '', method: 'ALL', area: '', who: '', retiring: false };
  const host = h('div', { class: 'g6-region' });
  const draw = (data, perms, deprecated) => {
    const permByKey = new Map((perms.entries || []).map((e) => [e.route, e]));
    const depByKey = new Map((deprecated.deprecated || []).map((d) => [d.route, d]));
    shared.items = data.items;
    const rows = data.items.map((r) => ({ ...r, key: `${r.method} ${r.path}`, area: areaOf(r.path), perm: permByKey.get(`${r.method} ${r.path}`), retiring: depByKey.get(`${r.method} ${r.path}`) || (r.deprecated ? {} : null) }));
    const areas = [...new Set(rows.map((r) => r.area))].sort();
    const whoList = [...new Set(rows.map((r) => requirementWords(r.requirement)))].sort();
    const pub = rows.filter((r) => r.auth === 'public');
    const mutatingPublic = pub.filter((r) => r.method !== 'GET' && r.method !== 'HEAD');
    const out = h('div', { class: 'stack stack-5' });
    const tableHost = h('div', {});
    const matches = () => rows.filter((r) => {
      if (state.method !== 'ALL' && r.method !== state.method) return false;
      if (state.area && r.area !== state.area) return false;
      if (state.who && requirementWords(r.requirement) !== state.who) return false;
      if (state.retiring && !r.retiring) return false;
      if (state.q && !`${r.method} ${r.path} ${r.services.join(' ')}`.toLowerCase().includes(state.q.toLowerCase())) return false;
      return true;
    });
    const paint = () => {
      const list = matches();
      count.textContent = `${plural(list.length, 'address', 'addresses')} of ${rows.length}`;
      tableHost.replaceChildren(
        table({
          caption: 'Addresses the service answers on',
          exportName: 'api-routes',
          pageSize: 30,
          empty: { icon: 'search', title: 'No address matches', message: 'Loosen the filters above.' },
          onRowClick: (r) => routeDetail(r, r.perm, r.retiring),
          columns: [
            { key: 'method', label: 'Method', sort: true, render: (r) => methodChip(r.method) },
            { key: 'path', label: 'Address', sort: true, render: (r) => h('code', { class: 'g6-wrap' }, r.path) },
            { key: 'area', label: 'Area', sort: true },
            { key: 'requirement', label: 'Who may call it', sort: true, render: (r) => requirementWords(r.requirement) },
            { key: 'mfa', label: 'Second step', render: (r) => (r.perm?.mfaRequired ? chip('info', 'Required') : h('span', { class: 'faint' }, '—')) },
            { key: 'retiring', label: '', render: (r) => (r.retiring ? chip('warn', 'Going away') : null) },
          ],
          rows: list,
        }),
      );
    };
    const count = h('p', { class: 'small muted', role: 'status' });
    const filters = h(
      'div',
      { class: 'g6-filter-row' },
      searchBox({ placeholder: 'Part of an address or a part name', label: 'Find an address', onInput: (v) => { state.q = v; paint(); }, delay: 150 }),
      segmented({ label: 'Method', options: ['ALL', 'GET', 'POST', 'PUT', 'DELETE'].map((v) => ({ value: v, label: v === 'ALL' ? 'All methods' : v })), value: state.method, onChange: (v) => { state.method = v; paint(); } }),
      select('Area', ['', ...areas], (v) => { state.area = v; paint(); }, 'All areas'),
      select('Who may call it', ['', ...whoList], (v) => { state.who = v; paint(); }, 'Anyone allowed'),
      toggle('Only addresses going away', (v) => { state.retiring = v; paint(); }),
    );
    out.append(
      figures([
        { label: 'Addresses', value: fmt.number ? fmt.number(rows.length) : String(rows.length) },
        { label: 'Open to anyone', value: String(pub.length), hint: mutatingPublic.length ? `${mutatingPublic.length} of them change something` : 'None of them change anything', tone: mutatingPublic.length ? 'warn' : undefined },
        { label: 'Need a second step', value: String(rows.filter((r) => r.perm?.mfaRequired).length), hint: 'Extra sign-in check' },
        { label: 'Going away', value: String(rows.filter((r) => r.retiring).length), tone: rows.some((r) => r.retiring) ? 'warn' : undefined },
        { label: 'Duplicated', value: String(data.duplicates?.length || 0), tone: data.duplicates?.length ? 'bad' : 'ok', hint: data.duplicates?.length ? 'Two handlers for one address' : 'Each address has one handler' },
      ]),
      data.duplicates?.length ? banner({ kind: 'bad', title: 'Two handlers answer the same address', body: data.duplicates.map((d) => (typeof d === 'string' ? d : `${d.method || ''} ${d.path || ''}`)).join('; '), live: false }) : null,
      card({ title: 'Find an address', subtitle: 'Select a row to see who may call it and what handles it.', body: h('div', { class: 'stack' }, filters, count) }),
      tableHost,
    );
    paint();
    return out;
  };
  const view = region(ctx, {
    load: async () => {
      const [data, perms, deprecated] = await Promise.all([
        api.get('/v1/admin/api/routes', { signal: ctx.signal, quiet: true }),
        api.get('/v1/admin/api/permissions', { signal: ctx.signal, quiet: true }),
        api.get('/v1/admin/api/deprecations', { signal: ctx.signal, quiet: true }),
      ]);
      return { data, perms, deprecated };
    },
    render: ({ data, perms, deprecated }) => draw(data, perms, deprecated),
    lines: 5,
  });
  host.append(view);
  return host;
}

/** A labelled select that reports the chosen value. */
function select(label, values, onChange, anyLabel) {
  const id = `g6sel-${label.replace(/\W+/g, '')}`;
  const el = h('select', { id, class: 'select', 'aria-label': label, onChange: (e) => onChange(e.target.value) }, values.map((v) => h('option', { value: v }, v === '' ? anyLabel : v)));
  return h('div', { class: 'field' }, h('label', { for: id, class: 'label' }, label), el);
}

function toggle(label, onChange) {
  const id = `g6tog-${label.replace(/\W+/g, '')}`;
  return h('div', { class: 'field g6-check' }, h('input', { id, type: 'checkbox', 'aria-label': label, onChange: (e) => onChange(e.target.checked) }), h('label', { for: id }, label));
}

/* ───────────── who can call what ───────────── */
function accessTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/admin/api/permissions', { signal: ctx.signal, quiet: true }),
    render: (p) => {
      const entries = p.entries || [];
      const open = entries.filter((e) => e.auth === 'public');
      const signedIn = entries.filter((e) => !e.roles.length && e.auth !== 'public');
      const restricted = entries.filter((e) => e.roles.length);
      const roleCounts = ROLES.map((r) => ({ role: r, total: restricted.filter((e) => e.roles.includes(r)).length, second: restricted.filter((e) => e.roles.includes(r) && e.mfaRequired).length }));
      const areas = [...groupBy(entries, (e) => areaOf(e.route.split(' ').slice(1).join(' ')))].map(([area, list]) => ({
        area,
        total: list.length,
        open: list.filter((e) => e.auth === 'public').length,
        byRole: Object.fromEntries(ROLES.map((r) => [r, list.filter((e) => e.roles.includes(r)).length])),
      }));
      areas.sort((a, b) => b.total - a.total);
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Addresses in the table', value: String(p.total) },
          { label: 'Open to anyone', value: String(open.length) },
          { label: 'Any signed-in person or own record', value: String(signedIn.length) },
          { label: 'Limited to certain roles', value: String(restricted.length) },
          { label: 'Table problems', value: String(p.problems?.length || 0), tone: p.problems?.length ? 'bad' : 'ok' },
        ]),
        card({
          title: 'Is every address protected on purpose?',
          subtitle: 'Each address must say who may call it, and every permission it names must belong to at least one role.',
          body: h(
            'div',
            { class: 'stack' },
            verdict(!p.problems?.length, { passed: 'Every address has a rule', failed: 'Some addresses have no rule', count: p.problems?.length }),
            findings(p.problems, { describe: (x) => `${x.route}: ${x.problem}`, key: 'none', title: 'Addresses with no usable rule', tone: 'bad' }),
          ),
        }),
        card({
          title: 'What each kind of person can call',
          subtitle: 'How many role-limited addresses each role can reach. “With a second step” counts those that ask for an extra sign-in check.',
          body: table({
            caption: 'Addresses each role can call',
            columns: [
              { key: 'role', label: 'Role', render: (r) => h('strong', {}, roleWord(r.role)) },
              { key: 'total', label: 'Addresses', num: true, sort: true },
              { key: 'second', label: 'With a second step', num: true, sort: true },
            ],
            rows: roleCounts,
          }),
        }),
        card({
          title: 'Which roles reach which area',
          subtitle: 'Numbers are addresses. A zero means that role cannot call anything in that area.',
          body: h(
            'div',
            { class: 'g6-scroll' },
            table({
              caption: 'Addresses by area and role',
              dense: true,
              pageSize: 30,
              columns: [
                { key: 'area', label: 'Area', sort: true, render: (r) => h('strong', {}, r.area) },
                { key: 'total', label: 'All', num: true, sort: true },
                { key: 'open', label: 'Open', num: true },
                ...ROLES.map((role) => ({ key: role, label: roleWord(role), num: true, render: (r) => (r.byRole[role] ? String(r.byRole[role]) : h('span', { class: 'faint' }, '0')) })),
              ],
              rows: areas,
            }),
          ),
        }),
        card({
          title: 'Fingerprint of the table',
          subtitle: 'Changes whenever any rule changes. Write it down before a release and compare it afterwards.',
          body: h('div', { class: 'cluster' }, h('code', { class: 'g6-wrap' }, p.hash), copyBtn(p.hash, { label: 'Copy fingerprint' })),
        }),
      );
    },
  });
}

/* ───────────── retiring ───────────── */
function daysUntil(date) {
  if (!date) return null;
  const d = (Date.parse(date) - Date.now()) / 86400000;
  return Number.isNaN(d) ? null : Math.ceil(d);
}

function retiringTab(ctx, shared) {
  const host = region(ctx, {
    load: () => api.get('/v1/admin/api/deprecations', { signal: ctx.signal, quiet: true }),
    render: (data) => {
      const usage = new Map((data.usage || []).map((u) => [u.route, u]));
      const rows = (data.deprecated || []).map((d) => ({ ...d, hits: usage.get(d.route)?.totalHits || 0, last: usage.get(d.route)?.lastSeenAt || null, left: daysUntil(d.sunset) }));
      const stillUsed = rows.filter((r) => r.hits > 0);
      const add = async () => {
        let items = shared.items;
        if (!items) items = (await api.get('/v1/admin/api/routes', { quiet: true })).items;
        shared.items = items;
        const chosen = await pickRoute(items);
        if (!chosen) return;
        const key = `${chosen.method} ${chosen.path}`;
        const done = await dialogForm({
          title: 'Mark an address as going away',
          description: key,
          submitLabel: 'Mark as going away',
          intro: banner({ kind: 'warn', title: 'After the stop date the address answers “gone”', body: 'Anyone still calling it will start to fail on that day. Leave the stop date empty to only warn callers for now.', live: false }),
          fields: [
            { name: 'since', label: 'Going away since', type: 'date', required: true, hint: 'Usually today.' },
            { name: 'sunset', label: 'Stops working on', type: 'date', required: false, hint: 'Give callers weeks, not days.' },
            { name: 'successor', label: 'What to use instead', type: 'text', required: false, pattern: '^/v1/.+', patternMessage: 'Start with /v1/', hint: 'For example /v1/b8/desk/incidents/:id/candidates' },
          ],
          onSubmit: async (v) => {
            const since = new Date(v.since).toISOString();
            if (v.sunset && Date.parse(v.sunset) < Date.parse(v.since)) throw new Error('The stop date must be after the start date.');
            await api.post('/v1/admin/api/deprecations', { route: key, since, sunset: v.sunset ? new Date(v.sunset).toISOString() : undefined, successor: v.successor || undefined }, { quiet: true });
            return true;
          },
        });
        if (done) {
          toast('Marked as going away.');
          await host.reload();
        }
      };
      const withdraw = async (r) => {
        const ok = await confirmDialog({ title: 'Keep this address after all?', consequence: `Callers of ${r.route} stop seeing the warning and the stop date is removed.`, confirmLabel: 'Keep it' });
        if (!ok) return;
        await act(() => api.del(`/v1/admin/api/deprecations?route=${encodeURIComponent(r.route)}`, { quiet: true }), { success: 'The address stays.', reload: () => host.reload() });
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        panelTitle('Addresses going away', button({ label: 'Mark an address as going away', variant: 'primary', icon: 'plus', onClick: add })),
        banner({
          kind: 'info',
          title: 'These marks last until the service restarts',
          body: 'A mark made here is held in memory. To make one permanent, add it to the PROCTOR_DEPRECATED_ROUTES setting as well.',
          live: false,
        }),
        figures([
          { label: 'Going away', value: String(rows.length) },
          { label: 'Still being called', value: String(stillUsed.length), tone: stillUsed.length ? 'warn' : 'ok', hint: stillUsed.length ? 'Someone still uses it.' : 'Nobody is calling them.' },
        ]),
        rows.length
          ? table({
              caption: 'Addresses that are going away',
              initialSort: { key: 'left', dir: 'asc' },
              columns: [
                { key: 'route', label: 'Address', sort: true, render: (r) => h('code', { class: 'g6-wrap' }, r.route) },
                { key: 'since', label: 'Going away since', render: (r) => when(r.since) },
                { key: 'left', label: 'Stops working', sort: true, render: (r) => (r.sunset ? h('span', {}, r.left === null ? '' : r.left < 0 ? chip('bad', 'Already stopped') : chip(r.left <= 14 ? 'warn' : 'info', r.left === 0 ? 'Today' : `In ${plural(r.left, 'day')}`)) : h('span', { class: 'faint' }, 'No date set')) },
                { key: 'successor', label: 'Use instead', render: (r) => (r.successor ? h('code', { class: 'g6-wrap' }, r.successor) : h('span', { class: 'faint' }, '—')) },
                { key: 'hits', label: 'Calls seen', num: true, sort: true },
                { key: 'last', label: 'Last called', render: (r) => (r.last ? when(r.last) : h('span', { class: 'faint' }, 'Never')) },
                { key: 'id', label: '', render: (r) => button({ label: 'Keep it', size: 'sm', onClick: () => withdraw(r) }) },
              ],
              rows,
            })
          : empty({ icon: 'check', title: 'Nothing is going away', message: 'No address is marked as retiring.' }),
      );
    },
  });
  return host;
}

/* ───────────── problems ───────────── */
function problemsTab(ctx) {
  return region(ctx, {
    every: 60000,
    load: async () => {
      const [v, a] = await Promise.all([api.get('/v1/admin/api/contract-violations', { signal: ctx.signal, quiet: true }), api.get('/v1/admin/api/abuse-signals', { signal: ctx.signal, quiet: true })]);
      return { v, a };
    },
    render: ({ v, a }) => {
      const violations = v.violations || [];
      const signals = a.signals || [];
      const parse = (x) => {
        try { return typeof x === 'string' ? JSON.parse(x) : x; } catch { return x; }
      };
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Answers that broke the agreed shape', value: String(violations.length), tone: violations.length ? 'bad' : 'ok' },
          { label: 'Unusual callers', value: String(signals.length), tone: signals.length ? 'warn' : 'ok' },
        ]),
        card({
          title: 'Answers that did not match the agreement',
          subtitle: 'Every answer is checked against the shape the other system was promised. These were not as promised.',
          body: violations.length
            ? table({
                caption: 'Answers that broke the agreed shape',
                columns: [
                  { key: 'route', label: 'Address', sort: true, render: (r) => h('code', { class: 'g6-wrap' }, r.route) },
                  { key: 'status', label: 'Answer', num: true, render: (r) => String(r.status) },
                  { key: 'problems', label: 'What was wrong', render: (r) => { const p = parse(r.problems); return Array.isArray(p) ? h('ul', { class: 'g6-plain' }, p.map((x) => h('li', {}, typeof x === 'string' ? x : x.message || JSON.stringify(x)))) : String(p || ''); } },
                  { key: 'at', label: 'When', sort: true, render: (r) => when(r.at) },
                ],
                rows: violations,
                initialSort: { key: 'at', dir: 'desc' },
              })
            : h('p', { class: 'g6-clean' }, 'No answer has broken its agreed shape.'),
        }),
        card({
          title: 'Unusual callers',
          subtitle: 'Someone who keeps asking for what they may not have, or asks far more often than normal.',
          body: signals.length
            ? table({
                caption: 'Unusual callers',
                columns: [
                  { key: 'subject', label: 'Who', render: (r) => h('code', { class: 'g6-wrap' }, r.subject) },
                  { key: 'kind', label: 'What was unusual', sort: true, render: (r) => chip('warn', words(r.kind)) },
                  { key: 'count', label: 'Times', num: true, sort: true },
                  { key: 'detail', label: '', render: (r) => detailButton(r.subject, parse(r.detail), 'Detail') },
                  { key: 'created_at', label: 'When', sort: true, render: (r) => when(r.created_at) },
                ],
                rows: signals,
                initialSort: { key: 'created_at', dir: 'desc' },
              })
            : h('p', { class: 'g6-clean' }, 'No unusual callers have been noticed.'),
        }),
      );
    },
  });
}

route('/admin/platform/api', {
  replaces: true,
  title: 'API catalogue',
  roles: ADMIN,
  code: 'FE-OPS-003',
  nav: { group: 'Platform', label: 'API catalogue', icon: 'code', order: 3, groupOrder: 6 },
  render(ctx) {
    const shared = {};
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'API catalogue', lede: 'Every address the service answers on, who may call it, what is going away, and what has gone wrong.' }),
      tabs({
        label: 'API catalogue',
        tabs: [
          { id: 'routes', label: 'Addresses', render: () => routesTab(ctx, shared) },
          { id: 'access', label: 'Who can call what', render: () => accessTab(ctx) },
          { id: 'retiring', label: 'Going away', render: () => retiringTab(ctx, shared) },
          { id: 'problems', label: 'Problems', render: () => problemsTab(ctx) },
        ],
      }),
    );
  },
});
