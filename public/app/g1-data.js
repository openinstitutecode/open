// MEASUR Proctoring frontend, Batch G1: data display (tables, paged tables, tabs, timelines, key/value lists, JSON fallback viewer).
import { h, uid, mount, sortBy, fmt, isObject, setQuery, toCsv, download, debounce, explainError } from './g1-core.js';
import { icon } from './g1-icons.js';
import { button, empty, errorState, pager, searchBox, skeleton, announce, iconButton } from './g1-ui.js';

/* ───────────── key / value ───────────── */
/** kv([['Status', node], ['Opened', '08:45']]) or kv({ status: 'active' }, { labels: { status: 'Status' } }). Empty values show an em dash. */
export function kv(entries, { labels = {}, class: cls } = {}) {
  const pairs = Array.isArray(entries) ? entries : Object.entries(entries || {}).map(([k, v]) => [labels[k] || fmt.words(k), v]);
  return h('dl', { class: ['kv', cls || ''] }, pairs.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v === null || v === undefined || v === '' ? h('span', { class: 'faint' }, '—') : v)]));
}

/* ───────────── tabs ───────────── */
/**
 * tabs({ tabs: [{ id, label, badge, badgeTone, render: () => node }], active, onChange, persist: 'tab' })
 * Arrow keys move between tabs; panels render lazily the first time they are opened and are re-rendered on demand.
 */
export function tabs({ tabs: defs, active, onChange, persist = 'tab', label = 'Sections' }) {
  const list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': label });
  const panelHost = h('div', {});
  const buttons = new Map(); const panels = new Map(); let current = active || defs[0]?.id;
  const select = (id, focus = false) => {
    current = id;
    for (const [tid, b] of buttons) { b.setAttribute('aria-selected', String(tid === id)); b.tabIndex = tid === id ? 0 : -1; }
    for (const [tid, p] of panels) p.hidden = tid !== id;
    const def = defs.find((d) => d.id === id);
    if (def && !panels.get(id).dataset.ready) { panels.get(id).dataset.ready = '1'; const out = def.render?.(); if (out) mount(panels.get(id), out); }
    if (persist) setQuery({ [persist]: id });
    if (focus) buttons.get(id).focus();
    onChange?.(id);
  };
  for (const def of defs) {
    const b = h('button', { class: 'tab', type: 'button', role: 'tab', id: `tab-${def.id}`, 'aria-controls': `panel-${def.id}`, 'aria-selected': 'false', onClick: () => select(def.id) }, def.label, def.badge !== undefined && def.badge !== null ? h('span', { class: ['tab-badge', def.badgeTone === 'bad' ? 'tab-badge-bad' : ''] }, String(def.badge)) : null);
    b.addEventListener('keydown', (ev) => {
      const ids = defs.map((d) => d.id); const i = ids.indexOf(def.id);
      if (ev.key === 'ArrowRight') { ev.preventDefault(); select(ids[(i + 1) % ids.length], true); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); select(ids[(i - 1 + ids.length) % ids.length], true); }
      else if (ev.key === 'Home') { ev.preventDefault(); select(ids[0], true); }
      else if (ev.key === 'End') { ev.preventDefault(); select(ids[ids.length - 1], true); }
    });
    buttons.set(def.id, b); list.append(b);
    const p = h('div', { class: 'tabpanel', role: 'tabpanel', id: `panel-${def.id}`, 'aria-labelledby': `tab-${def.id}`, tabindex: '0', hidden: true });
    panels.set(def.id, p); panelHost.append(p);
  }
  const el = h('div', {}, list, panelHost);
  select(defs.some((d) => d.id === current) ? current : defs[0]?.id);
  el.select = select; el.refresh = (id = current) => { const p = panels.get(id); if (p) { delete p.dataset.ready; if (id === current) select(id); } };
  el.setBadge = (id, value, tone) => { const b = buttons.get(id); if (!b) return; b.querySelector('.tab-badge')?.remove(); if (value !== undefined && value !== null) b.append(h('span', { class: ['tab-badge', tone === 'bad' ? 'tab-badge-bad' : ''] }, String(value))); };
  return el;
}

/* ───────────── timeline and stepper ───────────── */
/** timeline([{ at, title, body, tone: warn|bad|info, meta }]) newest first when `reverse`. */
export function timeline(items, { reverse = false, empty: emptyMsg = 'Nothing has happened yet.' } = {}) {
  if (!items?.length) return h('p', { class: 'muted' }, emptyMsg);
  const list = reverse ? [...items].reverse() : items;
  return h('ol', { class: 'timeline' }, list.map((it) => h('li', { class: it.tone ? `t-${it.tone}` : '' }, it.at ? h('div', { class: 'timeline-time' }, typeof it.at === 'number' || /^\d{4}-/.test(String(it.at)) ? fmt.dateTime(it.at) : it.at) : null, h('div', { class: 'wrap-any' }, h('strong', {}, it.title)), it.body ? h('div', { class: 'small muted wrap-any' }, it.body) : null, it.meta || null)));
}
/** stepper(['Notice', 'Equipment', 'Identity'], currentIndex) */
export function stepper(steps, current) {
  return h('ol', { class: 'stepper', 'aria-label': 'Progress' }, steps.map((s, i) => h('li', { dataset: { state: i < current ? 'done' : i === current ? 'current' : 'todo' }, 'aria-current': i === current ? 'step' : null }, h('span', {}, `${i + 1}. ${s}`), i < current ? h('span', { class: 'sr-only' }, 'done') : null)));
}

/* ───────────── client side table ───────────── */
/**
 * table({ caption, columns, rows, pageSize, initialSort: { key, dir }, onRowClick, empty: {title,message,action}, dense, filter: { placeholder, keys }, toolbar, exportName })
 * column: { key, label, sort: true|fn, render(row) -> node|string, num, width, hideOnSmall }
 * Returns element with setRows(rows).
 */
export function table({ caption, columns, rows = [], pageSize = 25, initialSort, onRowClick, empty: emptyDef, dense = false, filter, toolbar, exportName, rowClass, rowKey } = {}) {
  let data = rows; let sort = initialSort || null; let page = 0; let query = '';
  const host = h('div', { class: 'stack stack-3' });
  const wrap = h('div', { class: ['table-wrap', dense ? 'dense' : ''] });
  const bar = h('div', { class: 'cluster between' });
  const search = filter ? searchBox({ placeholder: filter.placeholder || 'Filter this list', label: 'Filter this list', onInput: (v) => { query = v.toLowerCase(); page = 0; paint(); }, delay: 150 }) : null;
  const toolbarHost = h('div', { class: 'cluster' }, toolbar || null, exportName ? button({ label: 'Download CSV', size: 'sm', icon: 'download', onClick: () => download(`${exportName}.csv`, toCsv(visible().map((r) => Object.fromEntries(columns.map((c) => [c.label, plain(r, c)]))), columns.map((c) => c.label)), 'text/csv') }) : null);
  if (search || toolbar || exportName) { bar.append(search || h('span'), toolbarHost); host.append(bar); }
  const cell = (row, col) => (col.render ? col.render(row) : row[col.key] === undefined || row[col.key] === null || row[col.key] === '' ? h('span', { class: 'faint' }, '—') : String(row[col.key]));
  const plain = (row, col) => { const v = col.value ? col.value(row) : row[col.key]; return v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : v; };
  const visible = () => {
    let list = data;
    if (query && filter) { const keys = filter.keys || columns.map((c) => c.key); list = list.filter((r) => keys.some((k) => String(r[k] ?? '').toLowerCase().includes(query))); }
    if (sort) { const col = columns.find((c) => c.key === sort.key); const fn = typeof col?.sort === 'function' ? col.sort : (r) => r[sort.key]; list = sortBy(list, fn, sort.dir); }
    return list;
  };
  const paint = () => {
    const list = visible(); const pages = Math.max(1, Math.ceil(list.length / pageSize)); page = Math.min(page, pages - 1);
    const slice = list.slice(page * pageSize, (page + 1) * pageSize);
    if (!list.length) { wrap.replaceChildren(empty(emptyDef || { title: query ? 'No matches' : 'Nothing to show', message: query ? 'Try a shorter search.' : '' })); foot.replaceChildren(); return; }
    const thead = h('thead', {}, h('tr', {}, columns.map((c) => {
      const sorted = sort?.key === c.key;
      return h('th', { scope: 'col', class: c.num ? 'num' : '', 'aria-sort': sorted ? (sort.dir === 'asc' ? 'ascending' : 'descending') : c.sort ? 'none' : null },
        c.sort ? h('button', { type: 'button', onClick: () => { sort = { key: c.key, dir: sorted && sort.dir === 'asc' ? 'desc' : 'asc' }; paint(); announce(`Sorted by ${c.label}, ${sort.dir === 'asc' ? 'ascending' : 'descending'}`); } }, c.label, icon(sorted ? (sort.dir === 'asc' ? 'arrow-up' : 'arrow-down') : 'sort', { size: 14 })) : c.label);
    })));
    const tbody = h('tbody', {}, slice.map((row, i) => {
      const tr = h('tr', { class: [onRowClick ? 'row-click' : '', rowClass ? rowClass(row) : ''], dataset: { key: rowKey ? rowKey(row) : i } }, columns.map((c) => h('td', { class: c.num ? 'num' : '' }, cell(row, c))));
      if (onRowClick) { tr.tabIndex = 0; tr.addEventListener('click', (ev) => { if (!ev.target.closest('a,button,input,select')) onRowClick(row); }); tr.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.target.closest('a,button,input,select')) onRowClick(row); }); }
      return tr;
    }));
    wrap.replaceChildren(h('table', { class: 'table' }, caption ? h('caption', { class: 'sr-only' }, caption) : null, thead, tbody));
    foot.replaceChildren(...(list.length > pageSize ? [h('div', { class: 'table-pager' }, pager({ offset: page * pageSize, limit: pageSize, total: list.length, onPage: (o) => { page = Math.floor(o / pageSize); paint(); } }))] : []));
  };
  const foot = h('div', {});
  host.append(wrap, foot);
  paint();
  host.setRows = (next) => { data = next || []; paint(); };
  host.getRows = () => data;
  return host;
}

/**
 * pagedTable({ columns, load({ offset, limit, sort, dir, q }) -> { items, total, hasMore }, pageSize, filter, toolbar, empty, onRowClick, signal })
 * For lists the server pages. Handles loading, error with retry, empty state, and keeps the sort and search in step with the server.
 */
export function pagedTable({ columns, load, pageSize = 25, filter, toolbar, empty: emptyDef, onRowClick, signal, initialSort, caption, rowClass, extraParams }) {
  let offset = 0; let q = ''; let sort = initialSort || null; let seq = 0;
  const host = h('div', { class: 'stack stack-3' });
  const body = h('div', {});
  const search = filter ? searchBox({ placeholder: filter.placeholder || 'Search', label: 'Search this list', onInput: (v) => { q = v; offset = 0; reload(); } }) : null;
  if (search || toolbar) host.append(h('div', { class: 'cluster between' }, search || h('span'), h('div', { class: 'cluster' }, toolbar || null)));
  host.append(body);
  async function reload() {
    const mine = ++seq; const t = setTimeout(() => { if (mine === seq) mount(body, skeleton(5)); }, 250);
    try {
      const res = await load({ offset, limit: pageSize, sort: sort?.key, dir: sort?.dir, q, ...(extraParams?.() || {}) });
      clearTimeout(t);
      if (mine !== seq || signal?.aborted) return;
      const items = res.items || [];
      if (!items.length) { mount(body, empty(emptyDef || { title: q ? 'No matches' : 'Nothing to show', message: q ? 'Try a shorter search.' : '' })); return; }
      const inner = table({ columns: columns.map((c) => ({ ...c, sort: false })), rows: items, pageSize: Math.max(pageSize, items.length), onRowClick, caption, rowClass });
      const sortBar = columns.some((c) => c.sort) ? h('div', { class: 'cluster cluster-2' }, h('span', { class: 'small muted' }, 'Sort by'), ...columns.filter((c) => c.sort).map((c) => button({ label: c.label, size: 'sm', variant: sort?.key === c.key ? 'primary' : 'secondary', onClick: () => { sort = { key: c.key, dir: sort?.key === c.key && sort.dir === 'asc' ? 'desc' : 'asc' }; offset = 0; reload(); } }))) : null;
      mount(body, sortBar, inner, pager({ offset, limit: pageSize, total: res.total ?? offset + items.length, hasMore: res.hasMore, onPage: (o) => { offset = o; reload(); } }));
    } catch (e) {
      clearTimeout(t);
      if (mine !== seq || e?.name === 'AbortError') return;
      mount(body, errorState(e, { onRetry: reload }));
    }
  }
  reload();
  host.reload = reload;
  return host;
}

/* ───────────── a readable view of any JSON (admin and operations fall-back; text only, never HTML) ───────────── */
export function jsonView(value, { depth = 0, maxDepth = 6, open = depth < 1 } = {}) {
  if (value === null || value === undefined) return h('span', { class: 'json-null' }, 'none');
  if (typeof value === 'string') return h('span', { class: 'json-str' }, value.length > 400 ? `${value.slice(0, 400)}…` : value);
  if (typeof value === 'number' || typeof value === 'boolean') return h('span', { class: 'json-num' }, String(value));
  if (depth >= maxDepth) return h('code', {}, JSON.stringify(value).slice(0, 80));
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v]) : Object.entries(value);
  if (!entries.length) return h('span', { class: 'json-null' }, Array.isArray(value) ? 'empty list' : 'nothing');
  const summary = Array.isArray(value) ? `${entries.length} item${entries.length === 1 ? '' : 's'}` : `${entries.length} field${entries.length === 1 ? '' : 's'}`;
  const details = h('details', { open }, h('summary', {}, summary), h('div', {}, entries.map(([k, v]) => h('div', {}, h('span', { class: 'json-key' }, `${k}: `), jsonView(v, { depth: depth + 1, maxDepth })))));
  return depth === 0 ? h('div', { class: 'json-tree' }, details) : details;
}

/**
 * dataCards: render a plain object as a labelled readable block (used where an endpoint returns a summary object).
 * Nested objects become sub-lists; arrays of objects become a table.
 */
export function readable(value, { depth = 0 } = {}) {
  if (value === null || value === undefined) return h('span', { class: 'faint' }, '—');
  if (typeof value === 'boolean') return h('span', {}, value ? 'Yes' : 'No');
  if (typeof value === 'number') return h('span', { class: 'num' }, fmt.number(value, 2));
  if (typeof value === 'string') return h('span', { class: 'wrap-any' }, /^\d{4}-\d\d-\d\dT/.test(value) ? fmt.dateTime(value) : value);
  if (Array.isArray(value)) {
    if (!value.length) return h('span', { class: 'faint' }, 'None');
    if (value.every(isObject)) { const keys = [...new Set(value.flatMap((o) => Object.keys(o)))].slice(0, 8); return table({ columns: keys.map((k) => ({ key: k, label: fmt.words(k), render: (r) => (isObject(r[k]) || Array.isArray(r[k]) ? readable(r[k], { depth: depth + 1 }) : readable(r[k], { depth: depth + 1 })) })), rows: value, pageSize: 10, dense: true }); }
    return h('ul', {}, value.map((v) => h('li', {}, readable(v, { depth: depth + 1 }))));
  }
  const entries = Object.entries(value);
  if (!entries.length) return h('span', { class: 'faint' }, 'Nothing');
  if (depth > 3) return h('code', {}, JSON.stringify(value).slice(0, 80));
  return kv(entries.map(([k, v]) => [fmt.words(k), readable(v, { depth: depth + 1 })]));
}

/** A filter bar: a row of labelled selects that call onChange({ name: value }). Returns { el, values() }. */
export function filterBar({ filters, onChange }) {
  const state = {}; const el = h('div', { class: 'cluster', role: 'group', 'aria-label': 'Filters' });
  for (const f of filters) {
    const id = uid('flt');
    const sel = h('select', { class: 'select', id, 'aria-label': f.label, onChange: () => { state[f.name] = sel.value; onChange?.({ ...state }); } }, h('option', { value: '' }, f.all || `All ${f.label.toLowerCase()}`), ...f.options.map((o) => { const op = typeof o === 'string' ? { value: o, label: fmt.words(o) } : o; return h('option', { value: op.value }, op.label); }));
    state[f.name] = ''; el.append(h('div', { class: 'field' }, h('label', { class: 'sr-only', for: id }, f.label), sel));
  }
  return { el, values: () => ({ ...state }) };
}

/** A small panel that updates itself on an interval and tells the person when it is stale. */
export function livePanel({ title, load, render, everyMs = 15000, signal }) {
  const body = h('div', {}); const stamp = h('span', { class: 'small muted', role: 'status' });
  const refresh = iconButton({ icon: 'refresh', label: `Refresh ${title}`, size: 'sm', onClick: () => run() });
  let lastOk = 0;
  const run = async () => {
    try { const data = await load(); lastOk = Date.now(); mount(body, render(data)); stamp.textContent = `Updated ${fmt.time(lastOk)}`; }
    catch (e) { if (e?.name === 'AbortError') return; const info = explainError(e); stamp.textContent = lastOk ? `Not updated since ${fmt.time(lastOk)}. ${info.title}.` : info.title; if (!lastOk) mount(body, errorState(e, { onRetry: run, compact: true })); }
  };
  run();
  const timer = setInterval(() => { if (!document.hidden) run(); }, everyMs);
  signal?.addEventListener('abort', () => clearInterval(timer), { once: true });
  const el = h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h3', {}, title), h('div', { class: 'cluster cluster-2' }, stamp, refresh)), h('div', { class: 'card-body' }, body));
  el.reload = run; el.stop = () => clearInterval(timer);
  return el;
}
