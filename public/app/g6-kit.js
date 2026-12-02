// MEASUR Proctoring frontend, Batch G6: shared pieces for the screens that replace the last generated administrator and
// operations pages. Builds on g5-kit.js (step-up, dialogs, loading, wording). Adds what the G6 pages share: gauges that
// say what they mean, one way to show problems found by a check, writes that carry the version the person last saw,
// and a drawer for the technical detail that people sometimes need but should not have to read.
// No inline style or script (the content security policy forbids both), no markup built from strings, no browser storage.
import {
  h,
  api,
  fmt,
  mount,
  poll,
  button,
  chip,
  banner,
  toast,
  toastError,
  confirmDialog,
  icon,
  announce,
  statusPill,
  toneOf,
  figures,
  when,
  whenBoth,
  refCell,
  perform,
  dialogForm,
  withLoading,
  withStepUp,
  askReason,
  rowActions,
  whatThisIs,
  B6,
  B7,
  B8A,
  ADMIN,
} from './g5-kit.js';
import { card, pageHead, tabs, table, kv, drawer, empty, progress, jsonView, tag, stat, timeline, segmented, searchBox } from './g1-ui.js';
import { route, auth } from './g1-core.js';

export {
  h,
  api,
  fmt,
  mount,
  poll,
  button,
  chip,
  banner,
  toast,
  toastError,
  confirmDialog,
  icon,
  announce,
  statusPill,
  toneOf,
  figures,
  when,
  whenBoth,
  refCell,
  perform,
  dialogForm,
  withLoading,
  withStepUp,
  askReason,
  rowActions,
  whatThisIs,
  B6,
  B7,
  B8A,
  ADMIN,
  card,
  pageHead,
  tabs,
  table,
  kv,
  drawer,
  empty,
  progress,
  jsonView,
  tag,
  stat,
  timeline,
  segmented,
  searchBox,
  route,
  auth,
};

/* ───────────── numbers in words ───────────── */
/** 1234567 → "1.2 MB". Bytes are shown the way a person reads them, never as a long integer. */
export const bytes = (n) => (Number.isFinite(Number(n)) ? fmt.bytes(Number(n)) : '—');

/** Milliseconds as "340 ms" or "2.4 s" or "3 min". */
export function ms(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (n < 1000) return `${Math.round(n)} ms`;
  if (n < 60000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0)} s`;
  return `${Math.round(n / 60000)} min`;
}

/** A proportion 0..1 as a percentage with sensible precision: 0.9991 → "99.91%". */
export function percent(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const p = n * 100;
  return `${p >= 99.9 && p < 100 ? p.toFixed(2) : p.toFixed(digits)}%`;
}

export const plural = (n, one, many = `${one}s`) => `${n} ${Number(n) === 1 ? one : many}`;

/** Capitalised words from a code: "stale_version" → "Stale version". */
export const words = (v) => fmt.words(String(v ?? ''));

/* ───────────── gauges ───────────── */
/**
 * gauge({ label, value, max, unit, warnAt, badAt, hint })
 * A labelled bar with the figures spelled out. Tone follows how full it is, and the text says it too, so colour is never the
 * only signal. `warnAt` and `badAt` are fractions of max.
 */
export function gauge({ label, value, max, unit = '', warnAt = 0.7, badAt = 0.9, hint, format = (n) => String(n) }) {
  const v = Number(value) || 0;
  const m = Number(max) || 0;
  const frac = m > 0 ? v / m : 0;
  const tone = frac >= badAt ? 'bad' : frac >= warnAt ? 'warn' : 'ok';
  const word = tone === 'bad' ? 'Nearly full' : tone === 'warn' ? 'Getting full' : 'Plenty of room';
  return h(
    'div',
    { class: ['g6-gauge', `g6-gauge-${tone}`] },
    h('div', { class: 'g6-gauge-head' }, h('strong', {}, label), h('span', { class: 'small' }, `${format(v)}${unit} of ${format(m)}${unit}`)),
    progress({ value: Math.min(v, m || v), max: m || Math.max(v, 1), label: `${label}: ${format(v)}${unit} of ${format(m)}${unit}`, tone: tone === 'ok' ? undefined : tone }),
    h('div', { class: 'g6-gauge-foot small' }, chip(tone, word), hint ? h('span', { class: 'muted' }, hint) : null),
  );
}

/* ───────────── problems found by a check ───────────── */
/**
 * findings(items, { word(kind), describe(item), empty })
 * One list for everything a check can find. Each row has a plain-words kind and the detail underneath. When nothing was found
 * it says so with a tick, so a clean result looks different from a page that failed to load.
 */
export function findings(items, { word = words, describe, title, clean = 'Nothing found. This check passed.', tone = 'warn', key = 'kind' } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) return h('p', { class: 'g6-clean' }, icon('check', { size: 18 }), h('span', {}, clean));
  return h(
    'ul',
    { class: 'g6-findings', 'aria-label': title || 'Problems found' },
    list.map((it) => {
      const kind = typeof it === 'string' ? '' : it[key];
      const text = describe ? describe(it) : typeof it === 'string' ? it : it.detail || it.problem || it.message || it.reason || '';
      return h('li', { class: ['g6-finding', `g6-finding-${tone}`] }, kind ? chip(tone, word(kind)) : null, h('span', {}, text));
    }),
  );
}

/** A check result: "Passed" or "Needs attention" with the count, above whatever the check found. */
export function verdict(ok, { passed = 'Passed', failed = 'Needs attention', count } = {}) {
  return h('p', { class: 'g6-verdict' }, chip(ok ? 'ok' : 'warn', ok ? passed : failed), count !== undefined && !ok ? h('span', { class: 'small muted' }, plural(count, 'thing')) : null);
}

/* ───────────── technical detail, on request ───────────── */
/** Opens the raw record in a drawer for the person who needs to copy it into a support request. */
export function showDetail(title, data, { description = 'The exact record, for a support request.' } = {}) {
  return drawer({ title, description, size: 'lg', body: h('div', { class: 'stack' }, jsonView(data, { open: true })) });
}

export function detailButton(title, data, label = 'Technical detail') {
  return button({ label, size: 'sm', icon: 'code', onClick: () => showDetail(title, data) });
}

/* ───────────── writes that carry the version the person saw ───────────── */
/** Reads the current version of a record, so a write can say which version it is changing. */
export async function currentVersion(entity, id) {
  const r = await api.get(`${B6}/versions/${encodeURIComponent(entity)}/${encodeURIComponent(id)}`, { quiet: true });
  return { version: Number(r.version) || 0, etag: r.etag };
}

/**
 * writeWithVersion(method, path, body, { entity, id, etag })
 * Sends the version the person was looking at as If-Match. When someone else changed the record first the server answers
 * 409 stale_version; the caller turns that into a "reload and look again" message (see staleMessage).
 */
export async function writeWithVersion(method, path, body, { entity, id, etag }) {
  const tag2 = etag || (await currentVersion(entity, id)).etag;
  const fn = method.toLowerCase();
  if (fn === 'delete') return api.del(path, { headers: { 'if-match': tag2 }, quiet: true });
  return api[fn](path, body, { headers: { 'if-match': tag2 }, quiet: true });
}

export const isStale = (e) => e?.code === 'stale_version' || e?.status === 409;
export const STALE_TEXT = 'Someone else changed this while you were editing. Reload to see their change, then make yours again.';

/* ───────────── small layout helpers ───────────── */
/** A heading with an optional right-hand control, for the top of a panel inside a tab. */
export function panelTitle(text, ...controls) {
  return h('div', { class: 'g6-panel-title' }, h('h3', {}, text), controls.length ? h('div', { class: 'g6-panel-tools' }, controls) : null);
}

/** Wraps wide content so the page body never scrolls sideways. */
export const scroller = (...children) => h('div', { class: 'g6-scroll' }, children);

/** A paragraph that explains what a number or state means, in the quiet style. */
export const note = (text) => h('p', { class: 'small muted g6-note' }, text);

/** A list of labelled facts laid out as cards in a grid. */
export function factGrid(items) {
  return h(
    'div',
    { class: 'g6-facts' },
    items.map((it) => h('div', { class: ['g6-fact', it.tone ? `g6-fact-${it.tone}` : ''] }, h('span', { class: 'g6-fact-label small muted' }, it.label), h('strong', { class: 'g6-fact-value' }, it.value), it.hint ? h('span', { class: 'small muted' }, it.hint) : null)),
  );
}

/** A page made of tabs. Each tab loads only when first opened. */
export function tabbedPage({ title, lede, head, defs, label }) {
  return h('div', { class: 'stack stack-5' }, pageHead({ title, lede, actions: head }), tabs({ tabs: defs, label: label || title }));
}

/**
 * region(ctx, { load, render, every, isEmpty, emptyState, lines })
 * A host element that loads, shows a skeleton, shows an error with retry, and refreshes quietly. `reload()` on the host reloads.
 */
export function region(ctx, spec) {
  const host = h('div', { class: 'g6-region' });
  const view = withLoading(host, () => spec.load(), (d, helpers) => spec.render(d, helpers, host), {
    signal: ctx.signal,
    isEmpty: spec.isEmpty,
    emptyState: spec.emptyState,
    skeletonLines: spec.lines || 3,
    onData: spec.onData,
  });
  if (spec.every) poll(() => view.reload(), spec.every, { signal: ctx.signal, immediate: false });
  host.reload = () => view.reload();
  return host;
}

/**
 * inDialog(action, run): for use inside a dialog's onSubmit. Unlike perform(), which turns a failure into a toast and carries on (so a
 * dialog would close as if it had worked), this lets the failure reach the dialog, which shows it under the form and stays open.
 */
export async function inDialog(action, run) {
  try {
    const out = await withStepUp(action, run);
    return out ?? true;
  } catch (e) {
    if (e?.cancelled) throw new Error('The extra sign-in step was not completed, so nothing was changed.');
    throw e;
  }
}

/** Runs an action with a toast, reporting stale-version conflicts in words. */
export async function act(run, { success, reload, action = 'admin.action' } = {}) {
  try {
    const out = await withStepUp(action, run);
    if (success) {
      const text = typeof success === 'function' ? success(out) : success;
      toast(text);
      announce(text);
    }
    if (reload) await reload();
    return out ?? true;
  } catch (e) {
    if (e?.cancelled) return undefined;
    if (isStale(e)) {
      toast(STALE_TEXT, { kind: 'bad' });
      announce(STALE_TEXT, 'assertive');
      if (reload) await reload();
      return undefined;
    }
    toastError(e);
    return undefined;
  }
}

/** Sorts a list of records by a numeric or text key. Stable, never mutates. */
export const sortedBy = (list, key, dir = 'desc') =>
  [...list].sort((a, b) => {
    const x = a?.[key];
    const y = b?.[key];
    const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''));
    return dir === 'desc' ? -r : r;
  });

/** Groups a list by a key function. */
export function groupBy(list, fn) {
  const out = new Map();
  for (const it of list) {
    const k = fn(it);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(it);
  }
  return out;
}

/** Plain-words names for the services, so a page can say "Camera and screen streaming" and not "media-signalling". */
export const UNIT_WORDS = {
  database: 'Database',
  'evidence-store': 'Evidence storage',
  'proctor-api': 'Exam monitoring service',
  'evidence-service': 'Evidence service',
  'media-signalling': 'Camera and screen streaming',
  'ai-intake': 'AI indicators',
  'integration-gateway': 'School portal link',
  'job-worker': 'Background jobs',
  'notification-service': 'Messages',
};
export const unitWords = (id) => UNIT_WORDS[id] || words(id);
