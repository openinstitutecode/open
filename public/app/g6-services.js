// MEASUR Proctoring frontend, Batch G6: Services (FE-OPS-001) and Resources and configuration (FE-OPS-002).
// They replace two generated pages. The generated Services page could not assign an owner to a service at all although the
// service inventory starts with every owner marked "UNASSIGNED", asked for a service name typed from memory to let an isolated
// service run again, and showed the dependency graph as raw lists. These pages let an administrator see who owns what, assign
// owners (with the version check the server offers, so two people cannot overwrite each other), see how the parts depend on one
// another as a diagram, see which dependencies are healthy right now, and release an isolated service from the row it is on.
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
  ADMIN,
  when,
  statusPill,
  figures,
  perform,
  dialogForm,
  confirmDialog,
  region,
  gauge,
  findings,
  verdict,
  detailButton,
  panelTitle,
  scroller,
  note,
  factGrid,
  bytes,
  ms,
  words,
  plural,
  unitWords,
  currentVersion,
  writeWithVersion,
  act,
  isStale,
  STALE_TEXT,
  whatThisIs,
  rowActions,
  groupBy,
  empty,
  announce,
} from './g6-kit.js';

/* ═══════════════════════════ services ═══════════════════════════ */

const KIND_WORDS = { service: 'Service', infrastructure: 'Infrastructure', provider: 'Outside provider' };
const kindWord = (k) => KIND_WORDS[k] || words(k);
const UNASSIGNED = 'UNASSIGNED';
const isUnassigned = (v) => !v || String(v).toUpperCase() === UNASSIGNED;

const FINDING_WORDS = {
  unregistered: 'Missing from the list',
  orphan: 'Listed but not in the code',
  unowned: 'No owner',
  mismatch: 'Does not match',
  stale: 'Out of date',
};

/** Ask who owns a service and who to call when it fails. Sends the version that was on screen. */
async function editOwnership(svc, reload) {
  const before = await currentVersion('service_ownership', svc.id).catch(() => null);
  const result = await dialogForm({
    title: `Who looks after ${svc.name || unitWords(svc.id)}?`,
    description: 'Both boxes need a team or a person. "Unassigned" is not accepted, so nobody can be left out by accident.',
    submitLabel: 'Save owner',
    initial: { owner: isUnassigned(svc.owner) ? '' : svc.owner, escalation: isUnassigned(svc.escalation) ? '' : svc.escalation },
    fields: [
      { name: 'owner', label: 'Team or person who owns it', type: 'text', required: true, pattern: '^[A-Za-z0-9][A-Za-z0-9 ._@+-]{2,119}$', patternMessage: 'Use 3 to 120 letters, digits, spaces or . _ @ + - (no commas).', minLength: 3, maxLength: 120, hint: 'For example "Platform team" or "Wanjiru Kamau".' },
      { name: 'escalation', label: 'Who to call when it fails and the owner does not answer', type: 'text', required: true, pattern: '^[A-Za-z0-9][A-Za-z0-9 ._@+-]{2,119}$', patternMessage: 'Use 3 to 120 letters, digits, spaces or . _ @ + - (no commas).', minLength: 3, maxLength: 120, hint: 'A name, a team, or a duty phone label. No commas.' },
    ],
    onSubmit: async (v) => {
      try {
        await writeWithVersion('PUT', `/v1/admin/services/${encodeURIComponent(svc.id)}/ownership`, { owner: v.owner.trim(), escalation: v.escalation.trim() }, { entity: 'service_ownership', id: svc.id, etag: before?.etag });
      } catch (e) {
        if (isStale(e)) throw new Error(STALE_TEXT);
        throw e;
      }
      return true;
    },
  });
  if (result) {
    toast('Owner saved.');
    announce('Owner saved.');
    await reload();
  }
}

function inventoryTab(ctx) {
  const host = region(ctx, {
    load: () => api.get('/v1/admin/services', { signal: ctx.signal, quiet: true }),
    isEmpty: (d) => !d.services?.length,
    emptyState: {
      icon: 'server',
      title: 'The list of services is empty',
      message: 'The list is filled from the code when you refresh it. Nothing has been listed yet.',
      action: button({ label: 'Fill the list from the code', variant: 'primary', onClick: () => refresh(host) }),
    },
    render: (data) => {
      const rows = data.services;
      const open = rows.filter((r) => isUnassigned(r.owner) || isUnassigned(r.escalation));
      const byKind = groupBy(rows, (r) => r.kind || 'service');
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Parts of the service', value: String(rows.length), hint: [...byKind].map(([k, v]) => `${v.length} ${kindWord(k).toLowerCase()}`).join(', ') },
          { label: 'Without an owner', value: String(open.length), tone: open.length ? 'warn' : 'ok', hint: open.length ? 'Nobody is named to look after these.' : 'Every part has a named owner.' },
          { label: 'Release', value: data.release || '—', hint: 'The version this build reports.' },
        ]),
        open.length
          ? banner({
              kind: 'warn',
              title: `${plural(open.length, 'part')} with no owner or no escalation contact`,
              body: 'When one of these fails at night nobody is named to be called. Choose "Set owner" on each row.',
              live: false,
            })
          : null,
        table({
          caption: 'Parts of the service and who owns them',
          exportName: 'services',
          filter: { placeholder: 'Find a part or an owner', keys: ['id', 'name', 'owner', 'escalation'] },
          initialSort: { key: 'owner', dir: 'asc' },
          pageSize: 25,
          columns: [
            {
              key: 'name',
              label: 'Part',
              sort: true,
              render: (r) => h('div', { class: 'g6-stack-tight' }, h('strong', {}, r.name || unitWords(r.id)), h('span', { class: 'small muted' }, (r.responsibilities || []).slice(0, 3).join(', '))),
            },
            { key: 'kind', label: 'Kind', sort: true, render: (r) => chip('neutral', kindWord(r.kind)) },
            { key: 'version', label: 'Version', sort: true },
            {
              key: 'owner',
              label: 'Owner',
              sort: true,
              render: (r) => (isUnassigned(r.owner) ? chip('warn', 'Nobody yet') : h('span', {}, r.owner)),
            },
            { key: 'escalation', label: 'Call when it fails', render: (r) => (isUnassigned(r.escalation) ? chip('warn', 'Nobody yet') : h('span', {}, r.escalation)) },
            {
              key: 'dependencies',
              label: 'Needs',
              render: (r) => {
                const m = r.dependencies?.mandatory || [];
                const o = r.dependencies?.optional || [];
                if (!m.length && !o.length) return h('span', { class: 'faint' }, 'Nothing');
                return h(
                  'span',
                  { class: 'g6-needs' },
                  m.map((d) => chip('info', unitWords(d))),
                  o.map((d) => chip('neutral', `${unitWords(d)} (optional)`)),
                );
              },
            },
            { key: 'updatedAt', label: 'Changed', sort: true, render: (r) => when(r.updatedAt) },
            {
              key: 'id',
              label: '',
              render: (r) => rowActions(button({ label: 'Set owner', size: 'sm', onClick: () => editOwnership(r, () => host.reload()) }), detailButton(`${r.name || r.id}`, r, 'Detail')),
            },
          ],
          rows,
        }),
      );
    },
  });
  const refresh = async () => {
    const ok = await confirmDialog({
      title: 'Read the code again?',
      consequence: 'Adds any new part to the list and removes any part that no longer exists. Owners you have already set are kept.',
      confirmLabel: 'Refresh the list',
    });
    if (!ok) return;
    await perform('services.sync', () => api.post('/v1/admin/services/sync', {}, { quiet: true }), { success: 'List refreshed.', reload: () => host.reload() });
  };
  return h(
    'div',
    { class: 'stack stack-5' },
    panelTitle('Who looks after each part', button({ label: 'Refresh from the code', icon: 'refresh', onClick: refresh })),
    note('Every part of the service has an owner and a person to call when the owner does not answer. The list is read from the code, so a new part appears here after a refresh.'),
    host,
  );
}

/* ───────────── dependency diagram ───────────── */
const NODE_W = 196;
const NODE_H = 44;
const COL_GAP = 64;
const ROW_GAP = 22;

/** Puts each node in a column by how many parts it depends on, deepest dependencies on the left. */
function layers(graph) {
  const ids = graph.nodes.map((n) => n.id);
  const needs = new Map(ids.map((id) => [id, []]));
  for (const e of graph.edges) if (needs.has(e.from) && ids.includes(e.to)) needs.get(e.from).push(e.to);
  const depth = new Map();
  const visit = (id, stack = new Set()) => {
    if (depth.has(id)) return depth.get(id);
    if (stack.has(id)) return 0;
    stack.add(id);
    const d = needs.get(id).length ? 1 + Math.max(...needs.get(id).map((x) => visit(x, stack))) : 0;
    stack.delete(id);
    depth.set(id, d);
    return d;
  };
  for (const id of ids) visit(id);
  const cols = [];
  for (const n of graph.nodes) {
    const d = depth.get(n.id) || 0;
    (cols[d] ||= []).push(n);
  }
  return cols.filter(Boolean);
}

function dependencyDiagram(graph) {
  const cols = layers(graph);
  const tallest = Math.max(...cols.map((c) => c.length), 1);
  const width = cols.length * NODE_W + (cols.length - 1) * COL_GAP + 24;
  const height = tallest * NODE_H + (tallest - 1) * ROW_GAP + 24;
  const pos = new Map();
  cols.forEach((col, ci) => {
    const colHeight = col.length * NODE_H + (col.length - 1) * ROW_GAP;
    col.forEach((n, ri) => pos.set(n.id, { x: 12 + ci * (NODE_W + COL_GAP), y: 12 + (height - 24 - colHeight) / 2 + ri * (NODE_H + ROW_GAP) }));
  });
  const edges = graph.edges
    .filter((e) => pos.has(e.from) && pos.has(e.to))
    .map((e) => {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      const x1 = a.x;
      const y1 = a.y + NODE_H / 2;
      const x2 = b.x + NODE_W;
      const y2 = b.y + NODE_H / 2;
      const mid = (x1 + x2) / 2;
      return svg('path', { class: ['g6-edge', e.mandatory ? 'g6-edge-must' : 'g6-edge-may'], d: `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2 + 2} ${y2}`, fill: 'none', 'marker-end': 'url(#g6-arrow)' });
    });
  const nodes = graph.nodes.map((n) => {
    const p = pos.get(n.id);
    return svg(
      'g',
      { class: ['g6-node', `g6-node-${n.kind || 'service'}`], transform: `translate(${p.x} ${p.y})` },
      svg('rect', { width: NODE_W, height: NODE_H, rx: 8 }),
      svg('title', {}, n.name || unitWords(n.id)),
      svg('text', { x: NODE_W / 2, y: 19, 'text-anchor': 'middle', class: 'g6-node-title' }, unitWords(n.id).slice(0, 28)),
      svg('text', { x: NODE_W / 2, y: 34, 'text-anchor': 'middle', class: 'g6-node-kind' }, kindWord(n.kind)),
    );
  });
  const summary = `${graph.nodes.length} parts and ${graph.edges.length} dependencies. Each arrow points from a part to something it needs.`;
  return svg(
    'svg',
    { class: 'g6-diagram', viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': summary },
    svg('defs', {}, svg('marker', { id: 'g6-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto' }, svg('path', { d: 'M0 0 L10 5 L0 10 z', class: 'g6-arrow' }))),
    ...edges,
    ...nodes,
  );
}

function dependencyTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/admin/services/graph', { signal: ctx.signal, quiet: true }),
    isEmpty: (g) => !g.nodes?.length,
    emptyState: { icon: 'git-branch', title: 'No parts to draw', message: 'Refresh the list of services first.' },
    render: (g) => {
      const must = g.edges.filter((e) => e.mandatory).length;
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Parts', value: String(g.nodes.length) },
          { label: 'Needed links', value: String(must), hint: 'The part stops working without it.' },
          { label: 'Optional links', value: String(g.edges.length - must), hint: 'The part carries on without it.' },
          { label: 'Loops', value: String(g.cycles?.length || 0), tone: g.cycles?.length ? 'bad' : 'ok', hint: g.cycles?.length ? 'Parts that wait on each other cannot start.' : 'No part waits on itself.' },
        ]),
        g.cycles?.length
          ? banner({ kind: 'bad', title: 'Some parts wait on each other', body: `These loops cannot start up: ${g.cycles.map((c) => (Array.isArray(c) ? c.map(unitWords).join(' → ') : String(c))).join('; ')}`, live: false })
          : null,
        g.dangling?.length
          ? banner({ kind: 'warn', title: 'Something points at a part that is not listed', body: g.dangling.map((d) => (typeof d === 'string' ? d : `${unitWords(d.from)} needs ${unitWords(d.to)}`)).join('; '), live: false })
          : null,
        card({
          title: 'What depends on what',
          subtitle: 'Solid lines are needed. Dashed lines are optional. Things on the left are needed by things on the right.',
          body: scroller(dependencyDiagram(g)),
        }),
        card({
          title: 'Start-up order',
          subtitle: 'The order the parts start in, so that nothing starts before what it needs.',
          body: h('ol', { class: 'g6-order' }, (g.startOrder || []).map((id, i) => h('li', {}, h('span', { class: 'g6-order-n' }, String(i + 1)), h('span', {}, unitWords(id))))),
        }),
      );
    },
  });
}

/* ───────────── live health of dependencies ───────────── */
const DEP_CATEGORY = { database: 'Database', storage: 'Storage', notification: 'Messages', integration: 'School portal', media: 'Video', ai: 'AI', identity: 'Sign-in' };

function healthTab(ctx) {
  return region(ctx, {
    every: 30000,
    load: async () => {
      const [deps, optional] = await Promise.all([api.get('/v1/admin/dependencies', { signal: ctx.signal, quiet: true }), api.get('/v1/admin/optional-dependencies', { signal: ctx.signal, quiet: true })]);
      return { deps, optional };
    },
    render: ({ deps, optional }) => {
      const list = deps.dependencies || [];
      const bad = list.filter((d) => d.status !== 'ok');
      const circuits = optional.circuits || {};
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Overall', value: deps.status === 'ok' ? 'All well' : words(deps.status), tone: deps.status === 'ok' ? 'ok' : 'warn' },
          { label: 'Checked just now', value: String(list.length) },
          { label: 'Not well', value: String(bad.length), tone: bad.length ? 'bad' : 'ok' },
          { label: 'Slowest', value: list.length ? ms(Math.max(...list.map((d) => Number(d.latencyMs) || 0))) : '—' },
        ]),
        table({
          caption: 'What the service depends on, checked just now',
          exportName: 'dependency-health',
          initialSort: { key: 'status', dir: 'desc' },
          columns: [
            { key: 'name', label: 'Dependency', sort: true, render: (r) => h('strong', {}, words(r.name)) },
            { key: 'category', label: 'Kind', sort: true, render: (r) => DEP_CATEGORY[r.category] || words(r.category) },
            { key: 'mandatory', label: 'Needed?', render: (r) => (r.mandatory ? chip('info', 'Needed') : chip('neutral', 'Optional')) },
            { key: 'status', label: 'Now', sort: true, render: (r) => statusPill(r.status === 'ok' ? 'healthy' : r.status === 'degraded' ? 'degraded' : 'failed', r.status === 'ok' ? 'Working' : words(r.status)) },
            { key: 'latencyMs', label: 'Answers in', num: true, sort: true, render: (r) => ms(r.latencyMs) },
            { key: 'detail', label: '', render: (r) => (r.detail && Object.keys(r.detail).length ? detailButton(words(r.name), r.detail, 'Detail') : null) },
          ],
          rows: list,
        }),
        card({
          title: 'Outside providers',
          subtitle: 'Optional services. When one is not set up, or keeps failing, the part that uses it carries on without it.',
          body: table({
            caption: 'Outside providers',
            columns: [
              { key: 'id', label: 'Provider', render: (r) => h('strong', {}, words(r.id)) },
              { key: 'unit', label: 'Used by', render: (r) => unitWords(r.unit) },
              { key: 'configured', label: 'Set up?', render: (r) => (r.configured ? chip('ok', 'Set up') : chip('neutral', 'Not set up')) },
              {
                key: 'state',
                label: 'Circuit',
                render: (r) => {
                  const c = circuits[r.id];
                  if (!c) return h('span', { class: 'faint' }, r.configured ? 'No problems seen' : '—');
                  return c.state === 'closed' ? chip('ok', 'Working') : chip(c.state === 'open' ? 'bad' : 'warn', c.state === 'open' ? `Switched off after ${plural(c.failures, 'failure')}` : 'Trying again');
                },
              },
              { key: 'lastError', label: 'Last problem', render: (r) => circuits[r.id]?.lastError || h('span', { class: 'faint' }, '—') },
            ],
            rows: optional.providers || [],
          }),
        }),
      );
    },
  });
}

/* ───────────── isolation ───────────── */
function isolationTab(ctx) {
  const host = region(ctx, {
    every: 20000,
    load: () => api.get('/v1/admin/isolation', { signal: ctx.signal, quiet: true }),
    render: (data) => {
      const rows = Object.entries(data.units || {}).map(([name, s]) => ({ name, ...s }));
      const held = rows.filter((r) => r.quarantined);
      if (!rows.length) {
        return empty({ icon: 'shield', title: 'Nothing has failed repeatedly', message: 'A background routine is set aside here after repeated failures, so it cannot slow everything else down. None has been.' });
      }
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Watched routines', value: String(rows.length) },
          { label: 'Set aside now', value: String(held.length), tone: held.length ? 'bad' : 'ok' },
        ]),
        held.length ? banner({ kind: 'warn', title: `${plural(held.length, 'routine')} set aside`, body: 'They are skipped until the pause ends. Letting one run again does not fix why it failed.', live: false }) : null,
        table({
          caption: 'Routines watched for repeated failure',
          initialSort: { key: 'quarantined', dir: 'desc' },
          columns: [
            { key: 'name', label: 'Routine', sort: true, render: (r) => h('strong', {}, words(r.name)) },
            { key: 'quarantined', label: 'State', sort: true, render: (r) => (r.quarantined ? chip('bad', 'Set aside') : r.failures ? chip('warn', `${plural(r.failures, 'failure')} in a row`) : chip('ok', 'Running')) },
            { key: 'runs', label: 'Runs', num: true, sort: true },
            { key: 'skipped', label: 'Skipped', num: true, sort: true },
            { key: 'quarantinedUntil', label: 'Paused until', render: (r) => (r.quarantined ? when(r.quarantinedUntil, { future: true }) : h('span', { class: 'faint' }, '—')) },
            { key: 'lastError', label: 'Last problem', render: (r) => r.lastError || h('span', { class: 'faint' }, '—') },
            {
              key: 'id',
              label: '',
              render: (r) =>
                r.quarantined || r.failures
                  ? button({
                      label: 'Let it run again',
                      size: 'sm',
                      onClick: async () => {
                        const ok = await confirmDialog({ title: `Let ${words(r.name)} run again?`, consequence: 'It starts running at once. If whatever broke it is not fixed, it will fail again and be set aside again.', confirmLabel: 'Let it run' });
                        if (!ok) return;
                        await act(() => api.post(`/v1/admin/isolation/${encodeURIComponent(r.name)}/release`, {}, { quiet: true }), { success: 'It will run again.', reload: () => host.reload() });
                      },
                    })
                  : null,
            },
          ],
          rows,
        }),
      );
    },
  });
  return h('div', { class: 'stack stack-5' }, panelTitle('Routines that keep failing'), note('When a background routine fails three times in a row it is set aside for a while so the rest carries on.'), host);
}

/* ───────────── checks ───────────── */
function checksTab(ctx) {
  const host = region(ctx, {
    load: async () => {
      const [consistency, compat, caps] = await Promise.all([
        api.get('/v1/admin/services/consistency', { signal: ctx.signal, quiet: true }),
        api.get('/v1/admin/services/compatibility', { signal: ctx.signal, quiet: true }),
        api.get('/v1/services/capabilities', { signal: ctx.signal, quiet: true }),
      ]);
      return { consistency, compat, caps };
    },
    render: ({ consistency, compat, caps }) => {
      const syncFix = button({
        label: 'Refresh the list from the code',
        variant: 'primary',
        onClick: async () => {
          await perform('services.sync', () => api.post('/v1/admin/services/sync', {}, { quiet: true }), { success: 'List refreshed.', reload: () => host.reload() });
        },
      });
      const stale = [...(consistency.findings || []), ...(compat.issues || [])].some((f) => /run (inventory )?sync/.test(f.detail || f.problem || ''));
      return h(
        'div',
        { class: 'stack stack-5' },
        stale ? banner({ kind: 'info', title: 'Most of this is fixed by refreshing the list', body: 'The checks compare the list of services with the code. If the list was never filled, everything looks missing.', actions: [syncFix], live: false }) : null,
        card({
          title: 'Does the list match the code?',
          subtitle: 'Every part in the code should be listed, and every listed part should exist.',
          body: h('div', { class: 'stack' }, verdict(consistency.ok, { count: consistency.findings?.length }), findings(consistency.findings, { word: (k) => FINDING_WORDS[k] || words(k), title: 'List and code differences' })),
        }),
        card({
          title: 'Do the versions fit together?',
          subtitle: `This build speaks ${(compat.supportedApiVersions || []).map((v) => `version ${v}`).join(' and ') || 'no version'} of the programming interface.`,
          body: h(
            'div',
            { class: 'stack' },
            verdict(compat.compatible, { passed: 'Compatible', failed: 'Not compatible', count: compat.issues?.length }),
            findings(compat.issues, { describe: (i) => `${unitWords(i.unit)}: ${i.problem}`, key: 'none', title: 'Version problems', clean: 'Every part is on a version this build understands.' }),
          ),
        }),
        card({
          title: 'What each part can do',
          subtitle: 'What each part says it is able to do, and which outside providers it uses.',
          body: table({
            caption: 'Capabilities by part',
            columns: [
              { key: 'id', label: 'Part', render: (r) => h('strong', {}, unitWords(r.id)) },
              { key: 'kind', label: 'Kind', render: (r) => kindWord(r.kind) },
              { key: 'capabilities', label: 'Able to', render: (r) => h('span', { class: 'g6-needs' }, (r.capabilities || []).map((c) => chip('neutral', words(c)))) },
              { key: 'featureServices', label: 'Features', num: true },
              { key: 'optionalIntegrations', label: 'Outside providers', render: (r) => (r.optionalIntegrations?.length ? r.optionalIntegrations.map(words).join(', ') : h('span', { class: 'faint' }, 'None')) },
            ],
            rows: caps.units || [],
          }),
        }),
      );
    },
  });
  return host;
}

route('/admin/platform/services', {
  replaces: true,
  title: 'Services',
  roles: ADMIN,
  code: 'FE-OPS-001',
  nav: { group: 'Platform', label: 'Services', icon: 'server', order: 1, groupOrder: 6 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Services', lede: 'Every part of the service, who looks after it, what it depends on, and whether the dependencies are well right now.' }),
      tabs({
        label: 'Services',
        tabs: [
          { id: 'owners', label: 'Parts and owners', render: () => inventoryTab(ctx) },
          { id: 'map', label: 'What depends on what', render: () => dependencyTab(ctx) },
          { id: 'health', label: 'Dependencies now', render: () => healthTab(ctx) },
          { id: 'isolated', label: 'Set aside', render: () => isolationTab(ctx) },
          { id: 'checks', label: 'Checks', render: () => checksTab(ctx) },
        ],
      }),
    );
  },
});

/* ═══════════════════════════ resources and configuration ═══════════════════════════ */

const POOL_WORDS = {
  api: { name: 'Requests being answered', hint: 'People and screens talking to the service at the same moment.' },
  'evidence-upload': { name: 'Evidence uploads', hint: 'Video and screen recordings arriving from candidates.' },
  'job-worker': { name: 'Background jobs', hint: 'Work running behind the scenes, such as reports and clean-up.' },
  'report-export': { name: 'Report exports', hint: 'Reports being built for download.' },
  'event-dispatch': { name: 'Messages between parts', hint: 'The service telling its own parts that something happened.' },
};

function resourcesTab(ctx) {
  return region(ctx, {
    every: 15000,
    load: () => api.get('/v1/admin/resources', { signal: ctx.signal, quiet: true }),
    render: (r) => {
      const pools = Object.entries(r.pools || {});
      const rejected = pools.reduce((n, [, p]) => n + (p.rejected || 0), 0);
      const mem = r.memory || {};
      return h(
        'div',
        { class: 'stack stack-5' },
        rejected ? banner({ kind: 'warn', title: `${plural(rejected, 'request')} turned away since start`, body: 'A pool that is full turns new work away rather than slowing everyone. The pools below say which one.', live: false }) : null,
        card({
          title: 'Memory',
          subtitle: 'How much of the memory this service may use is in use.',
          body: h(
            'div',
            { class: 'stack' },
            gauge({ label: 'Memory in use', value: mem.rssMb || 0, max: mem.limitMb || 1, unit: ' MB', hint: mem.ok === false ? 'Over the limit.' : undefined, warnAt: 0.75, badAt: 0.9 }),
            note(`Working memory the program itself holds: ${bytes((r.heapMb || 0) * 1024 * 1024)}.`),
          ),
        }),
        card({
          title: 'How busy each part is',
          subtitle: 'Each pool has a fixed size. Most of the time the number in use is far below it.',
          body: h(
            'div',
            { class: 'g6-gauges' },
            pools.map(([id, p]) =>
              h(
                'div',
                { class: 'stack stack-3' },
                gauge({ label: POOL_WORDS[id]?.name || words(id), value: p.current, max: p.max, hint: POOL_WORDS[id]?.hint, warnAt: 0.6, badAt: 0.85 }),
                h('p', { class: 'small muted' }, `Busiest so far: ${p.peak}. Turned away: ${p.rejected}.`),
              ),
            ),
          ),
        }),
      );
    },
  });
}

const CONFIG_LINE = /\b(PROCTOR_[A-Z0-9_]+|DATABASE_URL)\b/g;

/** Writes an environment variable name as code, inside a sentence. */
function withSettingNames(text) {
  const parts = [];
  let last = 0;
  for (const m of String(text).matchAll(CONFIG_LINE)) {
    parts.push(text.slice(last, m.index));
    parts.push(h('code', {}, m[0]));
    last = m.index + m[0].length;
  }
  parts.push(text.slice(last));
  return parts;
}

function configList(items, tone, clean) {
  if (!items?.length) return h('p', { class: 'g6-clean' }, clean);
  return h(
    'ul',
    { class: 'g6-findings' },
    items.map((t) => h('li', { class: ['g6-finding', `g6-finding-${tone}`] }, chip(tone, tone === 'bad' ? 'Must fix' : 'Worth fixing'), h('span', {}, withSettingNames(t)))),
  );
}

function configTab(ctx) {
  return region(ctx, {
    load: () => api.get('/v1/admin/config-check', { signal: ctx.signal, quiet: true }),
    render: (c) => {
      const errors = c.errors || [];
      const warnings = c.warnings || [];
      return h(
        'div',
        { class: 'stack stack-5' },
        figures([
          { label: 'Running as', value: c.production ? 'Production' : 'Test or development', hint: c.production ? 'Every rule below is enforced.' : 'Some rules only apply in production.' },
          { label: 'Must fix', value: String(errors.length), tone: errors.length ? 'bad' : 'ok' },
          { label: 'Worth fixing', value: String(warnings.length), tone: warnings.length ? 'warn' : 'ok' },
        ]),
        !c.production ? whatThisIs('This is not a production setup, so the strict production rules are not being checked. Run this page again on the real server before an exam.', { kind: 'info' }) : null,
        card({ title: 'Must fix before an exam', subtitle: 'The service refuses to start in production with any of these.', body: configList(errors, 'bad', 'Nothing to fix.') }),
        card({ title: 'Worth fixing', subtitle: 'The service runs, but something is less safe or less reliable than it could be.', body: configList(warnings, 'warn', 'Nothing to improve.') }),
        h('div', { class: 'g6-actions-row' }, button({ label: 'Check again', icon: 'refresh', onClick: () => ctx.refresh() })),
      );
    },
  });
}

route('/admin/platform/resources', {
  replaces: true,
  title: 'Resources and configuration',
  roles: ADMIN,
  code: 'FE-OPS-002',
  nav: { group: 'Platform', label: 'Resources and settings', icon: 'cpu', order: 2, groupOrder: 6 },
  render(ctx) {
    return h(
      'div',
      { class: 'stack stack-5' },
      pageHead({ title: 'Resources and configuration', lede: 'How much of the machine is in use, and whether the settings are complete and safe.' }),
      tabs({
        label: 'Resources',
        tabs: [
          { id: 'use', label: 'How busy it is', render: () => resourcesTab(ctx) },
          { id: 'settings', label: 'Settings check', render: () => configTab(ctx) },
        ],
      }),
    );
  },
});
