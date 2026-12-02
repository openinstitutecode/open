// MEASUR Proctoring frontend, Batch G1: administrator console, data governance. Retention, privacy requests, deletion proof,
// keys and certificates, evidence storage, backups, disaster recovery, access history, security events and audit reports.
import { h, route, api, navigate, fmt, mount, poll, parseHash, qs, download } from './g1-core.js';
import {
  pageHead, card, chip, button, banner, empty, viewState, kv, toast, toastError, stat, tabs, table, form, readable, livePanel, distribution, progress, barChart, lineChart,
} from './g1-ui.js';
import { toneChip } from './g1-admin.js';

const ADMIN = ['admin'];
const bytes = (n) => fmt.bytes(Number(n) || 0);

/* ───── FE-ADM-020 retention: what will be removed, and what is protected ───── */
route('/admin/retention', {
  title: 'Retention', roles: ADMIN, code: 'FE-ADM-020',
  nav: { group: 'Data', label: 'Retention', icon: 'clock', order: 1, groupOrder: 4 },
  render(ctx) {
    const q = parseHash().query;
    const horizon = Number(q.horizon || 30);
    const body = h('div', {});
    viewState(body, async () => {
      const [r, sim] = await Promise.all([
        api.get('/v1/b8/admin/retention', { signal: ctx.signal }),
        api.get(`/v1/b8/admin/retention/simulate${qs({ days: horizon })}`, { signal: ctx.signal, quiet: true }).catch(() => null),
      ]);
      return { r, sim };
    }, ({ r, sim }) => h('div', { class: 'stack stack-5' },
      r.noRetentionDate ? banner({ kind: 'warn', title: `${r.noRetentionDate} items have no retention date`, body: 'They would never be removed. Give each a date.' }) : null,
      h('div', { class: 'grid grid-4' },
        stat({ label: 'Stored items', value: r.sealedItems }),
        stat({ label: `Due in ${r.horizonDays} days`, value: r.wouldExpire?.items ?? 0 }),
        stat({ label: 'Overdue now', value: r.wouldExpire?.overdueNow ?? 0, tone: r.wouldExpire?.overdueNow ? 'bad' : undefined }),
        stat({ label: 'Kept by a legal hold', value: r.protectedByHold ?? 0 })),
      card({ title: 'By class', body: distribution({ items: Object.entries(r.byClass || {}).map(([k, v]) => ({ label: fmt.words(k), value: typeof v === 'object' ? v.items ?? 0 : v })), label: 'Items by retention class' }) }),
      sim ? card({ title: `If we ran removal for the next ${horizon} days`, body: readable(sim) }) : null,
      card({ title: 'Look further ahead', body: form({ fields: [{ name: 'horizon', label: 'Days', type: 'number', required: true, value: horizon, min: 1, max: 365 }], submitLabel: 'Simulate', onSubmit: async (v) => navigate('/admin/retention', { query: { horizon: v.horizon } }) }).el })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Retention', lede: 'How long recordings are kept, and what is held back on purpose.' }), body);
  },
});

/* ───── FE-ADM-021 privacy requests ───── */
route('/admin/privacy-requests', {
  title: 'Privacy requests', roles: ADMIN, code: 'FE-ADM-021',
  nav: { group: 'Data', label: 'Privacy requests', icon: 'shield', order: 2 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/privacy-requests', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      h('div', { class: 'grid grid-4' }, Object.entries(d.counts || {}).map(([k, v]) => stat({ label: fmt.words(k), value: v }))),
      table({ caption: 'People asking about their data', filter: { placeholder: 'Filter' }, columns: [{ key: 'kind', label: 'Request', render: (r) => fmt.words(r.kind) }, { key: 'studentRef', label: 'Who' }, { key: 'status', label: 'Status', render: (r) => fmt.words(r.status) }, { key: 'dueAt', label: 'Due', render: (r) => (r.dueAt || r.due_at ? fmt.date(r.dueAt || r.due_at) : '—') }, { key: 'overdue', label: '', render: (r) => (r.overdue ? chip('bad', 'Overdue') : null) }], rows: d.items || [], empty: { icon: 'shield', title: 'No requests', message: 'When someone asks to see or delete their data, it shows here with a due date.' } })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Privacy requests', lede: 'Each request has a legal clock. Overdue ones are marked.' }), body);
  },
});

/* ───── FE-ADM-022 deletion proof ───── */
route('/admin/deletion', {
  title: 'Deletion proof', roles: ADMIN, code: 'FE-ADM-022',
  nav: { group: 'Data', label: 'Deletion proof', icon: 'trash', order: 3 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/deletion', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      d.healthy ? banner({ kind: 'ok', title: 'Deletions are proven', body: 'Every deletion has a certificate that checks out.' }) : banner({ kind: 'warn', title: 'Some deletions are not proven', body: 'See the lists below.' }),
      h('div', { class: 'grid grid-3' }, stat({ label: 'Certificates that verify', value: d.certificates?.verified ?? 0 }), stat({ label: 'Certificates that fail', value: d.certificates?.failed ?? 0, tone: d.certificates?.failed ? 'bad' : undefined }), stat({ label: 'Deleted with no certificate', value: (d.deletedWithoutCertificate || []).length, tone: (d.deletedWithoutCertificate || []).length ? 'bad' : undefined })),
      (d.failedDeletions || []).length ? card({ title: 'Failed deletions', body: readable(d.failedDeletions) }) : null,
      (d.recentFailures || []).length ? card({ title: 'Recent failures', body: readable(d.recentFailures) }) : null), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Deletion proof', lede: 'Evidence that deleted data is really gone.' }), body);
  },
});

/* ───── FE-ADM-023 keys and certificates ───── */
route('/admin/keys', {
  title: 'Keys and certificates', roles: ADMIN, code: 'FE-ADM-023',
  nav: { group: 'Data', label: 'Keys and certificates', icon: 'key', order: 4 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/keys-and-certificates', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      (d.doFirst || []).length ? banner({ kind: 'warn', title: 'Do these first', body: h('ol', {}, d.doFirst.map((x) => h('li', {}, typeof x === 'string' ? x : x.text || JSON.stringify(x)))) }) : banner({ kind: 'ok', title: 'Nothing is due', body: 'All keys and certificates are in date.' }),
      h('div', { class: 'grid grid-3' }, stat({ label: 'Active secrets', value: d.secrets?.active ?? 0 }), stat({ label: 'Staged secrets', value: d.secrets?.staged ?? 0 }), stat({ label: 'Older than a year', value: (d.secrets?.olderThanAYear || []).length, tone: (d.secrets?.olderThanAYear || []).length ? 'warn' : undefined })),
      card({ title: 'Evidence key', body: kv([['Active key', d.evidenceKeys?.activeKeyId || 'None'], ['Last changed', d.evidenceKeys?.lastRotation ? fmt.dateTime(d.evidenceKeys.lastRotation) : 'Never']]) }),
      table({ caption: 'Certificates', columns: [{ key: 'name', label: 'Certificate' }, { key: 'expiresAt', label: 'Expires', render: (r) => fmt.date(r.expiresAt || r.expires_at) }, { key: 'daysLeft', label: 'Days left', numeric: true }], rows: d.certificates || [], empty: { icon: 'key', title: 'No certificates tracked' } })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Keys and certificates', lede: 'Secrets and certificates that must be renewed before they expire.' }), body);
  },
});

/* ───── FE-ADM-024 evidence storage ───── */
route('/admin/storage', {
  title: 'Evidence storage', roles: ADMIN, code: 'FE-ADM-024',
  nav: { group: 'Data', label: 'Evidence storage', icon: 'database', order: 5 },
  render(ctx) {
    const panel = livePanel({
      title: 'Storage', everyMs: 60000, signal: ctx.signal,
      load: () => api.get('/v1/b8/admin/storage', { signal: ctx.signal, quiet: true }),
      render: (d) => h('div', { class: 'stack stack-5' },
        h('div', { class: 'grid grid-4' }, stat({ label: 'Used', value: bytes(d.totalBytes) }), stat({ label: 'Items', value: d.items }), stat({ label: 'Quarantined', value: d.quarantined, tone: d.quarantined ? 'warn' : undefined }), stat({ label: 'Uploads stuck over a day', value: d.uploadsStuckOverADay, tone: d.uploadsStuckOverADay ? 'bad' : undefined })),
        (d.dailyBytes || []).length ? card({ title: 'Added each day', body: barChart({ data: d.dailyBytes.map((x) => ({ label: fmt.date(x.day || x.date), value: Number(x.bytes) })), label: 'Bytes added per day', format: bytes }) }) : null,
        table({ caption: 'Largest sessions', columns: [{ key: 'sessionId', label: 'Session', render: (r) => String(r.sessionId).slice(0, 8) }, { key: 'bytes', label: 'Size', numeric: true, render: (r) => bytes(r.bytes) }, { key: 'items', label: 'Items', numeric: true }], rows: d.largestSessions || [], empty: { icon: 'database', title: 'Nothing stored yet' } })),
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Evidence storage', lede: 'How much is stored, how fast it grows, and what is stuck.' }), panel);
  },
});

/* ───── FE-ADM-025 backups ───── */
route('/admin/backups', {
  title: 'Backups', roles: ADMIN, code: 'FE-ADM-025',
  nav: { group: 'Data', label: 'Backups', icon: 'archive', order: 6 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/backups', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      (d.warnings || []).length ? banner({ kind: 'warn', title: 'Backups are not safe yet', body: h('ul', {}, d.warnings.map((w) => h('li', {}, w))) }) : banner({ kind: 'ok', title: 'Backups look healthy', body: '' }),
      h('div', { class: 'grid grid-3' }, stat({ label: 'Newest backup', value: d.newestAgeMin === null ? 'None' : `${d.newestAgeMin} min ago` }), stat({ label: 'Target data loss (min)', value: d.objectives?.rpoMin ?? 'Not set' }), stat({ label: 'Last restore proved', value: d.lastRestoreVerified ? fmt.relative(d.lastRestoreVerified) : 'Never', tone: d.lastRestoreVerified ? undefined : 'warn' })),
      table({ caption: 'Backup files', columns: [{ key: 'name', label: 'File' }, { key: 'bytes', label: 'Size', numeric: true, render: (r) => bytes(r.bytes) }, { key: 'at', label: 'Made', render: (r) => fmt.dateTime(r.at || r.mtime) }], rows: d.files || [], empty: { icon: 'archive', title: 'No backups found', message: 'Set the backup folder, then take a first backup.' } })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Backups', lede: 'Copies of the data, and whether a restore has ever been proved.' }), body);
  },
});

/* ───── FE-ADM-026 disaster recovery ───── */
route('/admin/recovery', {
  title: 'Disaster recovery', roles: ADMIN, code: 'FE-ADM-026',
  nav: { group: 'Data', label: 'Disaster recovery', icon: 'life-buoy', order: 7 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/recovery', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      banner({ kind: d.readiness === 'ready' ? 'ok' : 'warn', title: d.readiness === 'ready' ? 'Ready for a disaster' : 'Not ready for a disaster', body: d.drillOverdue ? 'A practice drill is overdue.' : 'Drills are up to date.' }),
      h('div', { class: 'grid grid-3' }, stat({ label: 'Last drill', value: d.lastDrill ? fmt.relative(d.lastDrill.at || d.lastDrill) : 'Never', tone: d.lastDrill ? undefined : 'warn' }), stat({ label: 'Back up within (min)', value: d.objectives?.rpoMin ?? 'Not set' }), stat({ label: 'Back running within (min)', value: d.objectives?.rtoMin ?? 'Not set' })),
      card({ title: 'Never practised', body: (d.scenariosNeverTested || []).length ? h('ul', {}, d.scenariosNeverTested.map((s) => h('li', {}, fmt.words(s)))) : h('p', {}, 'Every scenario has been practised.') }),
      (d.drillsOverRto || []).length ? card({ title: 'Drills slower than the target', body: readable(d.drillsOverRto) }) : null), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Disaster recovery', lede: 'Whether we could get back to work after a serious failure.' }), body);
  },
});

/* ───── FE-ADM-027 who used admin powers ───── */
route('/admin/access-history', {
  title: 'Admin access history', roles: ADMIN, code: 'FE-ADM-027',
  nav: { group: 'Data', label: 'Admin access history', icon: 'history', order: 8 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/access-history', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      d.breakGlassUses ? banner({ kind: 'warn', title: `Emergency access used ${d.breakGlassUses} time${d.breakGlassUses === 1 ? '' : 's'}`, body: 'Each use must be reviewed.' }) : null,
      card({ title: 'By person', body: distribution({ items: Object.entries(d.byActor || {}).map(([k, v]) => ({ label: k, value: v })), label: 'Actions by person' }) }),
      table({ caption: 'Recent actions', filter: { placeholder: 'Filter' }, exportName: 'admin-access', pageSize: 40, columns: [{ key: 'at', label: 'When', render: (r) => fmt.dateTime(r.at) }, { key: 'actor', label: 'Who' }, { key: 'action', label: 'What', render: (r) => fmt.words(r.action) }, { key: 'target', label: 'On', render: (r) => r.target || r.targetId || '—' }], rows: d.items || [], empty: { icon: 'history', title: 'No actions recorded' } })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Admin access history', lede: 'Who used administrator powers, and when.' }), body);
  },
});

/* ───── FE-ADM-028 security events ───── */
route('/admin/security', {
  title: 'Security events', roles: ADMIN, code: 'FE-ADM-028',
  nav: { group: 'Data', label: 'Security events', icon: 'shield', order: 9 },
  render(ctx) {
    const panel = livePanel({
      title: 'Security', everyMs: 30000, signal: ctx.signal,
      load: () => api.get('/v1/b8/admin/security-events', { signal: ctx.signal, quiet: true }),
      render: (d) => h('div', { class: 'stack stack-5' },
        (d.incidents?.notificationOverdue || []).length ? banner({ kind: 'bad', title: 'People must be told', body: `${d.incidents.notificationOverdue.length} incident${d.incidents.notificationOverdue.length === 1 ? '' : 's'} passed the time allowed to notify.` }) : null,
        h('div', { class: 'grid grid-4' }, stat({ label: 'Security incidents', value: d.incidents?.total ?? 0 }), stat({ label: 'Open', value: d.incidents?.open ?? 0, tone: d.incidents?.open ? 'warn' : undefined }), stat({ label: 'Sign-in anomalies', value: d.authAnomalies?.total ?? 0 }), stat({ label: 'Probing signals', value: d.enumerationSignals ?? 0 })),
        (d.authAnomalies?.recent || []).length ? card({ title: 'Recent sign-in anomalies', body: readable(d.authAnomalies.recent) }) : null,
        card({ title: 'Open penetration-test findings', body: Object.keys(d.openPentestFindings || {}).length ? readable(d.openPentestFindings) : h('p', { class: 'muted' }, 'None open.') })),
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Security events', lede: 'Incidents, odd sign-ins and open findings.' }), panel);
  },
});

/* ───── FE-ADM-029 audit report: a signed summary of what happened in a period ───── */
route('/admin/audit-reports', {
  title: 'Audit reports', roles: ADMIN, code: 'FE-ADM-029',
  nav: { group: 'Data', label: 'Audit reports', icon: 'file-text', order: 10 },
  render() {
    const result = h('div', { 'aria-live': 'polite' });
    const day = 86400000; const iso = (t) => new Date(t).toISOString().slice(0, 10);
    const f = form({
      fields: [{ name: 'from', label: 'From', type: 'date', required: true, value: iso(Date.now() - 30 * day) }, { name: 'to', label: 'To', type: 'date', required: true, value: iso(Date.now()) }],
      columns: 2, submitLabel: 'Create the report',
      onSubmit: async (v) => {
        const r = await api.post('/v1/b8/admin/audit-reports', { from: new Date(v.from).toISOString(), to: new Date(`${v.to}T23:59:59Z`).toISOString() });
        mount(result, card({ title: 'Report', actions: [button({ label: 'Download', size: 'sm', icon: 'download', onClick: () => download(`audit-${v.from}-${v.to}.json`, JSON.stringify(r, null, 2), 'application/json') })], body: readable(r) }));
        toast('Report created.');
      },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Audit reports', lede: 'A summary of staff actions for a period, ready for an auditor.' }), card({ body: f.el }), result);
  },
});
