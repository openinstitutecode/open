// MEASUR Proctoring frontend, Batch G1: a small kit for operational pages. A page is described by what it reads and what it can do;
// the kit supplies loading, errors, live refresh, tables for lists, key-value blocks for facts, forms for actions, typed
// confirmation for dangerous ones and a plain-words result. Pages built with it still look and behave like every other page.
import { h, route, api, navigate, fmt, mount, poll, parseHash, qs } from './g1-core.js';
import {
  pageHead, card, chip, button, banner, empty, viewState, kv, toast, toastError, table, form, readable, stat, tabs, confirmDialog, promptDialog, tag, jsonView,
} from './g1-ui.js';
import { typedConfirmation } from './g1-admin.js';

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
// Developer feature codes (PRO-xxx-000, FE-xxx-000) are for the build team and never belong on a screen people read.
const REGISTRY_ONE = /^(?:PRO|FE)-[A-Z0-9]{2,5}-\d{3}$/;
const isRegistryValue = (v) => typeof v === 'string' && REGISTRY_ONE.test(v.trim());
const isScalar = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);

/** Turns any value into something readable: facts as key/value, lists of records as tables, nesting as sub-cards. */
export function autoView(data, { depth = 0, hideKeys = [] } = {}) {
  if (isScalar(data)) return h('p', {}, data === null ? '—' : String(data));
  if (Array.isArray(data)) return autoList(data);
  const keys = Object.keys(data).filter((k) => !hideKeys.includes(k) && !isRegistryValue(data[k]));
  const scalars = keys.filter((k) => isScalar(data[k]));
  const nested = keys.filter((k) => !isScalar(data[k]));
  const out = [];
  if (scalars.length) out.push(kv(scalars.map((k) => [fmt.words(k), cell(data[k], k)])));
  for (const k of nested) {
    const v = data[k];
    if (Array.isArray(v) && !v.length) continue;
    if (isObj(v) && !Object.keys(v).length) continue;
    out.push(depth >= 2
      ? h('div', {}, h('h4', {}, fmt.words(k)), jsonView(v))
      : card({ title: fmt.words(k), body: autoView(v, { depth: depth + 1 }) }));
  }
  return out.length ? h('div', { class: 'stack stack-5' }, out) : h('p', { class: 'muted' }, 'Nothing to show.');
}

function cell(v, key = '') {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return /(ms|latency|duration)$/i.test(key) && v > 1000 ? fmt.duration(v) : /bytes$/i.test(key) ? fmt.bytes(v) : String(v);
  if (typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v)) return fmt.dateTime(v);
  if (Array.isArray(v)) return v.every(isScalar) ? v.join(', ') || '—' : `${v.length} items`;
  if (isObj(v)) return Object.entries(v).slice(0, 4).map(([k, x]) => `${fmt.words(k)}: ${isScalar(x) ? x : '…'}`).join('; ');
  return String(v);
}

function autoList(rows) {
  if (!rows.length) return h('p', { class: 'muted' }, 'Nothing here.');
  if (rows.every(isScalar)) return h('div', { class: 'cluster cluster-2' }, rows.map((r) => tag(String(r))));
  const records = rows.filter(isObj);
  const keys = [];
  for (const r of records.slice(0, 20)) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k);
  const shown = keys.filter((k) => records.some((r) => isScalar(r[k]) || Array.isArray(r[k])) && !records.some((r) => isRegistryValue(r[k]))).slice(0, 7);
  return table({
    caption: 'Records', filter: records.length > 8 ? { placeholder: 'Filter' } : null, pageSize: 25, exportName: 'records',
    columns: shown.map((k) => ({ key: k, label: fmt.words(k), render: (r) => cell(r[k], k), value: (r) => (isScalar(r[k]) ? r[k] : cell(r[k], k)) })),
    rows: records,
  });
}

const fill = (template, values) => String(template).replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(values[k] ?? ''));
const missing = (template, values) => [...String(template).matchAll(/\{(\w+)\}/g)].some((m) => !values[m[1]]);

/**
 * opsPage({ path, title, lede, code, group, label, icon, order, groupOrder, roles, inputs, panels, actions })
 *  inputs:  fields asked for at the top of the page; their values fill {name} in urls and are kept in the address.
 *  panels:  { title, url, pick(data), every, hint } or { title, tabs:[...] }
 *  actions: { title, subtitle, method, url, fields, body(values), confirm:{ action, target(values) }, danger, success, note }
 */
export function opsPage(spec) {
  route(spec.path, {
    title: spec.title, roles: spec.roles || ['admin'], code: spec.code,
    nav: spec.group ? { group: spec.group, label: spec.label || spec.title, icon: spec.icon || 'settings', order: spec.order || 50, groupOrder: spec.groupOrder || 6 } : undefined,
    sample: spec.sample,
    render(ctx) {
      const q = parseHash().query;
      const values = {};
      for (const f of spec.inputs || []) values[f.name] = q[f.name] ?? f.value ?? '';
      const parts = [pageHead({ title: spec.title, lede: spec.lede, actions: spec.headActions })];
      if (spec.inputs?.length) {
        const picker = form({
          fields: spec.inputs.map((f) => ({ required: false, ...f, value: values[f.name] })),
          columns: Math.min(spec.inputs.length, 3), submitLabel: spec.inputLabel || 'Show',
          onSubmit: async (v) => navigate(spec.path, { query: v }),
        });
        parts.push(card({ body: picker.el }));
      }
      if (spec.note) parts.push(banner({ kind: 'info', title: spec.note.title || 'Good to know', body: spec.note.body || spec.note }));
      for (const p of spec.panels || []) parts.push(panel(p, values, ctx));
      const acts = (spec.actions || []).map((a) => actionCard(a, values, ctx));
      if (acts.length) parts.push(h('div', { class: acts.length > 1 ? 'grid grid-2' : '' }, acts));
      return h('div', { class: 'stack stack-5' }, parts);
    },
  });
}

function panel(p, values, ctx) {
  if (p.tabs) {
    const t = tabs({ label: p.title || 'Sections', tabs: p.tabs.map((x, i) => ({ id: `t${i}`, label: x.title, render: () => panel({ ...x, title: null }, values, ctx) })) });
    return t.el || t;
  }
  if (missing(p.url, values)) return card({ title: p.title, body: h('p', { class: 'muted' }, p.needs || 'Fill in the box above to see this.') });
  const host = h('div', {});
  const load = () => api.get(fill(p.url, values), { signal: ctx.signal, quiet: true });
  const view = viewState(host, load, (data) => {
    const picked = p.pick ? p.pick(data) : data;
    const body = p.render ? p.render(picked, data) : autoView(picked, { hideKeys: p.hide });
    return p.title ? card({ title: p.title, subtitle: p.hint, body }) : body;
  }, { signal: ctx.signal, isEmpty: () => false, skeletonLines: 3 });
  if (p.every) poll(() => view.reload(), p.every, { signal: ctx.signal, immediate: false });
  return host;
}

function actionCard(a, values, ctx) {
  const fields = (a.fields || []).map((f) => ({ required: true, ...f }));
  const f = form({
    fields, submitLabel: a.submit || a.title, danger: !!a.danger, draftKey: a.draft,
    onSubmit: async (v) => {
      const all = { ...values, ...v };
      if (missing(a.url, all)) throw new Error('Fill in the box at the top of the page first.');
      let confirmationId = null;
      if (a.confirm) {
        confirmationId = await typedConfirmation(a.confirm.action, a.confirm.target(all), { title: a.title, consequence: a.confirm.consequence, confirmLabel: a.submit || 'Confirm' });
        if (!confirmationId) throw new Error('Cancelled');
      } else if (a.ask) {
        const ok = await confirmDialog({ title: a.ask.title || `${a.title}?`, consequence: a.ask.consequence, confirmLabel: a.submit || 'Go ahead', danger: !!a.danger });
        if (!ok) throw new Error('Cancelled');
      }
      const body = a.body ? a.body(all, confirmationId) : all;
      const method = (a.method || 'POST').toLowerCase();
      const result = await api[method === 'delete' ? 'del' : method](fill(a.url, all), method === 'delete' ? undefined : body);
      toast(typeof a.success === 'function' ? a.success(result) : a.success || 'Done.');
      if (a.show) mount(out, card({ title: 'Result', body: autoView(result) }));
      if (a.reload) ctx.refresh();
    },
  });
  const out = h('div', { 'aria-live': 'polite' });
  return card({ title: a.title, subtitle: a.subtitle, tone: a.danger ? 'bad' : undefined, body: h('div', { class: 'stack' }, a.note ? h('p', { class: 'small muted' }, a.note) : null, fields.length ? f.el : runOnly(a, f), out) });
}

// An action with no fields is a single button.
function runOnly(a, f) {
  return f.el;
}
