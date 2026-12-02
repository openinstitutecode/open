// MEASUR Proctoring frontend, Batch G1: more administrator tools. Where alerts are sent, how an incident runbook proceeds,
// a risk heat map, threshold history, media providers, and portal eligibility and receipt lookups.
import { h, route, api, fmt, parseHash, navigate } from './g1-core.js';
import { pageHead, card, chip, banner, button, viewState, table, kv, form, tabs, progress, toast, toastError, confirmDialog, empty } from './g1-ui.js';
import { opsPage, autoView } from './g1-ops-kit.js';

const ADMIN = ['admin'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];

/* ───── FE-SEC-020 alert routing ───── */
route('/admin/security/alert-routes', {
  title: 'Where alerts go', roles: ADMIN, code: 'FE-SEC-020',
  nav: { group: 'Security', label: 'Where alerts go', icon: 'bell', order: 20, groupOrder: 7 },
  render(ctx) {
    const list = h('div', {});
    const view = viewState(list, () => api.get('/v1/admin/b7/security/alert-routes', { signal: ctx.signal, quiet: true }), (d) => table({
      caption: 'Rules run in order. An alert goes to every rule it matches.', exportName: 'alert-routes',
      columns: [
        { key: 'kind_pattern', label: 'Kind of alert', render: (r) => h('code', {}, r.kind_pattern) },
        { key: 'min_severity', label: 'From', render: (r) => chip(r.min_severity === 'critical' || r.min_severity === 'high' ? 'bad' : 'warn', fmt.words(r.min_severity)) },
        { key: 'channel', label: 'Goes to', render: (r) => `${fmt.words(r.channel)}${r.target ? ` · ${r.target}` : ''}` },
        { key: 'quiet_hours_bypass', label: 'At night', render: (r) => (r.quiet_hours_bypass ? chip('warn', 'Sent at once') : chip('info', 'Waits for morning')), value: (r) => r.quiet_hours_bypass },
        { key: 'default', label: '', render: (r) => (r.default ? chip('info', 'Built in') : '') },
      ],
      rows: d.routes || [],
    }), { signal: ctx.signal, isEmpty: () => false });
    const add = form({
      fields: [
        { name: 'kindPattern', label: 'Kind of alert (pattern)', type: 'text', required: true, hint: 'A pattern such as ^auth_ matches every alert whose kind starts with auth_.' },
        { name: 'minSeverity', label: 'Send from this weight up', type: 'select', required: true, options: SEVERITIES.map((s) => ({ value: s, label: fmt.words(s) })), value: 'high' },
        { name: 'channel', label: 'Send to', type: 'select', required: true, options: [{ value: 'ops', label: 'Operations contacts' }, { value: 'email', label: 'One email address' }, { value: 'helpdesk', label: 'Help desk' }], value: 'ops' },
        { name: 'target', label: 'Email address', type: 'email', required: false, hint: 'Only for “One email address”.' },
        { name: 'quietHoursBypass', label: 'Send even at night (22:00 to 06:00)', type: 'checkbox', required: false },
      ],
      columns: 2, submitLabel: 'Add rule',
      onSubmit: async (v) => {
        if (v.channel === 'email' && !v.target) throw new Error('Enter the email address.');
        await api.post('/v1/admin/b7/security/alert-routes', { kindPattern: v.kindPattern, minSeverity: v.minSeverity, channel: v.channel, target: v.target || null, quietHoursBypass: !!v.quietHoursBypass });
        toast('Rule added.'); view.reload();
      },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Where alerts go', lede: 'Who hears about security alerts, and when.' }), list, card({ title: 'Add a rule', body: add.el }));
  },
});

/* ───── FE-SEC-021 security incident runbook ───── */
route('/admin/security/incident-runbook', {
  title: 'Security incident runbook', roles: ADMIN, code: 'FE-SEC-021',
  nav: { group: 'Security', label: 'Incident runbook', icon: 'shield', order: 21, groupOrder: 7 },
  render(ctx) {
    const id = parseHash().query.id || '';
    const host = h('div', {});
    const picker = form({ fields: [{ name: 'id', label: 'Security incident id', type: 'text', required: true, value: id }], submitLabel: 'Open', onSubmit: async (v) => navigate('/admin/security/incident-runbook', { query: { id: v.id } }) });
    if (id) {
      const view = viewState(host, () => api.get(`/v1/admin/b7/security/incidents/${encodeURIComponent(id)}`, { signal: ctx.signal, quiet: true }), (d) => {
        const steps = d.steps || d.runbook?.steps || [];
        const done = steps.filter((s) => s.done || s.completedAt).length;
        return h('div', { class: 'stack stack-4' },
          card({ title: `Incident ${id.slice(0, 12)}`, subtitle: `State: ${fmt.words(d.state || d.status || 'unknown')}`, body: steps.length ? progress({ value: done, max: steps.length, label: `${done} of ${steps.length} steps done` }) : null }),
          steps.length ? card({ title: 'Steps', body: h('ol', { class: 'stack stack-2' }, steps.map((s) => h('li', { class: 'row-between' },
            h('span', {}, s.text || s.title || fmt.words(s.step || s.code)),
            s.done || s.completedAt ? chip('ok', 'Done') : button({ label: 'Mark done', variant: 'ghost', onClick: async () => { try { await api.post(`/v1/admin/b7/security/incidents/${encodeURIComponent(id)}/steps`, { step: s.step || s.code || s.id }); toast('Step recorded.'); view.reload(); } catch (e) { toastError(e); } } })))) }) : card({ title: 'Details', body: autoView(d) }),
          card({ title: 'Move to the next stage', body: form({
            fields: [{ name: 'to', label: 'Stage', type: 'select', required: true, options: ['contained', 'eradicated', 'recovered', 'closed'].map((s) => ({ value: s, label: fmt.words(s) })) }, { name: 'note', label: 'What changed', type: 'textarea', rows: 2, required: true, minLength: 10 }],
            submitLabel: 'Move', onSubmit: async (v) => { if (!(await confirmDialog({ title: 'Move this incident?', consequence: 'The move is recorded with your note and cannot be undone.', confirmLabel: 'Move' }))) throw new Error('Cancelled'); await api.post(`/v1/admin/b7/security/incidents/${encodeURIComponent(id)}/transition`, { to: v.to, note: v.note }); toast('Moved.'); view.reload(); },
          }).el }),
          button({ label: 'Start the runbook', variant: 'ghost', onClick: async () => { try { await api.post(`/v1/admin/b7/security/incidents/${encodeURIComponent(id)}/start`, {}); toast('Runbook started.'); view.reload(); } catch (e) { toastError(e); } } }));
      }, { signal: ctx.signal });
    }
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Security incident runbook', lede: 'Work through each step in order. Each is recorded with your name.' }), card({ body: picker.el }), host);
  },
});

/* ───── FE-SEC-022 risk heat map ───── */
route('/admin/security/risk-map', {
  title: 'Risk heat map', roles: ADMIN, code: 'FE-SEC-022',
  nav: { group: 'Security', label: 'Risk heat map', icon: 'flag', order: 22, groupOrder: 7 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/admin/b6/risks', { signal: ctx.signal, quiet: true }), (d) => {
      const risks = d.risks || [];
      const cells = new Map();
      for (const r of risks) { const k = `${r.likelihood}:${r.impact}`; (cells.get(k) || cells.set(k, []).get(k)).push(r); }
      const grid = h('div', { class: 'risk-grid', role: 'table', 'aria-label': 'Risks by likelihood and impact' });
      for (let like = 5; like >= 1; like--) {
        for (let imp = 1; imp <= 5; imp++) {
          const here = cells.get(`${like}:${imp}`) || [];
          const score = like * imp;
          grid.append(h('div', { class: `risk-cell risk-${score >= 15 ? 'high' : score >= 8 ? 'mid' : 'low'}`, role: 'cell', title: here.map((r) => r.title).join('\n') || 'No risks here' }, here.length ? h('strong', {}, String(here.length)) : ''));
        }
      }
      const s = d.summary || {};
      return h('div', { class: 'stack stack-5' },
        h('div', { class: 'grid grid-3' }, [['Open', s.open ?? 0], ['Accepted', s.accepted ?? 0], ['Overdue reviews', (s.overdueReviews || []).length]].map(([l, v]) => card({ title: l, body: h('p', { class: 'big-number' }, String(v)) }))),
        card({ title: 'Likelihood against impact', subtitle: 'Up is more likely. Right is worse if it happens.', body: h('div', { class: 'risk-wrap' }, h('span', { class: 'risk-axis risk-axis-y' }, 'Likelihood →'), grid, h('span', { class: 'risk-axis' }, 'Impact →')) }),
        risks.length ? table({ caption: 'All risks', exportName: 'risks', filter: true, initialSort: { key: 'score', dir: 'desc' }, columns: [
          { key: 'title', label: 'Risk', sortable: true }, { key: 'category', label: 'Kind', sortable: true }, { key: 'score', label: 'Score', numeric: true, sortable: true },
          { key: 'owner', label: 'Owner', sortable: true }, { key: 'status', label: 'State', render: (r) => chip(r.status === 'open' ? 'warn' : 'info', fmt.words(r.status)) },
        ], rows: risks }) : empty({ icon: 'flag', title: 'No risks recorded', message: 'Add risks from the risk register.' }));
    }, { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Risk heat map', lede: 'Where the risks sit. Darker means look sooner.' }), body);
  },
});

opsPage({
  path: '/admin/ai/threshold-history', title: 'Threshold history', code: 'FE-ADM-060', group: 'Operations', icon: 'history', order: 30, groupOrder: 4,
  lede: 'Every value a rule has used, and which one is live.',
  inputs: [{ name: 'rule', label: 'Rule name', type: 'text' }],
  panels: [
    { title: 'Live value', url: '/v1/admin/thresholds/{rule}/active', needs: 'Enter a rule name above.' },
    { title: 'Past values', url: '/v1/admin/thresholds/{rule}/history', pick: (d) => d.history || d.items || d, needs: 'Enter a rule name above.' },
  ],
});

opsPage({
  path: '/admin/integration/media-providers', title: 'Media providers', code: 'FE-INT-020', group: 'Integration', icon: 'camera', order: 20, groupOrder: 8,
  lede: 'Which services can carry live video, and which one is in use.',
  panels: [{ title: 'Providers', url: '/v1/admin/b7/integration/media-providers', pick: (d) => d.adapters, hint: 'Only available providers can be chosen.' }, { title: 'Chosen', url: '/v1/admin/b7/integration/media-providers', pick: (d) => d.chosen }],
});

opsPage({
  path: '/admin/integration/portal-lookup', title: 'Portal lookups', code: 'FE-INT-021', group: 'Integration', icon: 'search', order: 21, groupOrder: 8,
  lede: 'Check what the student portal sees: whether a candidate is eligible, and whether a receipt is known.',
  inputs: [{ name: 'examId', label: 'Exam id', type: 'text' }, { name: 'studentRef', label: 'Candidate reference', type: 'text' }, { name: 'code', label: 'Receipt code', type: 'text' }],
  panels: [
    { title: 'Eligibility', url: '/v1/integration/eligibility/{examId}/{studentRef}', needs: 'Enter an exam id and a candidate reference above.' },
    { title: 'Receipt', url: '/v1/integration/receipts/{code}', needs: 'Enter a receipt code above.' },
  ],
});
