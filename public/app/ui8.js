// Batch 8 shared interface layer: one renderer used by the reviewer, desk, console and candidate pages.
// PRO-B8-UX-005 announcements, UX-006 loading, UX-007 empty states, UX-008 error recovery, UX-009 validation,
// UX-010 duplicate submit, UX-011 confirmation, UX-012 sign-in recovery, UX-013 denied, UX-014 stale data,
// UX-015 paging, UX-016 drafts, UX-017 status labels, UX-020 error telemetry.
import { $, h, announce, status, getToken, makeApi, shell, errorBox, withLoading } from './common.js';

let labels = null;
const sent = new Set();
/** Reports unexpected browser errors (scrubbed server side), at most five per page load. */
export function reportErrors(api) {
  const send = (message, stack) => { if (sent.size >= 5 || sent.has(message)) return; sent.add(message); fetch('/v1/b8/ui/errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: String(message).slice(0, 500), page: location.pathname, stack: String(stack || '').slice(0, 1500), release: 'b8' }) }).catch(() => {}); };
  addEventListener('error', (e) => send(e.message, e.error && e.error.stack));
  addEventListener('unhandledrejection', (e) => send(e.reason && e.reason.message ? e.reason.message : 'unhandled rejection', e.reason && e.reason.stack));
  return api;
}
async function getLabels(api) { if (!labels) labels = await fetch('/v1/b8/ui/status-labels').then((r) => r.json()).catch(() => ({})); return labels; }
export const badge = (domain, value) => { const l = (labels && labels[domain] && labels[domain][value]) || { text: String(value).replace(/_/g, ' '), tone: 'neutral', symbol: '?' }; return h('span', { class: `status ${l.tone === 'ok' ? 'ok' : l.tone === 'bad' ? 'bad' : l.tone === 'warn' ? 'warn' : ''}`, 'data-sym': l.symbol, 'aria-label': `Status: ${l.text}` }, l.text); };
const DOMAIN = { state: 'session', status: null };
const when = (v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? v.replace('T', ' ').replace(/\.\d+Z$/, 'Z') : v);

/** Renders any JSON as readable tables and lists (text only, never HTML). */
export function renderValue(v, depth = 0, hint = null) {
  if (v === null || v === undefined) return h('span', { class: 'muted' }, 'none');
  if (typeof v === 'boolean') return status(v ? 'yes' : 'no', v ? 'ok' : 'warn');
  if (typeof v !== 'object') { const d = hint && DOMAIN[hint]; return d && labels && labels[d] && labels[d][v] ? badge(d, v) : h('span', {}, String(when(v))); }
  if (depth > 5) return h('code', {}, JSON.stringify(v).slice(0, 80));
  if (Array.isArray(v)) {
    if (!v.length) return h('span', { class: 'muted' }, 'empty list');
    if (v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) { const cols = [...new Set(v.flatMap((x) => Object.keys(x)))].slice(0, 10); return h('div', { class: 'scroll', style: 'overflow-x:auto' }, h('table', {}, h('thead', {}, h('tr', {}, ...cols.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, ...v.slice(0, 200).map((row) => h('tr', {}, ...cols.map((c) => h('td', {}, renderValue(row[c], depth + 1, c)))))))); }
    return h('ul', {}, ...v.slice(0, 200).map((x) => h('li', {}, renderValue(x, depth + 1))));
  }
  const entries = Object.entries(v); if (!entries.length) return h('span', { class: 'muted' }, 'nothing');
  return h('dl', {}, ...entries.flatMap(([k, x]) => [h('dt', {}, k), h('dd', {}, renderValue(x, depth + 1, k))]));
}

async function explain(err, perm) {
  let d = null; try { d = await fetch('/v1/b8/ui/describe-error', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: err.status || 0, code: err.code || '', message: err.message, retryAfterSec: null, details: err.details || null }) }).then((r) => r.json()); } catch { /* offline */ }
  const box = h('div', { class: 'banner bad', role: 'alert' }, status(`${d ? d.title : 'Something went wrong'}. `, 'bad'), d ? d.message : err.message);
  if (d && d.action === 'reauthenticate') box.append(h('p', {}, 'Your sign-in ended. Any text you typed has been kept on this page as a draft. Sign in again through the portal, then come back here.'));
  if (d && d.action === 'request_access' && perm) box.append(h('p', {}, `This needs the "${perm}" permission. Ask your administrator.`));
  if (d && d.retryAfterMs) box.append(h('p', {}, `Wait ${Math.ceil(d.retryAfterMs / 1000)} seconds, then try again.`));
  if (d && d.fields && d.fields.length) box.append(h('p', {}, `Check: ${d.fields.join(', ')}`));
  return box;
}

/** Builds one console from a list of sections; see the page scripts for the spec. */
export function mountConsole({ title, intro, sections, publicOk = false }) {
  shell(title); const main = $('#main'); const token = getToken();
  if (!token && !publicOk) { main.replaceChildren(h('div', { class: 'banner warn', role: 'alert' }, 'Sign in through the MEASUR portal; it sends you here with your token.')); return; }
  const api = reportErrors(makeApi(token || 'public')); const nav = h('nav', { 'aria-label': `${title} sections`, class: 'console-nav' }); const panel = h('section', { 'aria-live': 'off', tabindex: '-1' }); main.replaceChildren(h('p', {}, intro), nav, panel);
  const buttons = new Map(); let live = null;
  const open = async (sec) => { clearInterval(live); for (const [s, b] of buttons) b.setAttribute('aria-pressed', String(s === sec)); panel.replaceChildren(h('h2', {}, sec.label), sec.help ? h('p', { class: 'muted' }, sec.help) : '', await form(sec)); panel.focus(); await getLabels(api); if (!sec.fields || !sec.fields.some((f) => f.required)) await run(sec, {}); };
  const form = async (sec) => {
    const fields = sec.fields || []; const inputs = {}; const out = h('div', { class: 'result' });
    const f = h('form', { novalidate: 'true', onsubmit: async (ev) => { ev.preventDefault(); const vals = {}; for (const fd of fields) vals[fd.name] = read(fd, inputs[fd.name]); await run(sec, vals, out); } });
    for (const fd of fields) {
      const id = `f-${sec.id}-${fd.name}`; const lab = h('label', { for: id }, fd.label + (fd.required ? ' (required)' : ''));
      let el; if (fd.kind === 'select') el = h('select', { id: id, name: fd.name, 'aria-label': fd.label }, ...(fd.required ? [] : [h('option', { value: '' }, '(any)')]), ...fd.options.map((o) => h('option', { value: o }, o)));
      else if (fd.kind === 'textarea') { el = h('textarea', { id: id, name: fd.name, rows: '4', 'aria-label': fd.label, oninput: () => draft(sec, fd, el.value) }); restore(sec, fd, el); }
      else if (fd.kind === 'checkbox') el = h('input', { id: id, name: fd.name, type: 'checkbox', 'aria-label': fd.label });
      else el = h('input', { id: id, name: fd.name, type: fd.kind === 'number' ? 'number' : 'text', 'aria-label': fd.label, placeholder: fd.placeholder || '', autocomplete: 'off' });
      inputs[fd.name] = el; f.append(h('p', {}, lab, ' ', el));
    }
    if (sec.method && sec.method !== 'GET') f.append(h('button', { type: 'submit', class: sec.danger ? 'danger' : '' }, sec.button || 'Submit')); else if (fields.length) f.append(h('button', { type: 'submit' }, 'Show'));
    f.append(out); sec._out = out; return f;
  };
  const read = (fd, el) => { if (fd.kind === 'checkbox') return el.checked; const v = el.value.trim(); if (v === '') return undefined; if (fd.kind === 'number') return Number(v); if (fd.kind === 'list') return v.split(',').map((s) => s.trim()).filter(Boolean); return v; };
  const draft = (() => { let t; return (sec, fd, value) => { clearTimeout(t); t = setTimeout(() => api.put(`/v1/b8/ui/drafts/${encodeURIComponent(`${sec.id}-${fd.name}`)}`, { data: { text: value } }).catch(() => {}), 800); }; })();
  const restore = async (sec, fd, el) => { try { const d = await api.get(`/v1/b8/ui/drafts/${encodeURIComponent(`${sec.id}-${fd.name}`)}`); if (d.exists && d.data && d.data.text && !el.value) { el.value = d.data.text; announce('A saved draft was restored'); } } catch { /* no draft */ } };
  const run = async (sec, vals, outEl = sec._out) => {
    const out = outEl || sec._out; if (!out) return; const pathVals = {}; const query = []; const body = {};
    for (const fd of sec.fields || []) { const v = vals[fd.name]; if (fd.in === 'path') pathVals[fd.name] = v; else if (v !== undefined && v !== '' && (sec.method || 'GET') === 'GET') query.push(`${fd.name}=${encodeURIComponent(Array.isArray(v) ? v.join(',') : v)}`); else if (v !== undefined) body[fd.name] = v; }
    let path = sec.path.replace(/:(\w+)/g, (_, k) => encodeURIComponent(pathVals[k] ?? '')); if (vals.__offset !== undefined) query.push(`offset=${vals.__offset}`); if (query.length) path += `?${query.join('&')}`;
    const missing = (sec.fields || []).filter((fd) => fd.required && (vals[fd.name] === undefined || vals[fd.name] === '')); if (missing.length) { out.replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, `${missing.map((m) => m.label).join(', ')} ${missing.length > 1 ? 'are' : 'is'} required.`)); announce('Please fill in the required fields', 'assertive'); return; }
    const method = sec.method || 'GET';
    try {
      const data = await withLoading(out, async () => {
        if (sec.confirm) { const target = String(vals[sec.confirm.target] ?? sec.confirm.fixed ?? ''); const c = await api.post('/v1/b8/ui/confirmations', { action: sec.confirm.action, target }); const typed = prompt(`To confirm, type exactly:\n${c.phrase}`); if (typed === null) throw Object.assign(new Error('Cancelled. Nothing was changed.'), { code: 'cancelled' }); await api.post(`/v1/b8/ui/confirmations/${c.id}`, { phrase: typed }); body.confirmationId = c.id; }
        if (sec.submitToken) { const st = await api.post('/v1/b8/ui/submit-token', { formKey: sec.submitToken }); body.submitToken = st.token; }
        const extra = sec.prepare ? await sec.prepare(vals) : null; const payload = extra || body;
        if (method === 'GET') return api.get(path); if (method === 'POST') return api.post(path, payload); if (method === 'PUT') return api.put(path, payload); return api.del(path);
      });
      out.replaceChildren(...result(sec, data, vals)); announce(`${sec.label}: done`);
      if (sec.live) { clearInterval(live); const started = Date.now(); live = setInterval(async () => { try { const d2 = await api.get(path); out.replaceChildren(...result(sec, d2, vals)); } catch { out.prepend(h('div', { class: 'banner warn', role: 'alert' }, `This view has not updated since ${new Date(started).toLocaleTimeString()}. Do not rely on it; refresh or check your connection.`)); announce('This view is out of date', 'assertive'); } }, 15000); }
      if (sec.after) { for (const k of sec.after) if (buttons.has(k)) void 0; }
    } catch (e) { out.replaceChildren(await explain(e, sec.perm)); announce(`${sec.label} failed`, 'assertive'); }
  };
  const result = (sec, data, vals) => {
    const nodes = []; if (sec.transform) { const raw = data; data = sec.transform(raw); } if (data && data.meta && data.meta.fetchedAt) nodes.push(h('p', { class: 'muted' }, `Updated ${new Date(data.meta.fetchedAt).toLocaleTimeString()}`)); const d = data && data.meta && data.data ? data.data : data;
    if (d && d.empty) nodes.push(h('div', { class: 'banner' }, h('strong', {}, d.empty.title), ' ', d.empty.message || ''));
    if (d && d.page && typeof d.page.total === 'number') { const p = d.page; nodes.push(h('p', {}, `Showing ${Math.min(p.offset + 1, p.total)}–${Math.min(p.offset + p.limit, p.total)} of ${p.total} `, h('button', { type: 'button', disabled: p.offset === 0, onclick: () => run(sec, { ...vals, __offset: Math.max(0, p.offset - p.limit) }) }, 'Previous'), ' ', h('button', { type: 'button', disabled: !p.hasMore, onclick: () => run(sec, { ...vals, __offset: p.offset + p.limit }) }, 'Next'))); }
    if (sec.extra) { try { nodes.push(...sec.extra(d)); } catch { /* extra visuals are optional */ } }
    nodes.push(renderValue(d)); return nodes;
  };
  for (const sec of sections) { sec.id = sec.id || sec.label.toLowerCase().replace(/[^a-z0-9]+/g, '-'); const b = h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => open(sec) }, sec.label); buttons.set(sec, b); nav.append(b); }
  announce(`${title} ready`); return { open, sections };
}
export { errorBox, withLoading };
