// MEASUR Proctoring frontend, Batch G1: administrator console, configuration side. Service overview, dependencies, the feature
// register, policies and drafts, templates, device rules, trusted origins, SEB keys, camera policy and arrangements.
// Dangerous actions ask the server for a typed confirmation phrase first; the person types it, once, within two minutes.
import { h, route, api, navigate, fmt, mount, poll, parseHash, qs } from './g1-core.js';
import {
  pageHead, card, chip, statusChip, button, banner, empty, viewState, kv, toast, toastError, confirmDialog, promptDialog,
  stat, tabs, table, form, timeline, tag, readable, breadcrumbs, livePanel, distribution, progress, modal, jsonView,
} from './g1-ui.js';
import './g1-admin-data.js';
import './g1-admin-ops.js';

const ADMIN = ['admin'];
const TONE = { ok: 'ok', warn: 'warn', degraded: 'warn', down: 'bad', critical: 'bad', not_configured: 'neutral', unknown: 'neutral' };
export const toneChip = (s, text) => chip(TONE[s] || 'neutral', text || fmt.words(s));

/** Ask the server for a phrase, make the person type it, then return the confirmation id the real action needs. */
export async function typedConfirmation(action, target, { title, consequence, confirmLabel = 'Confirm' } = {}) {
  const req = await api.post('/v1/b8/ui/confirmations', { action, target });
  const typed = await promptDialog({
    title: title || 'Type to confirm', label: `Type exactly: ${req.phrase}`, hint: consequence || 'This cannot be undone quickly. The phrase expires in two minutes.',
    required: true, confirmLabel, validate: (v) => (v.trim() === req.phrase ? null : `Type ${req.phrase} exactly.`),
  });
  if (typed === null || typed === undefined) return null;
  await api.post(`/v1/b8/ui/confirmations/${req.id}`, { phrase: typed.trim() });
  return req.id;
}

/* ───── FE-ADM-001 service overview ───── */
route('/admin', {
  title: 'Overview', roles: ADMIN, code: 'FE-ADM-001',
  nav: { group: 'Service', label: 'Overview', icon: 'home', order: 1, groupOrder: 1 },
  render(ctx) {
    const panel = livePanel({
      title: 'How the service is doing', everyMs: 20000, signal: ctx.signal,
      load: () => api.get('/v1/b8/admin/overview', { signal: ctx.signal, quiet: true }),
      render: (d) => h('div', { class: 'stack stack-5' },
        banner({ kind: d.overall === 'ok' ? 'ok' : 'warn', title: d.overall === 'ok' ? 'Everything is running' : 'Something needs attention', body: (d.services || []).filter((s) => s.status !== 'ok').map((s) => `${fmt.words(s.name || s.dependency)}: ${fmt.words(s.status)}`).join('; ') || 'No details were given.' }),
        h('div', { class: 'grid grid-4' },
          stat({ label: 'Live sessions', value: d.sessions?.liveNow ?? 0 }),
          stat({ label: 'Open alerts', value: d.openAlerts ?? 0, tone: d.openAlerts ? 'warn' : undefined }),
          stat({ label: 'Open cases', value: d.openIncidents ?? 0 }),
          stat({ label: 'Operational alerts', value: d.openOpsAlerts ?? 0, tone: d.openOpsAlerts ? 'bad' : undefined, onClick: () => navigate('/admin/ops-alerts') })),
        card({ title: 'Last 24 hours', body: distribution({ items: Object.entries(d.sessions?.last24h || {}).map(([k, v]) => ({ label: fmt.words(k), value: v })), label: 'Sessions by state' }) }),
        d.release ? card({ title: 'Running release', body: kv([['Version', d.release.version], ['Deployed', fmt.dateTime(d.release.deployed_at || d.release.deployedAt)]]) }) : null),
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Service overview', lede: 'One look to know whether exams are safe to run.' }), panel);
  },
});

/* ───── FE-ADM-002 dependencies ───── */
route('/admin/dependencies', {
  title: 'Dependencies', roles: ADMIN, code: 'FE-ADM-002',
  nav: { group: 'Service', label: 'Dependencies', icon: 'server', order: 2 },
  render(ctx) {
    const panel = livePanel({
      title: 'Services we depend on', everyMs: 30000, signal: ctx.signal,
      load: () => api.get('/v1/b8/admin/dependencies', { signal: ctx.signal, quiet: true }),
      render: (d) => table({
        caption: 'Dependencies',
        columns: [
          { key: 'dependency', label: 'Service', render: (r) => fmt.words(r.dependency) },
          { key: 'status', label: 'Status', render: (r) => toneChip(r.status, r.label?.text), value: (r) => r.status },
          { key: 'detail', label: 'Detail', render: (r) => r.detail || '—' },
          { key: 'ifDown', label: 'If it is down' },
        ],
        rows: d.items || [],
      }),
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Dependencies', lede: 'What each outside service does for us and what happens without it.' }), panel);
  },
});

/* ───── FE-ADM-004 policies: pick a policy id, see its versions, compare, edit a draft, activate, roll back ───── */
route('/admin/policies', {
  title: 'Policies', roles: ADMIN, code: 'FE-ADM-004',
  nav: { group: 'Rules', label: 'Policies', icon: 'sliders', order: 1, groupOrder: 2 },
  render(ctx) {
    const q = parseHash().query;
    const pid = q.policy || '';
    const pick = form({
      fields: [{ name: 'policy', label: 'Policy id', type: 'text', required: true, value: pid, hint: 'The policy attached to an exam. Open an exam in Camera policy to find it.' }],
      submitLabel: 'Open policy', onSubmit: async (v) => navigate('/admin/policies', { query: { policy: v.policy } }),
    });
    const body = h('div', {});
    if (pid) body.append(policyWorkspace(pid, ctx));
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Policies', lede: 'What is monitored in an exam. Changes go through a draft, a check and a typed confirmation.' }), card({ body: pick.el }), body);
  },
});

function policyWorkspace(pid, ctx) {
  const draftState = { id: null };
  const wrap = h('div', { class: 'stack stack-5' });
  const create = button({ label: 'Start a draft', variant: 'primary', onClick: async () => {
    try { const r = await api.post(`/v1/b8/admin/policies/${pid}/drafts`, {}); draftState.id = r.id || r.draftId; toast('Draft started.'); load(); } catch (e) { toastError(e); }
  } });
  const compare = h('div', {});
  viewState(compare, () => api.get(`/v1/b8/admin/policies/${pid}/compare`, { signal: ctx.signal, quiet: true }), (d) => card({ title: 'Versions', body: readable(d) }), { signal: ctx.signal, skeletonLines: 3 });
  const drafts = h('div', {});
  const load = () => {
    if (!draftState.id) { mount(drafts, card({ title: 'Draft', body: h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'No draft open. Start one to change the rules.'), create) })); return; }
    viewState(drafts, () => api.get(`/v1/b8/admin/policy-drafts/${draftState.id}`, { signal: ctx.signal }), (d) => {
      const f = form({
        fields: [
          { name: 'settings', label: 'Settings (JSON)', type: 'textarea', rows: 12, required: true, value: JSON.stringify(d.settings || {}, null, 2), hint: 'Only the settings you want to change. The server checks them before saving.' },
          { name: 'note', label: 'Why are you changing it?', type: 'text', required: true, minLength: 5, maxLength: 300, value: d.note || '' },
        ],
        submitLabel: 'Save draft',
        onSubmit: async (v) => { let settings; try { settings = JSON.parse(v.settings); } catch { throw new Error('That is not valid JSON. Check the commas and quotes.'); } await api.put(`/v1/b8/admin/policy-drafts/${draftState.id}`, { settings, note: v.note }); toast('Draft saved.'); },
      });
      return card({ title: 'Draft', subtitle: `Draft ${String(draftState.id).slice(0, 8)}`, body: h('div', { class: 'stack' }, f.el, h('div', { class: 'cluster' },
        button({ label: 'Activate', variant: 'primary', onClick: async () => {
          try { const cid = await typedConfirmation('policy.rollback', d.policy_id || pid, { title: 'Activate this draft?', consequence: 'New sessions follow these rules at once. Sessions already running keep theirs.', confirmLabel: 'Activate' }); if (!cid) return; await api.post(`/v1/b8/admin/policy-drafts/${draftState.id}/activate`, { confirmationId: cid }); toast('Activated.'); draftState.id = null; load(); } catch (e) { toastError(e); }
        } }),
        button({ label: 'Discard', variant: 'danger', onClick: async () => { try { await api.del(`/v1/b8/admin/policy-drafts/${draftState.id}`); draftState.id = null; toast('Discarded.'); load(); } catch (e) { toastError(e); } } }))) });
    }, { signal: ctx.signal });
  };
  load();
  const rollback = form({
    fields: [{ name: 'toVersion', label: 'Go back to version', type: 'number', required: true, min: 1 }, { name: 'note', label: 'Why', type: 'text', required: true, minLength: 5 }],
    submitLabel: 'Roll back', danger: true,
    onSubmit: async (v) => { const cid = await typedConfirmation('policy.rollback', pid, { title: 'Roll back this policy?', consequence: 'New sessions use the older rules.', confirmLabel: 'Roll back' }); if (!cid) throw new Error('Cancelled'); await api.post(`/v1/b8/admin/policies/${pid}/rollback`, { toVersion: Number(v.toVersion), confirmationId: cid, note: v.note }); toast('Rolled back.'); },
  });
  wrap.append(compare, drafts, card({ title: 'Roll back', body: rollback.el }));
  return wrap;
}

/* ───── FE-ADM-005 templates ───── */
route('/admin/templates', {
  title: 'Templates', roles: ADMIN, code: 'FE-ADM-005',
  nav: { group: 'Rules', label: 'Templates', icon: 'copy', order: 2 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/templates', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-3' }, d.items.map((t) => card({
      title: t.name, subtitle: t.description, actions: [t.lint?.ok === false ? chip('warn', 'Needs attention') : chip('ok', 'Ready')],
      body: h('div', { class: 'stack stack-3' }, readable(t.settings || {}), h('div', {}, button({ label: 'Apply to an exam', variant: 'secondary', size: 'sm', onClick: () => applyTemplate(t) }))),
    }))), { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'copy', title: 'No templates yet', message: 'Templates are saved sets of rules you can apply to exams.' } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Templates', lede: 'Ready-made rule sets. Applying one that collects more tells you first.' }), body);
  },
});

async function applyTemplate(t) {
  const examId = await promptDialog({ title: `Apply ${t.name}`, label: 'Exam code', required: true, confirmLabel: 'Next' });
  if (!examId) return;
  const note = await promptDialog({ title: 'Why?', label: 'Change note', required: true, minLength: 5, confirmLabel: 'Apply' });
  if (!note) return;
  try { const r = await api.post(`/v1/b8/admin/templates/${t.id}/apply`, { examId, changeNote: note }); toast(r.moreMonitoringThanBefore ? 'Applied. This collects more than before.' : 'Applied.'); } catch (e) { toastError(e); }
}

/* ───── FE-ADM-006 camera policy per exam ───── */
route('/admin/camera-policy', {
  title: 'Camera policy', roles: ADMIN, code: 'FE-ADM-006',
  nav: { group: 'Rules', label: 'Camera policy', icon: 'camera', order: 3 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/admin/camera-policy', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
      d.withIssues ? banner({ kind: 'warn', title: `${d.withIssues} exam${d.withIssues === 1 ? ' collects' : 's collect'} more than the institution baseline`, body: 'Collect only what the exam needs.' }) : banner({ kind: 'ok', title: 'All exams match the baseline', body: '' }),
      table({ caption: 'Camera settings by exam', columns: [{ key: 'examId', label: 'Exam' }, { key: 'title', label: 'Title' }, { key: 'mode', label: 'Camera', render: (r) => fmt.words(r.settings?.mode) }, { key: 'interval', label: 'Snapshot every (s)', numeric: true, render: (r) => r.settings?.snapshotIntervalSec ?? 0 }, { key: 'liveView', label: 'Live view', render: (r) => (r.settings?.liveView ? 'Yes' : 'No') }, { key: 'issues', label: 'Issues', render: (r) => ((r.issues || []).length ? chip('warn', r.issues.join('; ')) : chip('ok', 'None')) }], rows: d.items || [] })), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Camera policy', lede: 'How much each exam records, compared with the institution’s baseline.' }), body);
  },
});

/* ───── FE-ADM-007 device rules: which browsers are allowed, and a test box ───── */
route('/admin/device-rules', {
  title: 'Device rules', roles: ADMIN, code: 'FE-ADM-007',
  nav: { group: 'Rules', label: 'Device rules', icon: 'monitor', order: 4 },
  render(ctx) {
    const list = h('div', {});
    const view = viewState(list, () => api.get('/v1/b8/admin/device-rules', { signal: ctx.signal }), (d) => table({
      caption: 'Browser rules', columns: [{ key: 'browser', label: 'Browser' }, { key: 'os', label: 'System' }, { key: 'minVersion', label: 'From version', numeric: true, render: (r) => r.min_version ?? r.minVersion }, { key: 'status', label: 'Rule', render: (r) => chip(r.status === 'supported' ? 'ok' : r.status === 'warn' ? 'warn' : 'bad', fmt.words(r.status)) }, { key: 'note', label: 'Note' }], rows: d.items || [], empty: { icon: 'monitor', title: 'No rules yet', message: 'Without rules, every browser is treated as supported.' },
    }), { signal: ctx.signal, isEmpty: () => false });
    const set = form({
      fields: [
        { name: 'browser', label: 'Browser', type: 'text', required: true, hint: 'Lower case, for example chrome.' },
        { name: 'os', label: 'System', type: 'text', required: false, value: 'any' },
        { name: 'minVersion', label: 'From version', type: 'number', required: true, min: 1 },
        { name: 'status', label: 'Rule', type: 'select', required: true, options: [{ value: 'supported', label: 'Supported' }, { value: 'warn', label: 'Allowed with a warning' }, { value: 'blocked', label: 'Blocked' }] },
        { name: 'note', label: 'Note shown to the candidate', type: 'text', required: false, maxLength: 200 },
      ],
      columns: 2, submitLabel: 'Save rule',
      onSubmit: async (v) => { await api.put('/v1/b8/admin/device-rules', { browser: v.browser, os: v.os || 'any', minVersion: Number(v.minVersion), status: v.status, note: v.note || '' }); toast('Rule saved.'); view.reload(); },
    });
    const result = h('div', { 'aria-live': 'polite' });
    const test = form({
      fields: [{ name: 'userAgent', label: 'Paste a browser description', type: 'textarea', rows: 3, required: true, value: navigator.userAgent }],
      submitLabel: 'What would a candidate see?',
      onSubmit: async (v) => { const r = await api.post('/v1/b8/admin/device-rules/evaluate', { userAgent: v.userAgent }); mount(result, banner({ kind: r.status === 'supported' ? 'ok' : r.status === 'warn' ? 'warn' : 'bad', title: fmt.words(r.status || r.verdict), body: readable(r) })); },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Device rules', lede: 'Decide which browsers can sit an exam, and test a real one.' }), list, h('div', { class: 'grid grid-2' }, card({ title: 'Add or change a rule', body: set.el }), card({ title: 'Test a browser', body: h('div', { class: 'stack' }, test.el, result) })));
  },
});

/* ───── FE-ADM-008 trusted origins ───── */
route('/admin/origins', {
  title: 'Trusted origins', roles: ADMIN, code: 'FE-ADM-008',
  nav: { group: 'Rules', label: 'Trusted origins', icon: 'globe', order: 5 },
  render(ctx) {
    const list = h('div', {});
    const view = viewState(list, () => api.get('/v1/b8/admin/origins', { signal: ctx.signal }), (d) => table({
      caption: 'Sites allowed to embed or call the service',
      columns: [{ key: 'origin', label: 'Origin' }, { key: 'purpose', label: 'Purpose' }, { key: 'status', label: 'Status', render: (r) => chip(r.status === 'active' ? 'ok' : 'neutral', fmt.words(r.status)) }, { key: 'expires_at', label: 'Expires', render: (r) => (r.expires_at || r.expiresAt ? fmt.date(r.expires_at || r.expiresAt) : '—') },
        { key: 'act', label: '', sortable: false, render: (r) => (r.status === 'active' ? button({ label: 'Remove', size: 'sm', variant: 'danger', onClick: async () => { if (!(await confirmDialog({ title: `Remove ${r.origin}?`, consequence: 'Pages on that site stop working with the service.', confirmLabel: 'Remove', danger: true }))) return; try { await api.del(`/v1/b8/admin/origins/${r.id}`); toast('Removed.'); view.reload(); } catch (e) { toastError(e); } } }) : null) }],
      rows: d.items || [], empty: { icon: 'globe', title: 'No trusted origins', message: 'Add the portal address so it can open exams.' },
    }), { signal: ctx.signal, isEmpty: () => false });
    const add = form({
      fields: [{ name: 'origin', label: 'Origin', type: 'url', required: true, hint: 'For example https://portal.example.ac.ke' }, { name: 'purpose', label: 'What for', type: 'text', required: true, minLength: 5, maxLength: 120 }, { name: 'days', label: 'Valid for (days)', type: 'number', required: true, value: 365, min: 1, max: 730 }],
      submitLabel: 'Trust this origin', onSubmit: async (v) => { await api.post('/v1/b8/admin/origins', { origin: v.origin, purpose: v.purpose, days: Number(v.days) }); toast('Added.'); view.reload(); },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Trusted origins', lede: 'Only sites on this list can connect. Each one expires.' }), list, card({ title: 'Add an origin', body: add.el }));
  },
});

/* ───── FE-ADM-009 Safe Exam Browser keys ───── */
route('/admin/seb', {
  title: 'Safe Exam Browser', roles: ADMIN, code: 'FE-ADM-009',
  nav: { group: 'Rules', label: 'Safe Exam Browser', icon: 'lock', order: 6 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/admin/seb', { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-3' },
      d.problems ? banner({ kind: 'warn', title: `${d.problems} exam${d.problems === 1 ? ' has' : 's have'} a Safe Exam Browser problem`, body: 'See each exam below.' }) : null,
      d.exams.map((e) => card({
        title: e.title, subtitle: e.examId, actions: [chip(e.sebRequired ? 'info' : 'neutral', e.sebRequired ? 'Required' : 'Not required'), e.problem ? chip('warn', e.problem) : null],
        body: (e.keys || []).length ? table({ caption: `Keys for ${e.examId}`, columns: [{ key: 'id', label: 'Key', render: (r) => String(r.id).slice(0, 8) }, { key: 'status', label: 'Status', render: (r) => fmt.words(r.status) }, { key: 'act', label: '', sortable: false, render: (r) => (r.status === 'active' ? button({ label: 'Revoke', size: 'sm', variant: 'danger', onClick: async () => { try { const cid = await typedConfirmation('seb.key.revoke', r.id, { title: 'Revoke this key?', consequence: 'Candidates using it can no longer start.', confirmLabel: 'Revoke' }); if (!cid) return; await api.post(`/v1/b8/admin/seb/keys/${r.id}/revoke`, { confirmationId: cid }); toast('Revoked.'); view.reload(); } catch (e) { toastError(e); } } }) : null) }], rows: e.keys }) : h('p', { class: 'muted' }, 'No keys.'),
      }))), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Safe Exam Browser', lede: 'Which exams need it, and which keys are valid.' }), body);
  },
});

/* ───── FE-ADM-010 arrangements: approve requests from the exam office ───── */
route('/admin/accommodations', {
  title: 'Approve arrangements', roles: ADMIN, code: 'FE-ADM-010',
  nav: { group: 'People', label: 'Arrangements', icon: 'accessibility', order: 1, groupOrder: 3 },
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/admin/accommodations', { signal: ctx.signal }), (d) => table({
      caption: 'Arrangement requests', filter: { placeholder: 'Find a candidate' },
      columns: [{ key: 'studentRef', label: 'Candidate' }, { key: 'kind', label: 'Arrangement', render: (r) => fmt.words(r.kind) }, { key: 'requestedBy', label: 'Requested by' }, { key: 'status', label: 'Status', render: (r) => chip(r.status === 'approved' ? 'ok' : 'warn', fmt.words(r.status)) },
        { key: 'act', label: '', sortable: false, render: (r) => (r.status === 'pending' ? button({ label: 'Approve', size: 'sm', variant: 'primary', onClick: async () => { try { await api.post(`/v1/b8/admin/accommodations/${r.id}/approve`, {}); toast('Approved.'); view.reload(); } catch (e) { toastError(e); } } }) : null) }],
      rows: d.items || [], empty: { icon: 'accessibility', title: 'No requests' },
    }), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Approve arrangements', lede: 'Someone else must approve, never the person who asked.' }), body);
  },
});

// The deeper operational pages are described with the ops kit; importing them registers their routes.
import './g1-ops-platform.js';
import './g1-ops-security.js';
import './g1-ops-integration.js';
import './g1-ops-diagnostics.js';
import './g1-ops-more.js';
import './g1-admin-wall.js';
