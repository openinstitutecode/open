// Administration console (PRO-ADM-001 policy editor, ADM-002 templates, ADM-011 costs, ADM-014 operational alerts, QA-015 readiness, SEC-002 MFA, SEC-016/017 privacy).
import { $, h, announce, status, getToken, makeApi, shell, errorBox, withLoading } from './common.js';
import { qrSvg } from '/client/qr.js';

shell('Administration');
const main = $('#main'); const token = getToken();
if (!token) main.replaceChildren(h('div', { class: 'banner warn', role: 'alert' }, 'Sign in through the MEASUR portal; it sends you here with your token.'));
const api = token ? makeApi(token) : null;
const pre = (o) => h('pre', { 'data-json': '' }, JSON.stringify(o, null, 2));
const tabs = { Policy: policyTab, Templates: templatesTab, Costs: costsTab, Operations: opsTab, Security: securityTab };
function nav() {
  const out = h('div', { id: 'panel' });
  const bar = h('nav', { 'aria-label': 'Sections', role: 'tablist' }, Object.keys(tabs).map((name) => h('button', { class: 'secondary', role: 'tab', id: `tab-${name}`, 'aria-selected': 'false', onclick: async (e) => { bar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', 'false')); e.currentTarget.setAttribute('aria-selected', 'true'); out.replaceChildren(h('p', {}, 'Loading…')); try { out.replaceChildren(await withLoading(out, () => tabs[name]())); announce(`${name} loaded`); } catch (err) { out.replaceChildren(errorBox(err)); } } }, name)));
  main.replaceChildren(bar, out); bar.firstChild.click();
}

async function policyTab() {
  const level = h('select', { 'aria-label': 'Policy level', id: 'p-level' }, ['institution', 'department', 'exam', 'candidate'].map((l) => h('option', { value: l, selected: l === 'exam' }, l))); const scope = h('input', { id: 'p-scope', 'aria-label': 'Scope', placeholder: 'exam id, department or student reference' });
  const settings = h('textarea', { id: 'p-settings', 'aria-label': 'Settings as JSON', spellcheck: 'false' }, '{\n  "webcam": { "mode": "required" }\n}'); const out = h('div', { id: 'p-result', role: 'status' }); const note = h('input', { id: 'p-note', 'aria-label': 'Change note', placeholder: 'Change note (recorded)', size: 40 });
  const body = () => { let s; try { s = JSON.parse(settings.value); } catch { throw new Error('Settings must be valid JSON'); } return { level: level.value, scopeRef: scope.value.trim(), settings: s, changeNote: note.value || undefined }; };
  const render = (r, saved) => { const looser = r.looser || r.looserControls || []; out.replaceChildren(saved ? status('Saved.', 'ok') : status('Preview only — nothing was saved.', 'warn'),
    ...(r.problems?.length ? [h('div', { class: 'banner bad', role: 'alert' }, h('strong', {}, 'Problems'), h('ul', {}, r.problems.map((p) => h('li', {}, typeof p === 'string' ? p : JSON.stringify(p)))))] : []),
    ...(looser.length ? [h('div', { class: 'banner warn' }, h('strong', {}, 'These controls become looser than today: '), looser.map((x) => (typeof x === 'string' ? x : x.key || JSON.stringify(x))).join(', '))] : []),
    ...(r.privacyGate && r.privacyGate.blocked ? [h('div', { class: 'banner bad', role: 'alert' }, 'A current approved privacy impact assessment is required for these collection settings.')] : []), h('details', {}, h('summary', {}, 'Full result'), pre(r))); };
  return h('section', {}, h('h2', {}, 'Policy editor'), h('p', {}, 'Preview applies your change inside a transaction that is always rolled back and shows what would change. Save goes through the normal policy path: locks, approvals, history and audit all apply.'),
    h('label', {}, 'Level ', level), ' ', h('label', {}, 'Scope ', scope), settings, note,
    h('p', {}, h('button', { id: 'p-preview', onclick: async () => { try { render(await api.post('/v1/policies/preview', body()), false); } catch (e) { out.replaceChildren(errorBox(e)); } } }, 'Preview'), ' ',
      h('button', { id: 'p-save', class: 'secondary', onclick: async () => { try { render(await api.put('/v1/policies', body()), true); } catch (e) { out.replaceChildren(errorBox(e)); } } }, 'Save policy')), out);
}

async function templatesTab() {
  const list = h('div', { id: 't-list' }); const name = h('input', { id: 't-name', 'aria-label': 'Template name', placeholder: 'Template name (3–80 characters)' }); const desc = h('input', { id: 't-desc', 'aria-label': 'Description', placeholder: 'Description' }); const settings = h('textarea', { id: 't-settings', 'aria-label': 'Template settings as JSON' }, '{\n  "webcam": { "mode": "required", "snapshotIntervalSec": 60 }\n}'); const scope = h('input', { id: 't-scope', 'aria-label': 'Exam id to apply to', placeholder: 'Exam id to apply to' }); const out = h('div', { role: 'status', id: 't-out' });
  const reload = async () => { const { templates } = await api.get('/v1/policy-templates'); list.replaceChildren(templates.length ? h('table', { 'aria-label': 'Templates' }, h('thead', {}, h('tr', {}, ['Name', 'Description', ''].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, templates.map((t) => h('tr', {}, h('td', {}, t.name), h('td', {}, t.description || ''), h('td', {}, h('button', { class: 'secondary', onclick: async () => { try { await api.post(`/v1/policy-templates/${t.id}/apply`, { level: 'exam', scopeRef: scope.value.trim() }); out.replaceChildren(status(`Applied “${t.name}” to ${scope.value}`, 'ok')); } catch (e) { out.replaceChildren(errorBox(e)); } } }, 'Apply'), ' ', h('button', { class: 'secondary', onclick: async () => { await api.del(`/v1/policy-templates/${t.id}`); reload(); } }, 'Retire')))))) : h('p', {}, 'No templates yet.')); };
  await reload();
  return h('section', {}, h('h2', {}, 'Examination templates'), list, h('h3', {}, 'New template'), h('label', {}, 'Name ', name), ' ', h('label', {}, 'Description ', desc), settings,
    h('p', {}, h('button', { id: 't-save', onclick: async () => { try { let s; try { s = JSON.parse(settings.value); } catch { throw new Error('Settings must be valid JSON'); } await api.post('/v1/policy-templates', { name: name.value, description: desc.value, settings: s }); out.replaceChildren(status('Template saved.', 'ok')); reload(); } catch (e) { out.replaceChildren(errorBox(e)); } } }, 'Save template')), h('label', {}, 'Apply to ', scope), out);
}

async function costsTab() {
  const rows = await api.get('/v1/reports/cost').catch(() => []); const list = Array.isArray(rows) ? rows : rows.rows || [];
  return h('section', {}, h('h2', {}, 'Operating cost by examination'), h('p', {}, 'Measured from what this service can see (evidence bytes, stream bytes, inference units) times unit prices you configure. Media routed through an external media server is not visible here.'),
    list.length ? h('table', { id: 'cost-table', 'aria-label': 'Cost by examination' }, h('thead', {}, h('tr', {}, Object.keys(list[0]).map((k) => h('th', { scope: 'col' }, k)))), h('tbody', {}, list.map((r) => h('tr', {}, Object.values(r).map((v) => h('td', {}, typeof v === 'object' ? JSON.stringify(v) : String(v))))))) : h('p', { id: 'cost-empty' }, 'No usage recorded yet.'),
    h('p', {}, h('a', { href: '#', onclick: async (e) => { e.preventDefault(); const r = await fetch('/v1/reports/cost/export.csv', { headers: { authorization: `Bearer ${token}` } }); const b = await r.blob(); const a = h('a', { href: URL.createObjectURL(b), download: 'cost.csv' }); a.click(); } }, 'Download CSV')));
}

async function opsTab() {
  const [health, ready, pull, oidc] = await Promise.all([api.get('/v1/health').catch((e) => ({ error: e.message })), api.get('/v1/admin/production-readiness').catch((e) => ({ error: e.message })), api.get('/v1/admin/portal-pull').catch(() => null), api.get('/v1/admin/oidc').catch(() => null)]);
  const alerts = health.ops || [];
  return h('section', {}, h('h2', {}, 'Operations'), h('h3', {}, 'Open operational alerts'), alerts.length ? h('ul', { id: 'ops-alerts' }, alerts.map((a) => h('li', {}, status(`${a.kind} (${a.dedupeKey})`, 'bad'), ' ', JSON.stringify(a.detail)))) : h('p', { id: 'no-alerts' }, status('No open alerts.', 'ok')),
    h('h3', {}, 'Production readiness'), pre(ready), h('h3', {}, 'Portal sign-in keys'), pre(oidc || {}), h('h3', {}, 'Portal pull sync'), pre(pull || {}), h('h3', {}, 'Service health'), pre(health.services || health),
    h('p', {}, h('button', { id: 'pull-now', class: 'secondary', onclick: async (e) => { e.target.disabled = true; try { announce('Sync finished: ' + JSON.stringify(await api.post('/v1/admin/portal-pull', {})).slice(0, 80)); } catch (err) { announce(err.message, 'assertive'); } e.target.disabled = false; } }, 'Pull exams and rosters now')));
}

async function securityTab() {
  const st = await api.get('/v1/mfa/status'); const out = h('div', { id: 'mfa-out', role: 'status' }); const code = h('input', { id: 'mfa-code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, 'aria-label': '6-digit code' });
  const enrol = h('button', { id: 'mfa-enrol', onclick: async () => { try { const r = await api.post('/v1/mfa/enrol', {}); const q = h('div', {}); q.innerHTML = r.qrSvg; out.replaceChildren(h('p', {}, 'Scan with an authenticator app, or type this key:'), h('code', { id: 'mfa-secret' }, r.secret), q, h('label', {}, 'Code from the app ', code), ' ', h('button', { id: 'mfa-confirm', onclick: async () => { try { await api.post('/v1/mfa/confirm', { code: code.value }); out.replaceChildren(status('Multi-factor authentication is on for your account.', 'ok')); } catch (e) { out.replaceChildren(errorBox(e)); } } }, 'Confirm')); } catch (e) { out.replaceChildren(errorBox(e)); } } }, 'Set up authenticator app'); // xss-reviewed: qrSvg is generated by the server from the TOTP secret, never from user text
  const dpa = await api.get('/v1/privacy/kenya-dpa').catch(() => null);
  return h('section', {}, h('h2', {}, 'Security and privacy'), h('p', { id: 'mfa-status' }, `Multi-factor authentication: ${st.status}${st.required ? ' (required for your role)' : ''}`), st.status === 'active' ? null : enrol, out,
    h('h3', {}, 'Kenya Data Protection Act self-assessment'), h('p', {}, 'This maps each duty to the controls that exist and whether they are switched on. It is not legal advice or proof of compliance; have your Data Protection Officer and counsel review it.'), pre(dpa || { unavailable: true }));
}
if (api) nav();
