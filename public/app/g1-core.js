// MEASUR Proctoring frontend, Batch G1: core. No framework, no inline script or style (the CSP forbids both).
// Covers FE-FND: DOM helper, API client, auth/token handoff, store and preferences, router, formatting, utilities, error explanation.

/* ───────────── DOM ───────────── */
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const PROP_ATTRS = new Set(['value', 'checked', 'selected', 'disabled', 'hidden', 'readOnly', 'indeterminate', 'multiple', 'required', 'open']);
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * h('div', { class: 'card', onClick: fn, dataset: { id: 1 }, style: { width: '40%' } }, 'text', childNode, [more])
 * Text is always inserted as text (never as HTML). `style` is applied through the CSSOM, which the CSP allows.
 */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  applyAttrs(el, attrs);
  appendKids(el, kids);
  return el;
}
export function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  applyAttrs(el, attrs, true);
  appendKids(el, kids);
  return el;
}
function applyAttrs(el, attrs, isSvg = false) {
  if (!attrs) return;
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null || val === false) {
      if (PROP_ATTRS.has(key) && !isSvg && val === false) el[key] = false;
      continue;
    }
    if (key === 'class') {
      if (isSvg) el.setAttribute('class', Array.isArray(val) ? val.filter(Boolean).join(' ') : val);
      else el.className = Array.isArray(val) ? val.filter(Boolean).join(' ') : val;
    } else if (key === 'text') el.textContent = val;
    else if (key === 'dataset') for (const [dk, dv] of Object.entries(val)) { if (dv !== undefined && dv !== null) el.dataset[dk] = String(dv); }
    else if (key === 'style') {
      if (typeof val === 'object') for (const [sk, sv] of Object.entries(val)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; }
    } else if (key.length > 2 && key.startsWith('on') && typeof val === 'function') el.addEventListener(key.slice(2).toLowerCase(), val);
    else if (PROP_ATTRS.has(key) && !isSvg) el[key] = val;
    else el.setAttribute(key, val === true ? '' : String(val));
  }
}
function appendKids(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
}
export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}
export function mount(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}
/** Moves focus to an element that is not normally focusable, for example a page heading after navigation. */
export function focusTo(el) {
  if (!el) return;
  if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: false });
}
let idCounter = 0;
export const uid = (prefix = 'g') => `${prefix}-${(++idCounter).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/* ───────────── small utilities ───────────── */
export const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
});
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export function debounce(fn, ms = 250) {
  let timer = null;
  const wrapped = (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
  wrapped.cancel = () => clearTimeout(timer);
  wrapped.flush = (...args) => { clearTimeout(timer); fn(...args); };
  return wrapped;
}
export function throttle(fn, ms = 250) {
  let last = 0; let timer = null; let pending = null;
  return (...args) => {
    const now = Date.now(); pending = args;
    if (now - last >= ms) { last = now; fn(...args); pending = null; }
    else if (!timer) timer = setTimeout(() => { timer = null; last = Date.now(); if (pending) fn(...pending); pending = null; }, ms - (now - last));
  };
}
export const groupBy = (list, keyFn) => list.reduce((acc, item) => { const k = typeof keyFn === 'function' ? keyFn(item) : item[keyFn]; (acc[k] ||= []).push(item); return acc; }, {});
export const sortBy = (list, keyFn, dir = 'asc') => [...list].sort((a, b) => { const x = typeof keyFn === 'function' ? keyFn(a) : a[keyFn]; const y = typeof keyFn === 'function' ? keyFn(b) : b[keyFn]; const c = x == null ? (y == null ? 0 : 1) : y == null ? -1 : x < y ? -1 : x > y ? 1 : 0; return dir === 'desc' ? -c : c; });
export const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj && k in obj).map((k) => [k, obj[k]]));
export const getPath = (obj, path, fallback) => { let cur = obj; for (const part of String(path).split('.')) { if (cur === null || cur === undefined) return fallback; cur = cur[part]; } return cur === undefined ? fallback : cur; };
export const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const unique = (list) => [...new Set(list)];
export const sum = (list) => list.reduce((a, b) => a + (Number(b) || 0), 0);
export const once = (fn) => { let done = false; let value; return (...args) => { if (!done) { done = true; value = fn(...args); } return value; }; };

export function safeStorage(kind = 'local') {
  const holder = () => { try { return kind === 'session' ? window.sessionStorage : window.localStorage; } catch { return null; } };
  return {
    get(key, fallback = null) { try { const raw = holder()?.getItem(key); return raw === null || raw === undefined ? fallback : JSON.parse(raw); } catch { return fallback; } },
    set(key, value) { try { holder()?.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
    remove(key) { try { holder()?.removeItem(key); } catch { /* storage blocked */ } },
  };
}
export const local = safeStorage('local');
export const sessionStore = safeStorage('session');

export function download(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = h('textarea', { value: text, 'aria-hidden': 'true', 'aria-label': 'Clipboard helper', tabindex: '-1' });
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove(); return ok;
  }
}
export function toCsv(rows, columns) {
  const cols = columns || unique(rows.flatMap((r) => Object.keys(r)));
  const esc = (v) => { if (v === null || v === undefined) return ''; const s = typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.map(esc).join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n');
}

/** Runs fn now (optionally) and then every ms. Pauses while the tab is hidden. Stops when the signal aborts or stop() is called. */
export function poll(fn, ms, { signal, immediate = true, pauseHidden = true } = {}) {
  let stopped = false; let timer = null; let running = false;
  const tick = async () => {
    if (stopped) return;
    if (pauseHidden && document.hidden) { timer = setTimeout(tick, ms); return; }
    if (running) { timer = setTimeout(tick, ms); return; }
    running = true;
    try { await fn(); } catch { /* the caller decides how to show failures */ } finally { running = false; }
    if (!stopped) timer = setTimeout(tick, ms);
  };
  const stop = () => { stopped = true; clearTimeout(timer); };
  signal?.addEventListener('abort', stop, { once: true });
  if (immediate) tick(); else timer = setTimeout(tick, ms);
  return stop;
}

/* ───────────── event bus ───────────── */
const listeners = new Map();
export const bus = {
  on(event, fn) { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event).add(fn); return () => listeners.get(event)?.delete(fn); },
  emit(event, detail) { for (const fn of [...(listeners.get(event) || [])]) { try { fn(detail); } catch (e) { console.error(e); } } },
};

/* ───────────── store and preferences ───────────── */
export function createStore(initial = {}) {
  const state = { ...initial }; const subs = new Map();
  return {
    get: (key) => state[key],
    set(key, value) { if (state[key] === value) return; state[key] = value; for (const fn of [...(subs.get(key) || [])]) fn(value); for (const fn of [...(subs.get('*') || [])]) fn({ key, value }); },
    update(key, fn) { this.set(key, fn(state[key])); },
    on(key, fn) { if (!subs.has(key)) subs.set(key, new Set()); subs.get(key).add(fn); return () => subs.get(key).delete(fn); },
    snapshot: () => ({ ...state }),
  };
}
export const store = createStore({ online: typeof navigator === 'undefined' ? true : navigator.onLine, inflight: 0, lastSyncAt: null });

const PREF_KEY = 'g1.prefs';
const DEFAULT_PREFS = { theme: 'system', lang: 'en', density: 'comfortable', textScale: 1, reduceMotion: false, sounds: false };
export const prefs = {
  all() { return { ...DEFAULT_PREFS, ...(local.get(PREF_KEY, {}) || {}) }; },
  get(key) { return prefs.all()[key]; },
  set(key, value) { const next = { ...prefs.all(), [key]: value }; local.set(PREF_KEY, next); prefs.apply(); bus.emit('prefs', next); },
  apply() {
    const p = prefs.all(); const root = document.documentElement;
    if (p.theme === 'light' || p.theme === 'dark') root.setAttribute('data-theme', p.theme); else root.removeAttribute('data-theme');
    root.setAttribute('lang', p.lang || 'en');
    root.style.setProperty('font-size', `${Math.round(16 * clamp(Number(p.textScale) || 1, 0.85, 1.5))}px`);
    root.dataset.density = p.density;
    root.dataset.motion = p.reduceMotion ? 'reduce' : 'auto';
  },
};

/* ───────────── errors written in plain words ───────────── */
export class ApiError extends Error {
  constructor(message, { status = 0, code = '', details = null, correlationId = null, retryAfterMs = null, path = '' } = {}) {
    super(message); this.name = 'ApiError'; this.status = status; this.code = code; this.details = details; this.correlationId = correlationId; this.retryAfterMs = retryAfterMs; this.path = path;
  }
}
/**
 * Turns any error into { title, message, action, retryable, fields } for display. Voice: direction, never a verdict.
 * `action` is one of: retry, signin, mfa, ask_access, wait, fix_fields, none.
 */
export function explainError(err) {
  const e = err || {};
  const server = e.message && e.message !== 'Failed to fetch' ? e.message : '';
  const fields = Array.isArray(e.details?.fields) ? e.details.fields.map((f) => (typeof f === 'string' ? f : f.path || f.name || f.field)).filter(Boolean) : [];
  if (e.name === 'AbortError') return { title: 'Cancelled', message: 'Nothing was changed.', action: 'none', retryable: false, fields };
  if (e.code === 'offline' || e.status === 0) return { title: 'You seem to be offline', message: 'Your work on this page is kept. We will try again when your connection returns.', action: 'retry', retryable: true, fields };
  if (e.code === 'timeout') return { title: 'This took too long', message: 'Your work is safe. Try again in a moment.', action: 'retry', retryable: true, fields };
  if (e.status === 401) return { title: 'Your sign-in has ended', message: 'Sign in again through the MEASUR portal, then come back. Anything you typed here has been kept as a draft.', action: 'signin', retryable: false, fields };
  if (e.status === 403 && e.code === 'mfa_required') return { title: 'A second sign-in step is needed', message: 'Your role requires multi-factor sign-in. Complete it in the portal, then return.', action: 'mfa', retryable: false, fields };
  if (e.status === 403 && e.code === 'csrf_origin') return { title: 'We could not confirm this request came from this site', message: 'Reload the page and try again.', action: 'retry', retryable: true, fields };
  if (e.status === 403) return { title: 'This is not part of your role', message: server || 'Ask your administrator if you need access.', action: 'ask_access', retryable: false, fields };
  if (e.status === 404) return { title: 'We could not find that', message: server || 'It may have been removed or you may have followed an old link.', action: 'none', retryable: false, fields };
  if (e.status === 409) return { title: 'That cannot be done right now', message: server || 'The record changed or is in a state that does not allow this.', action: 'none', retryable: false, fields };
  if (e.status === 413) return { title: 'That file is too large', message: 'Choose a smaller file and try again.', action: 'fix_fields', retryable: false, fields };
  if (e.status === 415) return { title: 'We could not read that request', message: 'Reload the page and try again.', action: 'retry', retryable: true, fields };
  if (e.status === 400 || e.status === 422) return { title: 'We could not save yet', message: fields.length ? `Check: ${fields.join(', ')}.` : server || 'Check the details and try again.', action: 'fix_fields', retryable: false, fields };
  if (e.status === 429) { const sec = Math.max(1, Math.ceil((e.retryAfterMs || 5000) / 1000)); return { title: 'Too many requests', message: `Wait ${sec} second${sec === 1 ? '' : 's'}, then try again.`, action: 'wait', retryable: true, fields }; }
  if (e.status === 503) return { title: 'The service is busy or recovering', message: 'Your work is safe. Try again in a minute.', action: 'retry', retryable: true, fields };
  if (e.status >= 500) return { title: 'Something went wrong on our side', message: 'It has been recorded. Try again; if it keeps happening, quote the reference below to support.', action: 'retry', retryable: true, fields };
  return { title: 'Something went wrong', message: server || 'Try again.', action: 'retry', retryable: true, fields };
}

/* ───────────── auth and token handoff ───────────── */
const TOKEN_KEY = 'g1.token';
let tokenValue = null;
let claimsValue = null;

function decodeJwt(token) {
  try {
    const part = token.split('.')[1]; if (!part) return null;
    const json = decodeURIComponent(atob(part.replace(/-/g, '+').replace(/_/g, '/')).split('').map((c) => `%${c.charCodeAt(0).toString(16).padStart(2, '0')}`).join(''));
    return JSON.parse(json);
  } catch { return null; }
}
export const auth = {
  /** The portal sends people here with #token=<jwt>. It moves to sessionStorage and leaves the address bar. */
  init() {
    const m = /[#&]token=([\w.-]+)/.exec(location.hash);
    if (m) { sessionStore.set(TOKEN_KEY, m[1]); const rest = location.hash.replace(/[#&]token=[\w.-]+/, '').replace(/^#?&?/, ''); history.replaceState(null, '', `${location.pathname}${location.search}${rest ? `#${rest}` : ''}`); }
    tokenValue = sessionStore.get(TOKEN_KEY, null); claimsValue = tokenValue ? decodeJwt(tokenValue) : null;
    if (claimsValue && claimsValue.exp && claimsValue.exp * 1000 < Date.now()) { auth.clear(); }
    return auth.signedIn();
  },
  signedIn: () => !!tokenValue,
  token: () => tokenValue,
  claims: () => claimsValue,
  setToken(token) { tokenValue = token; claimsValue = decodeJwt(token); sessionStore.set(TOKEN_KEY, token); bus.emit('auth', { signedIn: true }); },
  clear() { tokenValue = null; claimsValue = null; sessionStore.remove(TOKEN_KEY); bus.emit('auth', { signedIn: false }); },
  roles() { const r = claimsValue?.role ?? claimsValue?.roles ?? []; return (Array.isArray(r) ? r : [r]).filter(Boolean).map(String); },
  role() { return auth.roles()[0] || null; },
  hasRole: (...wanted) => wanted.flat().some((r) => auth.roles().includes(r)),
  userRef: () => claimsValue?.sub || null,
  studentRef: () => claimsValue?.student_ref || claimsValue?.sub || null,
  institution: () => claimsValue?.inst || null,
  mfa: () => Array.isArray(claimsValue?.amr) && claimsValue.amr.includes('mfa'),
  expiresAt: () => (claimsValue?.exp ? claimsValue.exp * 1000 : null),
  msLeft: () => (claimsValue?.exp ? claimsValue.exp * 1000 - Date.now() : null),
};

/* ───────────── API client ───────────── */
export function qs(params) {
  const parts = [];
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === '') continue;
    parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(Array.isArray(v) ? v.join(',') : v)}`);
  }
  return parts.length ? `?${parts.join('&')}` : '';
}
const DEFAULT_TIMEOUT = 30000;
const inflightGets = new Map();
const getCache = new Map();
const recentFailures = [];

function mergeSignals(a, b) {
  if (!a) return b; if (!b) return a;
  const ctl = new AbortController();
  const abort = () => ctl.abort();
  if (a.aborted || b.aborted) ctl.abort(); else { a.addEventListener('abort', abort, { once: true }); b.addEventListener('abort', abort, { once: true }); }
  return ctl.signal;
}
async function request(method, path, { body, signal, query, cacheMs = 0, timeout = DEFAULT_TIMEOUT, headers = {}, raw = false, retry = method === 'GET' ? 1 : 0, quiet = false } = {}) {
  const url = path + (query ? qs(query) : '');
  const key = method === 'GET' ? `${tokenValue || ''}|${url}` : null;
  if (key && cacheMs) { const hit = getCache.get(key); if (hit && hit.until > Date.now()) return hit.value; }
  if (key && !signal && inflightGets.has(key)) return inflightGets.get(key);
  const run = async (attempt) => {
    const timeoutCtl = new AbortController();
    const timer = setTimeout(() => timeoutCtl.abort(), timeout);
    const sig = mergeSignals(signal, timeoutCtl.signal);
    store.update('inflight', (n) => (n || 0) + 1);
    try {
      const init = { method, headers: { accept: 'application/json', ...headers }, signal: sig, credentials: 'same-origin' };
      if (tokenValue) init.headers.authorization = `Bearer ${tokenValue}`;
      if (body !== undefined) {
        if (raw) { init.body = body; init.headers['content-type'] = headers['content-type'] || 'application/octet-stream'; }
        else { init.body = JSON.stringify(body); init.headers['content-type'] = 'application/json'; }
      } else if (method !== 'GET' && method !== 'HEAD') { init.body = '{}'; init.headers['content-type'] = 'application/json'; }
      let res;
      try { res = await fetch(url, init); } catch (e) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        if (timeoutCtl.signal.aborted) throw new ApiError('The request timed out', { code: 'timeout', path: url });
        if (attempt < retry) { await sleep(400 * (attempt + 1)); return run(attempt + 1); }
        store.set('online', false);
        throw new ApiError('Network unavailable', { status: 0, code: 'offline', path: url });
      }
      store.set('online', true);
      const type = res.headers.get('content-type') || '';
      const text = await res.text();
      let json = null;
      if (type.includes('json') && text) { try { json = JSON.parse(text); } catch { json = null; } }
      if (!res.ok) {
        const retryAfter = Number(res.headers.get('retry-after'));
        const err = new ApiError(json?.error?.message || res.statusText || 'Request failed', { status: res.status, code: json?.error?.code || '', details: json?.error?.details || null, correlationId: json?.error?.correlationId || res.headers.get('x-correlation-id'), retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : null, path: url });
        if (res.status >= 500 && attempt < retry && method === 'GET') { await sleep(500 * (attempt + 1)); return run(attempt + 1); }
        recentFailures.push({ at: Date.now(), method, path: url, status: res.status, code: err.code }); if (recentFailures.length > 30) recentFailures.shift();
        if (!quiet) bus.emit('api:error', err); // one place announces every failed call to assistive technology (g1-shell.js)
        if (!quiet) { if (res.status === 401) bus.emit('auth:expired', err); else if (res.status === 403 && err.code === 'mfa_required') bus.emit('auth:mfa', err); }
        throw err;
      }
      store.set('lastSyncAt', Date.now());
      return json !== null ? json : text;
    } finally { clearTimeout(timer); store.update('inflight', (n) => Math.max(0, (n || 1) - 1)); }
  };
  const promise = run(0);
  if (key && !signal) { inflightGets.set(key, promise); promise.then(() => inflightGets.delete(key), () => inflightGets.delete(key)); }
  const value = await promise;
  if (key && cacheMs) getCache.set(key, { until: Date.now() + cacheMs, value });
  if (!key) getCache.clear();
  return value;
}
export const api = {
  get: (path, opts = {}) => request('GET', path, opts),
  post: (path, body = {}, opts = {}) => request('POST', path, { ...opts, body }),
  put: (path, body = {}, opts = {}) => request('PUT', path, { ...opts, body }),
  patch: (path, body = {}, opts = {}) => request('PATCH', path, { ...opts, body }),
  del: (path, opts = {}) => request('DELETE', path, opts),
  putRaw: (path, bytes, opts = {}) => request('PUT', path, { ...opts, body: bytes, raw: true, retry: 0 }),
  async blob(path, { signal } = {}) {
    const res = await fetch(path, { headers: tokenValue ? { authorization: `Bearer ${tokenValue}` } : {}, signal });
    if (!res.ok) { const j = await res.json().catch(() => ({})); throw new ApiError(j?.error?.message || 'Could not load the file', { status: res.status, code: j?.error?.code || '', path }); }
    return res.blob();
  },
  failures: () => [...recentFailures],
  clearCache: () => getCache.clear(),
};
/** Runs a list of requests together and returns { value, error } for each, so one failure does not blank a whole page. */
export async function settle(promises) {
  const results = await Promise.allSettled(promises);
  return results.map((r) => (r.status === 'fulfilled' ? { value: r.value, error: null } : { value: null, error: r.reason }));
}

/* ───────────── status labels from the server (one source of wording) ───────────── */
let labelTable = null;
let labelPromise = null;
export function loadLabels() {
  if (labelTable) return Promise.resolve(labelTable);
  if (!labelPromise) labelPromise = api.get('/v1/b8/ui/status-labels', { quiet: true }).then((t) => { labelTable = t || {}; return labelTable; }).catch(() => { labelTable = {}; return labelTable; });
  return labelPromise;
}
const TONE_TO_KIND = { ok: 'covered', warn: 'waiting', bad: 'missing', info: 'provisional', neutral: 'neutral' };
export function statusLabel(domain, value) {
  const hit = labelTable?.[domain]?.[value];
  if (hit) return { text: hit.text, kind: TONE_TO_KIND[hit.tone] || 'neutral', symbol: hit.symbol, aria: hit.aria };
  return { text: fmt.words(value), kind: 'neutral', symbol: '•', aria: `Status: ${fmt.words(value)}` };
}

/* ───────────── formatting ───────────── */
const toDate = (v) => (v instanceof Date ? v : new Date(typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v));
const loc = () => (prefs.get('lang') === 'sw' ? 'sw-KE' : 'en-KE');
export const fmt = {
  dateTime(v) { if (v === null || v === undefined || v === '') return '—'; const d = toDate(v); return Number.isNaN(d.getTime()) ? String(v) : new Intl.DateTimeFormat(loc(), { dateStyle: 'medium', timeStyle: 'short' }).format(d); },
  date(v) { if (!v) return '—'; const d = toDate(v); return Number.isNaN(d.getTime()) ? String(v) : new Intl.DateTimeFormat(loc(), { dateStyle: 'medium' }).format(d); },
  time(v) { if (!v) return '—'; const d = toDate(v); return Number.isNaN(d.getTime()) ? String(v) : new Intl.DateTimeFormat(loc(), { timeStyle: 'medium' }).format(d); },
  relative(v, now = Date.now()) {
    if (v === null || v === undefined || v === '') return '—';
    const t = toDate(v).getTime(); if (Number.isNaN(t)) return String(v);
    const diff = Math.round((t - now) / 1000); const abs = Math.abs(diff);
    const rtf = new Intl.RelativeTimeFormat(loc(), { numeric: 'auto' });
    if (abs < 45) return rtf.format(diff, 'second');
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
    return rtf.format(Math.round(diff / 86400), 'day');
  },
  /** 3723000 -> "1 h 02 min". Short, exact and readable aloud. */
  duration(ms) {
    if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return '—';
    const total = Math.max(0, Math.round(Number(ms) / 1000)); const hrs = Math.floor(total / 3600); const mins = Math.floor((total % 3600) / 60); const secs = total % 60;
    if (hrs) return `${hrs} h ${String(mins).padStart(2, '0')} min`;
    if (mins) return secs && mins < 5 ? `${mins} min ${secs} s` : `${mins} min`;
    return `${secs} s`;
  },
  mmss(ms) { const s = Math.max(0, Math.round(Number(ms) / 1000)); const hrs = Math.floor(s / 3600); return `${hrs ? `${hrs}:` : ''}${String(Math.floor(s / 60) % 60).padStart(hrs ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`; },
  number(n, digits = 0) { if (n === null || n === undefined || Number.isNaN(Number(n))) return '—'; return new Intl.NumberFormat(loc(), { maximumFractionDigits: digits }).format(Number(n)); },
  percent(n, digits = 0) { if (n === null || n === undefined || Number.isNaN(Number(n))) return '—'; return `${(Number(n) * 100).toFixed(digits)}%`; },
  bytes(n) { const v = Number(n); if (!Number.isFinite(v)) return '—'; const units = ['B', 'KB', 'MB', 'GB']; let i = 0; let x = v; while (x >= 1024 && i < units.length - 1) { x /= 1024; i += 1; } return `${x.toFixed(x >= 10 || i === 0 ? 0 : 1)} ${units[i]}`; },
  plural(n, one, many = `${one}s`) { return `${fmt.number(n)} ${Number(n) === 1 ? one : many}`; },
  words(s) { return String(s ?? '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^./, (c) => c.toUpperCase()); },
  initials(name) { const parts = String(name || '?').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/); return ((parts[0]?.[0] || '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase(); },
  shortId(id) { const s = String(id || ''); return s.length > 10 ? `${s.slice(0, 8)}…` : s; },
  ordinal(n) { const s = ['th', 'st', 'nd', 'rd']; const v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; },
};

/* ───────────── router (hash based: #/desk/board?tab=alerts) ───────────── */
const routeTable = [];
let routerState = null;

function compile(pattern) {
  const keys = [];
  const source = pattern.replace(/\/+$/, '').split('/').map((seg) => { if (seg.startsWith(':')) { keys.push(seg.slice(1)); return '([^/]+)'; } if (seg === '*') { keys.push('rest'); return '(.*)'; } return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('/');
  return { regex: new RegExp(`^${source || ''}/?$`), keys };
}
/**
 * route('/desk/board', { title, roles, nav: { group, label, icon, order, badge }, render(ctx), sample })
 * roles: array of role names allowed (empty = any signed-in user); public: true = no sign-in needed.
 */
export function route(pattern, def) {
  const { regex, keys } = compile(pattern);
  // A later batch may replace a page at the same address: { replaces: true } removes the older one so there is only ever one.
  if (def && def.replaces) for (let i = routeTable.length - 1; i >= 0; i -= 1) if (routeTable[i].pattern === pattern) routeTable.splice(i, 1);
  routeTable.push({ pattern, regex, keys, ...def });
  return def;
}
export const routes = () => routeTable.map((r) => ({ pattern: r.pattern, title: r.title, roles: r.roles || [], public: !!r.public, nav: r.nav || null, sample: r.sample || null }));
export function parseHash(hash = location.hash) {
  const raw = hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart = ''] = raw.split('?');
  const path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const query = {}; for (const [k, v] of new URLSearchParams(queryPart)) query[k] = v;
  return { path, query };
}
export function buildPath(path, query) { return `${path}${qs(query)}`; }
export function href(path, query) { return `#${buildPath(path, query)}`; }
export function navigate(path, { replace = false, query } = {}) {
  const target = `#${buildPath(path, query)}`;
  if (replace) { history.replaceState(null, '', target); dispatchRoute(); } else if (location.hash === target) dispatchRoute(); else location.hash = target;
}
/** Updates the query string without re-rendering (for tabs and filters). */
export function setQuery(patch) {
  const { path, query } = parseHash(); const next = { ...query, ...patch };
  for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === null || next[k] === '') delete next[k];
  history.replaceState(null, '', `#${buildPath(path, next)}`);
}
export const link = (path, label, attrs = {}) => h('a', { href: href(path, attrs.query), ...Object.fromEntries(Object.entries(attrs).filter(([k]) => k !== 'query')) }, label);
export const currentRoute = () => routerState?.current || null;

function match(path) {
  for (const r of routeTable) { const m = r.regex.exec(path); if (m) { const params = {}; r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); }); return { def: r, params }; } }
  return null;
}
function dispatchRoute() { if (routerState) routerState.run(); }

/**
 * startRouter({ root, guard, renderLoading, renderError, renderNotFound, renderDenied, renderSignedOut, onNavigate })
 * Each navigation aborts the previous page (ctx.signal), runs its cleanups, then renders the next.
 */
export function startRouter(opts) {
  let controller = null; let cleanups = []; let seq = 0;
  const state = { current: null, opts };
  routerState = state;
  state.run = async () => {
    const mySeq = ++seq;
    controller?.abort(); cleanups.forEach((fn) => { try { fn(); } catch { /* page already gone */ } }); cleanups = [];
    controller = new AbortController();
    const { path, query } = parseHash();
    const found = match(path);
    const base = { path, query, params: found?.params || {}, def: found?.def || null };
    state.current = { path, query, params: base.params, def: base.def };
    const root = opts.root;
    if (!found) { opts.renderNotFound(root, base); opts.onNavigate?.(base); return; }
    const def = found.def;
    if (!def.public && !auth.signedIn()) { opts.renderSignedOut(root, base); opts.onNavigate?.(base); return; }
    if (def.roles?.length && !auth.hasRole(def.roles)) { opts.renderDenied(root, base); opts.onNavigate?.(base); return; }
    const ctx = {
      path, query, params: found.params, def, signal: controller.signal, root, api, auth, navigate,
      onCleanup: (fn) => cleanups.push(fn),
      setTitle: (t) => opts.setTitle?.(t, def),
      setActions: (nodes) => opts.setActions?.(nodes),
      refresh: () => state.run(),
      isCurrent: () => mySeq === seq,
    };
    opts.onNavigate?.(base);
    opts.setTitle?.(typeof def.title === 'function' ? def.title(ctx) : def.title, def);
    opts.setActions?.(null);
    opts.renderLoading?.(root, base);
    try {
      const out = await def.render(ctx);
      if (mySeq !== seq) return;
      if (out && out.nodeType) root.replaceChildren(out);
      opts.afterRender?.(root, base);
    } catch (e) {
      if (mySeq !== seq || e?.name === 'AbortError') return;
      console.error(e);
      opts.renderError(root, e, base, () => state.run());
    }
  };
  addEventListener('hashchange', state.run);
  state.run();
  return state;
}

/* ───────────── drafts: text kept across sign-in loss and reloads ───────────── */
export const drafts = {
  key: (k) => `g1.draft.${auth.userRef() || 'anon'}.${k}`,
  load: (k, fallback = '') => sessionStore.get(drafts.key(k), fallback),
  save: debounce((k, v) => { sessionStore.set(drafts.key(k), v); }, 300),
  saveNow: (k, v) => sessionStore.set(drafts.key(k), v),
  clear: (k) => sessionStore.remove(drafts.key(k)),
};

/* ───────────── client error reporting (scrubbed server side, at most five per page load) ───────────── */
const reported = new Set();
export function reportClientError(message, stack = '') {
  if (reported.size >= 5 || reported.has(message)) return;
  reported.add(message);
  api.post('/v1/b8/ui/errors', { message: String(message).slice(0, 500), page: location.pathname, stack: String(stack).slice(0, 1500), release: 'g1' }, { quiet: true, retry: 0 }).catch(() => {});
}
export function installErrorReporting() {
  addEventListener('error', (e) => reportClientError(e.message, e.error?.stack));
  addEventListener('unhandledrejection', (e) => { if (e.reason?.name === 'AbortError' || e.reason?.name === 'ApiError') return; reportClientError(e.reason?.message || 'unhandled rejection', e.reason?.stack); });
}
