// MEASUR Proctoring frontend, Batch G1: diagnostics for administrators. A readable map of how the parts depend on each other,
// the API reference as a searchable list, the database migration state, logs, certificate checks, model drift, and a diagnostic bundle.
import { h, route, api, fmt, download, parseHash } from './g1-core.js';
import { pageHead, card, chip, banner, button, viewState, table, kv, empty, tabs, toast, toastError, searchBox, tag } from './g1-ui.js';
import { opsPage, autoView } from './g1-ops-kit.js';

const ADMIN = ['admin'];
const KIND_LABEL = { infrastructure: 'Infrastructure', service: 'Service', external: 'Outside service', queue: 'Queue', store: 'Store' };

/* ───── FE-OPS-020 dependency map ───── */
route('/admin/platform/map', {
  title: 'Dependency map', roles: ADMIN, code: 'FE-OPS-020',
  nav: { group: 'Platform', label: 'Dependency map', icon: 'server', order: 11, groupOrder: 6 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/admin/services/graph', { signal: ctx.signal, quiet: true }), (g) => {
      const byId = new Map(g.nodes.map((n) => [n.id, n]));
      const needs = (id) => g.edges.filter((e) => e.from === id);
      const usedBy = (id) => g.edges.filter((e) => e.to === id);
      const name = (id) => byId.get(id)?.name || id;
      const problems = [...(g.dangling || []).map((d) => `Points at something that is not listed: ${typeof d === 'string' ? d : JSON.stringify(d)}`), ...(g.cycles || []).map((c) => `Circular dependency: ${[].concat(c).join(' → ')}`)];
      return h('div', { class: 'stack stack-5' },
        problems.length ? banner({ kind: 'bad', title: 'The map has problems', body: h('ul', {}, problems.map((p) => h('li', {}, p))) }) : banner({ kind: 'ok', title: 'The map is consistent', body: 'Nothing points at a missing part and nothing depends on itself.' }),
        h('div', { class: 'grid grid-2' }, g.nodes.map((n) => card({
          title: n.name, subtitle: KIND_LABEL[n.kind] || fmt.words(n.kind),
          body: h('div', { class: 'stack stack-3' },
            h('div', {}, h('strong', {}, 'Needs'), needs(n.id).length ? h('ul', { class: 'stack stack-1' }, needs(n.id).map((e) => h('li', {}, name(e.to), ' ', chip(e.mandatory ? 'warn' : 'info', e.mandatory ? 'Required' : 'Optional')))) : h('p', { class: 'muted' }, 'Nothing.')),
            h('div', {}, h('strong', {}, 'Used by'), usedBy(n.id).length ? h('ul', { class: 'stack stack-1' }, usedBy(n.id).map((e) => h('li', {}, name(e.from)))) : h('p', { class: 'muted' }, 'Nothing else.'))),
        }))),
        card({ title: 'Start-up order', subtitle: 'Parts start from the top. Each waits for the ones above it.', body: h('ol', { class: 'stack stack-1' }, (g.startOrder || []).map((id) => h('li', {}, name(id)))) }));
    }, { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Dependency map', lede: 'What each part needs, and what needs it. Read this before you turn anything off.' }), body);
  },
});

/* ───── FE-OPS-021 API reference ───── */
route('/admin/platform/reference', {
  title: 'API reference', roles: ADMIN, code: 'FE-OPS-021',
  nav: { group: 'Platform', label: 'API reference', icon: 'code', order: 12, groupOrder: 6 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/admin/api/docs', { signal: ctx.signal, quiet: true }), (spec) => {
      const rows = [];
      for (const [path, ops] of Object.entries(spec.paths || {})) {
        for (const [method, op] of Object.entries(ops)) {
          rows.push({ path, method: method.toUpperCase(), auth: op['x-auth'] || 'unknown', permission: op['x-required-permission'] || '', mfa: !!op['x-mfa-required'], self: !!op['x-self-service'], deprecated: !!op['x-deprecated'], idempotent: !!op['x-idempotency'] });
        }
      }
      const counts = rows.reduce((m, r) => { m[r.method] = (m[r.method] || 0) + 1; return m; }, {});
      return h('div', { class: 'stack stack-4' },
        h('div', { class: 'row gap-2' }, Object.entries(counts).map(([m, n]) => chip('info', `${m} ${n}`)), chip('warn', `${rows.filter((r) => r.deprecated).length} deprecated`)),
        table({
          caption: 'Every address the service answers on', exportName: 'api-reference', filter: true, pageSize: 25, initialSort: { key: 'path' },
          columns: [
            { key: 'method', label: 'Method', sortable: true },
            { key: 'path', label: 'Address', sortable: true, render: (r) => h('code', {}, r.path) },
            { key: 'auth', label: 'Who', sortable: true, render: (r) => fmt.words(r.auth) },
            { key: 'permission', label: 'Permission', sortable: true },
            { key: 'mfa', label: 'Needs MFA', render: (r) => (r.mfa ? chip('warn', 'Yes') : ''), value: (r) => (r.mfa ? 'yes' : 'no') },
            { key: 'deprecated', label: 'Old', render: (r) => (r.deprecated ? chip('bad', 'Deprecated') : ''), value: (r) => (r.deprecated ? 'yes' : 'no') },
          ],
          rows,
        }));
    }, { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'API reference', lede: 'Built from the live service, so it is never out of date.', actions: [button({ label: 'Download OpenAPI file', variant: 'ghost', onClick: async () => { try { download('measur-api.openapi.json', JSON.stringify(await api.get('/v1/admin/api/docs'), null, 2), 'application/json'); } catch (e) { toastError(e); } } })] }), body);
  },
});

/* ───── FE-OPS-022 database migrations ───── */
route('/admin/platform/migrations', {
  title: 'Database migrations', roles: ADMIN, code: 'FE-OPS-022',
  nav: { group: 'Platform', label: 'Migrations', icon: 'database', order: 13, groupOrder: 6 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/admin/b7/db/migrations', { signal: ctx.signal, quiet: true }), (m) => h('div', { class: 'stack stack-5' },
      m.ok && !(m.pending || []).length && !(m.problems || []).length
        ? banner({ kind: 'ok', title: 'The database is up to date', body: `${m.applied} of ${m.files} changes are applied.` })
        : banner({ kind: 'warn', title: 'The database needs attention', body: `${(m.pending || []).length} waiting, ${(m.problems || []).length} problems.` }),
      (m.problems || []).length ? card({ title: 'Problems', tone: 'bad', body: autoView(m.problems) }) : null,
      (m.pending || []).length ? card({ title: 'Waiting to be applied', body: h('ul', {}, m.pending.map((p) => h('li', {}, typeof p === 'string' ? p : p.name))) }) : null,
      table({
        caption: 'Each change has a fingerprint, so edits after the fact are noticed', exportName: 'migrations',
        columns: [{ key: 'name', label: 'Change', render: (r) => h('code', {}, r.name) }, { key: 'sum', label: 'Fingerprint', render: (r) => h('code', {}, r.sum) }],
        rows: Object.entries(m.checksums || {}).map(([name, sum]) => ({ name, sum })),
      })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Database migrations', lede: 'Which database changes have been applied, and whether any were altered.' }), body);
  },
});

/* ───── FE-OPS-023 to 027 smaller diagnostics ───── */
opsPage({
  path: '/admin/platform/logs', title: 'Logs and certificates', code: 'FE-OPS-023', group: 'Platform', icon: 'file', order: 14, groupOrder: 6,
  lede: 'Recent service log lines and the certificate checks.',
  panels: [
    { title: 'Recent log lines', url: '/v1/admin/b6/logs', pick: (d) => d.lines, hint: 'Newest first. Personal data is removed before it is stored.', every: 15000 },
    { title: 'Certificate checks', url: '/v1/admin/b6/tls/history', pick: (d) => d.checks },
  ],
});

opsPage({
  path: '/admin/platform/model-drift', title: 'Model drift', code: 'FE-OPS-024', group: 'Platform', icon: 'cpu', order: 15, groupOrder: 6,
  lede: 'Whether a model is behaving differently from the day it was approved.',
  inputs: [{ name: 'model', label: 'Model name', type: 'text', hint: 'For example the face-presence model.' }],
  panels: [{ title: 'Drift history', url: '/v1/admin/b6/ai/drift/{model}', pick: (d) => d.history, needs: 'Enter a model name above.' }],
  actions: [
    { title: 'Record a baseline', note: 'Sets what normal looks like. Later checks compare against it.', fields: [{ name: 'metric', label: 'Metric', type: 'text' }, { name: 'value', label: 'Value', type: 'number' }], url: '/v1/admin/b6/ai/drift/baseline', body: (v) => ({ model: v.model, metric: v.metric, value: Number(v.value) }), success: 'Baseline saved.', reload: true },
    { title: 'Check now', fields: [{ name: 'metric', label: 'Metric', type: 'text' }, { name: 'value', label: 'Latest value', type: 'number' }], url: '/v1/admin/b6/ai/drift/check', body: (v) => ({ model: v.model, metric: v.metric, value: Number(v.value) }), success: 'Checked.', show: true },
  ],
});

opsPage({
  path: '/admin/platform/record-versions', title: 'Record versions', code: 'FE-OPS-025', group: 'Platform', icon: 'history', order: 16, groupOrder: 6,
  lede: 'The current version of any record. Used to avoid two people overwriting each other.',
  inputs: [{ name: 'entity', label: 'Kind of record', type: 'text', hint: 'For example exam or threshold.' }, { name: 'id', label: 'Record id', type: 'text' }],
  panels: [{ title: 'Version', url: '/v1/admin/b6/versions/{entity}/{id}', needs: 'Enter a kind and an id above.' }],
});

opsPage({
  path: '/admin/platform/build-check', title: 'Build check', code: 'FE-OPS-026', group: 'Platform', icon: 'shield', order: 17, groupOrder: 6,
  lede: 'Prove that the running build matches the one that was recorded.',
  inputs: [{ name: 'id', label: 'Build record id', type: 'text' }],
  panels: [{ title: 'Verification', url: '/v1/admin/b6/build-manifests/{id}/verify', needs: 'Enter a build record id above.' }],
});

/* ───── FE-OPS-027 diagnostic bundle download ───── */
route('/admin/platform/diagnostics', {
  title: 'Diagnostic bundle', roles: ADMIN, code: 'FE-OPS-027',
  nav: { group: 'Platform', label: 'Diagnostic bundle', icon: 'download', order: 18, groupOrder: 6 },
  render(ctx) {
    const out = h('div', {});
    const make = async () => {
      try {
        const b = await api.get('/v1/admin/b6/diagnostics');
        out.replaceChildren(card({ title: `Bundle ${String(b.id).slice(0, 8)}`, subtitle: `Made ${fmt.dateTime(b.bundle?.generatedAt)}`, body: h('div', { class: 'stack stack-3' }, autoView(b.bundle, { depth: 1 }), button({ label: 'Download as a file', variant: 'primary', onClick: () => download(`diagnostics-${b.id}.json`, JSON.stringify(b, null, 2), 'application/json') })) }));
        toast('Bundle ready.');
      } catch (e) { toastError(e); }
    };
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Diagnostic bundle', lede: 'A summary of settings and health to send to whoever helps you.' }),
      banner({ kind: 'info', title: 'What is left out', body: 'Secrets, keys, tokens, answers and identity images are never included.' }),
      button({ label: 'Make a bundle', variant: 'primary', onClick: make }), out);
  },
});
