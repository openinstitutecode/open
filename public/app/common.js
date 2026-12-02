// Shared helpers for the MEASUR proctoring pages. No framework, no inline script (the CSP forbids it).
export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (v === false || v == null) continue; if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'text') e.textContent = v; else e.setAttribute(k, v === true ? '' : v); }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return e;
}
/** Screen-reader announcements: polite by default, assertive for warnings and time alerts. */
export function announce(msg, level = 'polite') { const r = $(level === 'assertive' ? '#live-assertive' : '#live-polite'); if (!r) return; r.textContent = ''; setTimeout(() => { r.textContent = msg; }, 30); }
export function status(text, kind = 'ok') { const sym = { ok: '✔', warn: '▲', bad: '✖' }[kind] || '•'; return h('span', { class: `status ${kind}`, 'data-sym': sym }, text); } // symbol + word + colour: never colour alone
/** Token handoff: the portal sends users here with #token=<jwt>. It is moved to sessionStorage and removed from the address bar. */
export function getToken(key = 'proctor.token') {
  const m = /[#&]token=([\w.-]+)/.exec(location.hash); if (m) { sessionStorage.setItem(key, m[1]); history.replaceState(null, '', location.pathname + location.search); }
  return sessionStorage.getItem(key);
}
export function makeApi(token, base = '') {
  const call = async (method, path, body) => {
    const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text(); let json; try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
    if (!res.ok) { const e = new Error(json?.error?.message || res.statusText); e.status = res.status; e.code = json?.error?.code; e.details = json?.error?.details; throw e; } return json;
  };
  const putRaw = async (path, bytes) => { const res = await fetch(base + path, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' }, body: bytes }); const j = await res.json().catch(() => ({})); if (!res.ok) { const e = new Error(j?.error?.message || res.statusText); e.status = res.status; e.code = j?.error?.code; throw e; } return j; };
  const blob = async (path) => { const res = await fetch(base + path, { headers: { authorization: `Bearer ${token}` } }); if (!res.ok) { const j = await res.json().catch(() => ({})); const e = new Error(j?.error?.message || 'could not load image'); e.code = j?.error?.code; e.status = res.status; throw e; } return res.blob(); };
  return { putRaw, blob, get: (p) => call('GET', p), post: (p, b = {}) => call('POST', p, b), put: (p, b) => call('PUT', p, b), del: (p) => call('DELETE', p) };
}
export const mmss = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); const h2 = Math.floor(s / 3600); return `${h2 ? h2 + ':' : ''}${String(Math.floor(s / 60) % 60).padStart(h2 ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`; };
export const spoken = (ms) => { const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60; return `${m} minute${m === 1 ? '' : 's'}${m < 5 ? ` ${s} seconds` : ''} remaining`; };
export function shell(title) {
  document.title = `${title} — MEASUR Proctoring`;
  document.body.prepend(h('a', { href: '#main', class: 'sr-only' }, 'Skip to main content'), h('div', { id: 'live-polite', class: 'sr-only', role: 'status', 'aria-live': 'polite' }), h('div', { id: 'live-assertive', class: 'sr-only', role: 'alert', 'aria-live': 'assertive' }));
}
export function errorBox(e) { return h('div', { class: 'banner bad', role: 'alert' }, status('Something went wrong: ', 'bad'), `${e.message}${e.code ? ` (${e.code})` : ''}`); }

/** Consistent loading state (PRO-B8-UX-006): nothing for the first 300 ms, then a spinner line that stays at least 400 ms, a "taking longer" note after 4 s, and a retryable message after 15 s. Resolves with fn's result; rejects with fn's error. */
export async function withLoading(el, fn, { label = 'Loading…', slow = 'This is taking longer than usual.', timeout = 'This did not finish. Your work is safe. Try again.' } = {}) {
  let node = null, shownAt = 0; const t0 = Date.now(); const timers = [];
  const put = (text) => { if (!node) { node = h('p', { class: 'loading', role: 'status' }, text); shownAt = Date.now(); el.replaceChildren(node); } else node.textContent = text; };
  timers.push(setTimeout(() => put(label), 300), setTimeout(() => { if (node) node.textContent = slow; else put(slow); }, 4000));
  let timedOut = false; const limit = new Promise((_, rej) => timers.push(setTimeout(() => { timedOut = true; rej(Object.assign(new Error(timeout), { code: 'timeout', retry: true })); }, 15000)));
  try { return await Promise.race([fn(), limit]); }
  finally { timers.forEach(clearTimeout); if (node && !timedOut) { const left = 400 - (Date.now() - shownAt); if (left > 0) await new Promise((r) => setTimeout(r, left)); } }
}
