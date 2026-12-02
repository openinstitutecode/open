// MEASUR Proctoring frontend, Batch G1: administrator console, operations. Integrations, webhooks, notifications, background jobs,
// dead letters, AI models and thresholds, operational alerts, performance, costs, releases, maintenance and configuration drift.
import { h, route, api, navigate, fmt, mount, poll, parseHash, qs } from './g1-core.js';
import {
  pageHead, card, chip, button, banner, empty, viewState, kv, toast, toastError, confirmDialog, promptDialog, stat, tabs, table, form, readable, livePanel, distribution, progress, barChart,
} from './g1-ui.js';
import { toneChip } from './g1-admin.js';

const ADMIN = ['admin'];

/* ───── FE-ADM-040 integrations: the portal and other links. Secrets are named, never typed. ───── */
route('/admin/integrations', {
  title: 'Integrations', roles: ADMIN, code: 'FE-ADM-040',
  nav: { group: 'Operations', label: 'Integrations', icon: 'link', order: 1, groupOrder: 5 },
  render(ctx) {
    const list = h('div', {});
    const view = viewState(list, () => api.get('/v1/b8/admin/integrations', { signal: ctx.signal }), (d) => table({
      caption: 'Connections to other systems',
      columns: [{ key: 'name', label: 'System', render: (r) => fmt.words(r.name) }, { key: 'enabled', label: 'State', render: (r) => chip(r.enabled ? 'ok' : 'neutral', r.enabled ? 'On' : 'Off') }, { key: 'settings', label: 'Settings', render: (r) => Object.keys(r.settings || {}).join(', ') || '—' }, { key: 'updated_by', label: 'Changed by', render: (r) => r.updated_by || '—' }],
      rows: d.items || [], empty: { icon: 'link', title: 'Nothing connected yet', message: 'Add the portal connection below.' },
    }), { signal: ctx.signal, isEmpty: () => false });
    const f = form({
      fields: [
        { name: 'name', label: 'System', type: 'select', required: true, options: ['portal', 'eligibility', 'policy_pull', 'outcome_delivery', 'helpdesk'].map((v) => ({ value: v, label: fmt.words(v) })) },
        { name: 'base_url', label: 'Address', type: 'url', required: true },
        { name: 'api_key_env', label: 'Name of the setting that holds the key', type: 'text', required: true, hint: 'Capital letters and underscores, for example PORTAL_API_KEY. The key itself is never typed here.' },
      ],
      submitLabel: 'Save connection',
      onSubmit: async (v) => { await api.put(`/v1/b8/admin/integrations/${v.name}`, { base_url: v.base_url, api_key_env: v.api_key_env }); toast('Saved.'); view.reload(); },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Integrations', lede: 'Where the service talks to the school portal and others.' }), list, card({ title: 'Add or change a connection', body: f.el }));
  },
});

/* ───── FE-ADM-041 failed deliveries, grouped by cause, with a retry ───── */
route('/admin/integration-failures', {
  title: 'Integration failures', roles: ADMIN, code: 'FE-ADM-041',
  nav: { group: 'Operations', label: 'Integration failures', icon: 'alert', order: 2 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/admin/integration-failures', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      d.total ? banner({ kind: 'warn', title: `${d.total} failed`, body: 'Grouped by cause so one fix can clear many.' }) : banner({ kind: 'ok', title: 'No failures', body: '' }),
      (d.groups || []).length ? card({ title: 'By cause', body: distribution({ items: d.groups.map((g) => ({ label: g.cause || fmt.words(g.kind || g.reason), value: g.count || g.n })), label: 'Failures by cause' }) }) : null,
      table({ caption: 'Failed deliveries', columns: [{ key: 'integration', label: 'System', render: (r) => fmt.words(r.integration || r.name) }, { key: 'error', label: 'What went wrong', render: (r) => r.error || r.last_error || '—' }, { key: 'at', label: 'When', render: (r) => fmt.relative(r.at || r.created_at) },
        { key: 'act', label: '', sortable: false, render: (r) => button({ label: 'Try again', size: 'sm', onClick: async () => { try { await api.post(`/v1/b8/admin/integration-failures/${r.id}/retry`, {}); toast('Queued to retry.'); view.reload(); } catch (e) { toastError(e); } } }) }], rows: d.items || [], empty: { icon: 'check', title: 'Nothing failed' } })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Integration failures', lede: 'Messages to other systems that did not arrive.' }), body);
  },
});

/* ───── FE-ADM-042 webhooks ───── */
route('/admin/webhooks', {
  title: 'Webhook deliveries', roles: ADMIN, code: 'FE-ADM-042',
  nav: { group: 'Operations', label: 'Webhooks', icon: 'send', order: 3 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/webhooks', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      h('div', { class: 'grid grid-4' }, stat({ label: `Sent in ${d.days} days`, value: d.summary.total }), stat({ label: 'Delivered', value: `${d.summary.successPct}%` }), stat({ label: 'Median delay', value: d.summary.medianLatencyMs === null ? '—' : `${d.summary.medianLatencyMs} ms` }), stat({ label: 'Failed', value: d.summary.failed, tone: d.summary.failed ? 'bad' : undefined })),
      table({ caption: 'Deliveries', pageSize: 30, filter: { placeholder: 'Filter' }, columns: [{ key: 'event', label: 'Event', render: (r) => fmt.words(r.event || r.type) }, { key: 'status', label: 'Result', render: (r) => chip(r.status === 'delivered' ? 'ok' : r.status === 'failed' ? 'bad' : 'warn', fmt.words(r.status)) }, { key: 'attempts', label: 'Tries', numeric: true }, { key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at || r.created_at) }], rows: d.items || [], empty: { icon: 'send', title: 'No deliveries yet' } })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Webhook deliveries', lede: 'Messages we send to other systems, and whether they got through.' }), body);
  },
});

/* ───── FE-ADM-043 notification providers ───── */
route('/admin/notifications', {
  title: 'Notification providers', roles: ADMIN, code: 'FE-ADM-043',
  nav: { group: 'Operations', label: 'Notifications', icon: 'bell', order: 4 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/notification-providers', { signal: ctx.signal }), (d) => h('div', { class: 'grid grid-auto' }, Object.entries(d.channels || {}).map(([name, c]) => card({
      title: fmt.words(name), actions: [chip(c.configured ? 'ok' : 'neutral', c.configured ? 'Set up' : 'Not set up')],
      body: h('div', { class: 'stack stack-3' }, h('p', {}, c.advice), c.configured ? kv([['Sent in 24 h', c.last24h?.total], ['Failed', c.last24h?.failed], ['Success', `${c.last24h?.successPct}%`]]) : null, (c.topFailureReasons || []).length ? readable(c.topFailureReasons) : null),
    }))), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Notification providers', lede: 'How candidates and staff are told things: email, SMS and others.' }), body);
  },
});

/* ───── FE-ADM-044 background jobs ───── */
route('/admin/jobs', {
  title: 'Background jobs', roles: ADMIN, code: 'FE-ADM-044',
  nav: { group: 'Operations', label: 'Background jobs', icon: 'cpu', order: 5 },
  render(ctx) {
    const panel = livePanel({
      title: 'Jobs', everyMs: 15000, signal: ctx.signal,
      load: () => api.get('/v1/b8/admin/jobs', { signal: ctx.signal, quiet: true }),
      render: (d) => h('div', { class: 'stack stack-5' },
        (d.stuck || []).length ? banner({ kind: 'bad', title: `${d.stuck.length} stuck`, body: 'These started and never finished.' }) : null,
        (d.schedulesOverdue || []).length ? banner({ kind: 'warn', title: 'A scheduled job is late', body: (d.schedulesOverdue || []).map((s) => fmt.words(s.name || s)).join(', ') }) : null,
        card({ title: 'By state', body: distribution({ items: Object.entries(d.byStatus || {}).map(([k, v]) => ({ label: fmt.words(k), value: v })), label: 'Jobs by state' }) }),
        table({ caption: 'Schedules', columns: [{ key: 'name', label: 'Job', render: (r) => fmt.words(r.name) }, { key: 'everyMs', label: 'Every', render: (r) => (r.everyMs ? fmt.duration(r.everyMs) : '—') }, { key: 'lastRunAt', label: 'Last run', render: (r) => (r.lastRunAt ? fmt.relative(r.lastRunAt) : 'Never') }], rows: d.schedules || [], empty: { icon: 'cpu', title: 'No schedules' } })),
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Background jobs', lede: 'Work the service does by itself: uploads, reports, clean-up.' }), panel);
  },
});

/* ───── FE-ADM-045 dead letters: replaying needs a reason, and a second person approves ───── */
route('/admin/dead-letters', {
  title: 'Dead letters', roles: ADMIN, code: 'FE-ADM-045',
  nav: { group: 'Operations', label: 'Dead letters', icon: 'inbox', order: 6 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/admin/dead-letters', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      card({ title: 'By type', body: distribution({ items: Object.entries(d.byType || {}).map(([k, v]) => ({ label: fmt.words(k), value: v })), label: 'Dead jobs by type' }) }),
      table({ caption: 'Jobs that gave up', columns: [{ key: 'type', label: 'Type', render: (r) => fmt.words(r.type) }, { key: 'error', label: 'Last error', render: (r) => r.last_error || r.error || '—' }, { key: 'at', label: 'Died', render: (r) => fmt.relative(r.updated_at || r.at) },
        { key: 'act', label: '', sortable: false, render: (r) => button({ label: 'Ask to replay', size: 'sm', onClick: async () => { const reason = await promptDialog({ title: 'Why replay this?', label: 'Reason', multiline: true, minLength: 10, confirmLabel: 'Ask' }); if (!reason) return; try { await api.post(`/v1/b8/admin/dead-letters/${r.id}/replay`, { reason }); toast('Asked. A second administrator approves it.'); view.reload(); } catch (e) { toastError(e); } } }) }], rows: d.items || [], empty: { icon: 'check', title: 'No dead jobs' } })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Dead letters', lede: 'Jobs that failed too many times. Replaying one is a deliberate act.' }), body);
  },
});

/* ───── FE-ADM-046 AI models, thresholds and how well each rule does ───── */
route('/admin/models', {
  title: 'AI models', roles: ADMIN, code: 'FE-ADM-046',
  nav: { group: 'Operations', label: 'AI models', icon: 'brain', order: 7 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, async () => {
      const [m, p] = await Promise.all([api.get('/v1/b8/admin/models', { signal: ctx.signal }), api.get('/v1/b8/admin/ai-performance', { signal: ctx.signal })]);
      return { m, p };
    }, ({ m, p }) => h('div', { class: 'stack stack-5' },
      banner({ kind: 'info', title: 'Indicators only', body: 'Models raise indicators for people to look at. They never decide an outcome.' }),
      card({ title: 'Registered models', body: table({ caption: 'Models', columns: [{ key: 'name', label: 'Model' }, { key: 'version', label: 'Version' }, { key: 'status', label: 'Status', render: (r) => fmt.words(r.status) }], rows: m.models || [], empty: { icon: 'brain', title: 'No models registered', message: 'Rule-based indicators run without models.' } }) }),
      card({ title: 'How each rule does', subtitle: `Since ${fmt.date(p.period?.since)}`, body: table({ caption: 'Rule performance', columns: [{ key: 'rule', label: 'Rule' }, { key: 'raised', label: 'Raised', numeric: true }, { key: 'dismissedPct', label: 'Dismissed (%)', numeric: true }, { key: 'note', label: 'Note' }, { key: 'act', label: '', sortable: false, render: (r) => h('a', { href: `#/admin/thresholds?rule=${encodeURIComponent(r.rule)}` }, 'Thresholds') }], rows: p.rules || [], empty: { title: 'No data yet' } }) })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'AI models', lede: 'What runs, how often a person agreed with it, and how to tune it.' }), body);
  },
});

route('/admin/thresholds', {
  title: 'Thresholds', roles: ADMIN, code: 'FE-ADM-047',
  render(ctx) {
    const rule = parseHash().query.rule || 'rule.gaze';
    const pick = form({ fields: [{ name: 'rule', label: 'Rule', type: 'text', required: true, value: rule }], submitLabel: 'Open', onSubmit: async (v) => navigate('/admin/thresholds', { query: { rule: v.rule } }) });
    const body = h('div', {});
    viewState(body, async () => {
      const [cur, impact] = await Promise.all([api.get(`/v1/b8/admin/thresholds/${encodeURIComponent(rule)}`, { signal: ctx.signal, quiet: true }).catch(() => []), (parseHash().query.value ? api.get(`/v1/b8/admin/thresholds/${encodeURIComponent(rule)}/impact${qs({ value: parseHash().query.value })}`, { signal: ctx.signal, quiet: true }).catch(() => null) : Promise.resolve(null))]);
      return { cur, impact };
    }, ({ cur, impact }) => h('div', { class: 'stack stack-5' },
      impact ? card({ title: 'What a change would do', body: readable(impact) }) : null,
      card({ title: 'History', body: table({ caption: 'Versions', columns: [{ key: 'version', label: 'Version', numeric: true }, { key: 'value', label: 'Value', numeric: true }, { key: 'status', label: 'Status', render: (r) => fmt.words(r.status) }, { key: 'proposed_by', label: 'Proposed by' }, { key: 'reason', label: 'Why' }], rows: Array.isArray(cur) ? cur : cur.items || [], empty: { title: 'No changes yet' } }) }),
      card({ title: 'Propose a change', subtitle: 'A second administrator approves it.', body: form({ fields: [{ name: 'value', label: 'New value (0 to 1)', type: 'number', required: true, min: 0, max: 1, step: 0.01 }, { name: 'reason', label: 'Why', type: 'textarea', rows: 3, required: true, minLength: 10 }], submitLabel: 'Propose', onSubmit: async (v) => { await api.post(`/v1/b8/admin/thresholds/${encodeURIComponent(rule)}`, { value: Number(v.value), reason: v.reason }); toast('Proposed.'); } }).el })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Thresholds', lede: 'How sure a model must be before it raises an indicator.' }), card({ body: pick.el }), body);
  },
});

/* ───── FE-ADM-048 operational alerts ───── */
route('/admin/ops-alerts', {
  title: 'Operational alerts', roles: ADMIN, code: 'FE-ADM-048',
  nav: { group: 'Operations', label: 'Operational alerts', icon: 'bell', order: 8, badge: () => api.get('/v1/b8/admin/ops-alerts', { quiet: true }).then((d) => d.count || 0) },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/admin/ops-alerts', { signal: ctx.signal, quiet: true }), (d) => h('div', { class: 'stack stack-3' },
      d.unacknowledgedCritical ? banner({ kind: 'bad', title: `${d.unacknowledgedCritical} critical, nobody has seen`, body: 'Acknowledge so others know someone is on it.' }) : null,
      d.items.map((a) => card({ title: a.title || fmt.words(a.kind), subtitle: fmt.relative(a.at || a.created_at), actions: [chip(['critical', 'high'].includes(a.severity) ? 'bad' : 'warn', fmt.words(a.severity))],
        body: h('div', { class: 'stack stack-3' }, h('p', {}, a.detail || a.message || ''), h('div', { class: 'cluster' },
          a.acknowledged_by ? chip('info', `Seen by ${a.acknowledged_by}`) : button({ label: 'I am on it', size: 'sm', onClick: async () => { try { await api.post(`/v1/b8/admin/ops-alerts/${a.id}/acknowledge`, {}); toast('Acknowledged.'); view.reload(); } catch (e) { toastError(e); } } }),
          button({ label: 'Resolved', size: 'sm', variant: 'primary', onClick: async () => { const note = await promptDialog({ title: 'What fixed it?', label: 'Note', multiline: true, minLength: 5, confirmLabel: 'Resolve' }); if (!note) return; try { await api.post(`/v1/b8/admin/ops-alerts/${a.id}/resolve`, { note }); toast('Resolved.'); view.reload(); } catch (e) { toastError(e); } } }))) }))), { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'check', title: 'No operational alerts', message: 'Problems with the service itself appear here.' } });
    poll(() => view.reload(), 15000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Operational alerts', lede: 'Problems with the service, not with candidates.' }), body);
  },
});

/* ───── FE-ADM-049 performance and costs ───── */
route('/admin/performance', {
  title: 'Performance', roles: ADMIN, code: 'FE-ADM-049',
  nav: { group: 'Operations', label: 'Performance', icon: 'activity', order: 9 },
  render(ctx) {
    const panel = livePanel({
      title: 'Last 24 hours', everyMs: 30000, signal: ctx.signal,
      load: () => api.get('/v1/b8/admin/performance', { signal: ctx.signal, quiet: true }),
      render: (d) => h('div', { class: 'stack stack-5' },
        h('div', { class: 'grid grid-3' }, stat({ label: 'Requests', value: d.requests }), stat({ label: 'Errors', value: `${d.errorPct}%`, tone: d.errorPct > 1 ? 'bad' : undefined }), stat({ label: 'Available', value: d.availabilityPct === null ? '—' : `${d.availabilityPct}%` })),
        table({ caption: 'Slowest routes', columns: [{ key: 'route', label: 'Route' }, { key: 'p95Ms', label: 'Slowest 5% (ms)', numeric: true }, { key: 'count', label: 'Calls', numeric: true }], rows: d.slowest || [], empty: { title: 'No traffic yet' } }),
        h('p', { class: 'small muted' }, d.measuredFrom)),
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Performance', lede: 'How fast and how reliably the service answers.' }), panel);
  },
});

route('/admin/costs', {
  title: 'Costs', roles: ADMIN, code: 'FE-ADM-050',
  nav: { group: 'Operations', label: 'Costs', icon: 'wallet', order: 10 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/costs', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      (d.overBudget || []).length ? banner({ kind: 'bad', title: 'Over budget', body: d.overBudget.map((o) => fmt.words(o.name || o)).join(', ') }) : banner({ kind: 'ok', title: 'Within budget', body: `${d.month}, day ${d.dayOfMonth}` }),
      card({ title: 'Messages', body: table({ caption: 'Notification cost', columns: [{ key: 'channel', label: 'Channel' }, { key: 'count', label: 'Sent', numeric: true }, { key: 'cost', label: 'Cost', numeric: true }], rows: d.notifications || [], empty: { title: 'Nothing sent this month' } }) }),
      card({ title: 'AI', body: table({ caption: 'AI cost', columns: [{ key: 'model', label: 'Model' }, { key: 'calls', label: 'Calls', numeric: true }, { key: 'cost', label: 'Cost', numeric: true }], rows: d.ai || [], empty: { title: 'No AI use this month' } }) })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Costs', lede: 'What messages and AI cost this month against the budget.' }), body);
  },
});

/* ───── FE-ADM-051 releases and flags ───── */
route('/admin/releases', {
  title: 'Releases and flags', roles: ADMIN, code: 'FE-ADM-051',
  nav: { group: 'Operations', label: 'Releases and flags', icon: 'flag', order: 11 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/admin/releases', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      d.current ? card({ title: 'Running now', body: kv([['Version', d.current.version], ['Deployed', fmt.dateTime(d.current.deployed_at || d.current.deployedAt)]]) }) : banner({ kind: 'info', title: 'No release recorded', body: '' }),
      table({ caption: 'Feature switches', columns: [{ key: 'name', label: 'Switch' }, { key: 'enabled', label: 'State', render: (r) => chip(r.enabled ? 'ok' : 'neutral', r.enabled ? 'On' : 'Off') }, { key: 'rolloutPct', label: 'Share of users (%)', numeric: true, render: (r) => r.rollout_pct ?? r.rolloutPct ?? 100 },
        { key: 'act', label: '', sortable: false, render: (r) => button({ label: r.enabled ? 'Turn off' : 'Turn on', size: 'sm', onClick: async () => { const reason = await promptDialog({ title: `${r.enabled ? 'Turn off' : 'Turn on'} ${r.name}?`, label: 'Reason', minLength: 5, confirmLabel: 'Change' }); if (!reason) return; try { await api.put(`/v1/b8/admin/flags/${r.name}`, { enabled: !r.enabled, rolloutPct: r.rollout_pct ?? 100, reason }); toast('Changed.'); view.reload(); } catch (e) { toastError(e); } } }) }], rows: d.flags || [], empty: { icon: 'flag', title: 'No switches defined' } }),
      table({ caption: 'Release history', columns: [{ key: 'version', label: 'Version' }, { key: 'status', label: 'Status', render: (r) => fmt.words(r.status) }, { key: 'deployed_by', label: 'By' }, { key: 'deployed_at', label: 'When', render: (r) => fmt.dateTime(r.deployed_at) }], rows: d.releases || [] })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Releases and flags', lede: 'What version is running, and which features are switched on.' }), body);
  },
});

/* ───── FE-ADM-052 maintenance windows ───── */
route('/admin/maintenance', {
  title: 'Maintenance', roles: ADMIN, code: 'FE-ADM-052',
  nav: { group: 'Operations', label: 'Maintenance', icon: 'tool', order: 12 },
  render(ctx) {
    const list = h('div', {});
    const view = viewState(list, () => api.get('/v1/b8/admin/maintenance', { signal: ctx.signal }), (d) => table({
      caption: 'Planned maintenance', columns: [{ key: 'title', label: 'What' }, { key: 'starts_at', label: 'Starts', render: (r) => fmt.dateTime(r.starts_at || r.startsAt) }, { key: 'minutes', label: 'Minutes', numeric: true }, { key: 'status', label: 'Status', render: (r) => fmt.words(r.status) },
        { key: 'act', label: '', sortable: false, render: (r) => (r.status === 'scheduled' ? button({ label: 'Cancel', size: 'sm', onClick: async () => { if (!(await confirmDialog({ title: 'Cancel this window?', consequence: 'Candidates are told it is no longer planned.', confirmLabel: 'Cancel it' }))) return; try { await api.del(`/v1/b8/admin/maintenance/${r.id}`); toast('Cancelled.'); view.reload(); } catch (e) { toastError(e); } } }) : null) }],
      rows: d.items || [], empty: { icon: 'tool', title: 'Nothing planned' },
    }), { signal: ctx.signal, isEmpty: () => false });
    const soon = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16);
    const f = form({
      fields: [{ name: 'title', label: 'What is happening', type: 'text', required: true, minLength: 5 }, { name: 'startsAt', label: 'Starts', type: 'datetime-local', required: true, value: soon }, { name: 'minutes', label: 'How long (minutes)', type: 'number', required: true, min: 5, max: 720, value: 60 }, { name: 'reason', label: 'Why', type: 'text', required: false }],
      columns: 2, submitLabel: 'Schedule',
      onSubmit: async (v) => { await api.post('/v1/b8/admin/maintenance', { title: v.title, startsAt: new Date(v.startsAt).toISOString(), minutes: Number(v.minutes), reason: v.reason || '' }); toast('Scheduled. Candidates are warned in advance.'); view.reload(); },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Maintenance', lede: 'Plan downtime outside exam times. Candidates are told ahead.' }), list, card({ title: 'Schedule a window', body: f.el }));
  },
});

/* ───── FE-ADM-053 configuration drift ───── */
route('/admin/drift', {
  title: 'Configuration drift', roles: ADMIN, code: 'FE-ADM-053',
  nav: { group: 'Operations', label: 'Configuration drift', icon: 'git-branch', order: 13 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/drift', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      (d.migrations?.notApplied || []).length ? banner({ kind: 'bad', title: 'Database changes are missing', body: d.migrations.notApplied.join(', ') }) : banner({ kind: 'ok', title: 'Database is up to date', body: `${d.migrations?.applied} of ${d.migrations?.shipped} changes applied.` }),
      card({ title: 'Settings documented but not set', body: (d.environment?.documentedButUnset || []).length ? h('ul', {}, d.environment.documentedButUnset.map((x) => h('li', {}, h('code', {}, x)))) : h('p', {}, 'All documented settings are set.') }),
      card({ title: 'Settings in use but not documented', body: (d.environment?.undocumentedSet || []).length ? h('ul', {}, d.environment.undocumentedSet.map((x) => h('li', {}, h('code', {}, x)))) : h('p', {}, 'Nothing unexpected.') })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Configuration drift', lede: 'Where the running service differs from what is documented.' }), body);
  },
});
