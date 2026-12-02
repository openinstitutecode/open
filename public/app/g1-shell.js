// MEASUR Proctoring frontend, Batch G1: application shell. Sidebar built from the routes each persona registers,
// top bar (connection, theme, language, search, account), command palette, shortcut sheet, sign-in expiry and offline handling.
import { h, $, mount, routes, auth, bus, store, prefs, navigate, href, parseHash, startRouter, focusTo, fmt, api, setQuery, local, explainError } from './g1-core.js';
import { icon, brandMark, button, iconButton, modal, banner, empty, errorState, menu, toast, announce, field } from './g1-ui.js';
import { t, LANGUAGES } from './g1-i18n.js';

export const HOME = { candidate: '/candidate', invigilator: '/desk', supervisor: '/desk', reviewer: '/review', exam_officer: '/officer', support: '/support', registrar: '/registrar', admin: '/admin' };
export const ROLE_LABEL = { candidate: 'Candidate', invigilator: 'Invigilator', supervisor: 'Supervisor', reviewer: 'Reviewer', exam_officer: 'Exam officer', support: 'Support', registrar: 'Registrar', admin: 'Administrator', service: 'Service' };
export const homeFor = () => { for (const r of auth.roles()) if (HOME[r]) return HOME[r]; return '/settings'; };

/* ───────────── pieces ───────────── */
function navItems() {
  const items = routes().filter((r) => r.nav && !r.public && (!r.roles.length || auth.hasRole(r.roles)));
  const groups = new Map();
  for (const r of items) { const g = r.nav.group || 'General'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
  for (const list of groups.values()) list.sort((a, b) => (a.nav.order ?? 50) - (b.nav.order ?? 50));
  return [...groups.entries()].sort((a, b) => Math.min(...a[1].map((r) => r.nav.groupOrder ?? r.nav.order ?? 50)) - Math.min(...b[1].map((r) => r.nav.groupOrder ?? r.nav.order ?? 50)));
}
const isActive = (pattern) => { const { path } = parseHash(); const base = pattern.split('/:')[0]; return path === base || (base !== '/' && path.startsWith(`${base}/`) && !routes().some((r) => r.nav && r.pattern !== pattern && r.pattern.split('/:')[0].length > base.length && path.startsWith(r.pattern.split('/:')[0]))); };

function buildNav(container, simple) {
  const groups = navItems();
  const links = [];
  const build = () => {
    links.length = 0;
    if (simple) {
      const flat = groups.flatMap(([, list]) => list);
      const mk = (r) => {
        const a = h('a', { class: 'nav-link', href: href(r.sample?.path || r.pattern.split('/:')[0]), dataset: { pattern: r.pattern } }, icon(r.nav.icon || 'grid', { size: 20 }), h('span', {}, r.nav.label || r.title));
        links.push([r, a]);
        return h('li', {}, a);
      };
      const main = flat.filter((r) => (r.nav.order || 50) < 20 || r.pattern === '/candidate').slice(0, 5);
      const rest = flat.filter((r) => !main.includes(r));
      mount(container, [h('ul', { class: 'nav-list nav-row' }, main.map(mk)), rest.length ? h('details', { class: 'nav-more' }, h('summary', { class: 'nav-link' }, icon('menu', { size: 20 }), h('span', {}, 'More')), h('ul', { class: 'nav-more-list' }, rest.map(mk))) : null]);
      return;
    }
    const nodes = groups.map(([name, list]) => h('div', {}, simple ? null : h('p', { class: 'nav-group-title' }, name), h('ul', { class: 'nav-list' }, list.map((r) => {
      const a = h('a', { class: 'nav-link', href: href(r.sample?.path || r.pattern.split('/:')[0]), dataset: { pattern: r.pattern } }, icon(r.nav.icon || 'grid', { size: 20 }), h('span', {}, r.nav.label || r.title));
      links.push([r, a]);
      if (typeof r.nav.badge === 'function') r.nav.badge().then((n) => { if (n) a.append(h('span', { class: 'nav-badge', 'aria-label': `${n} waiting` }, String(n))); }).catch(() => {});
      return h('li', {}, a);
    }))));
    mount(container, nodes);
  };
  build();
  const paint = () => { for (const [r, a] of links) { if (isActive(r.pattern)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); } };
  paint();
  return paint;
}

function themeButton() {
  const label = () => ({ light: 'Light', dark: 'Dark', system: 'Match device' }[prefs.get('theme')] || 'Match device');
  const btn = iconButton({ icon: prefs.get('theme') === 'dark' ? 'moon' : 'sun', label: t('top.theme'), onClick: () => { const order = ['system', 'light', 'dark']; const next = order[(order.indexOf(prefs.get('theme')) + 1) % 3]; prefs.set('theme', next); announce(`Theme: ${label()}`); } });
  bus.on('prefs', () => { btn.replaceChildren(icon(prefs.get('theme') === 'dark' ? 'moon' : 'sun')); btn.title = `${t('top.theme')} (${label()})`; });
  btn.title = `${t('top.theme')} (${label()})`;
  return btn;
}
function languageButton() {
  return iconButton({ icon: 'globe', label: t('top.language'), onClick: (ev, el) => menu(el, LANGUAGES.map((l) => ({ label: l.label, icon: prefs.get('lang') === l.value ? 'check' : undefined, onClick: () => { prefs.set('lang', l.value); location.reload(); } }))) });
}
function connectionBadge() {
  const dotEl = h('span', { class: 'dot dot-ok', 'aria-hidden': 'true' }); const text = h('span', {}, t('top.online'));
  const el = h('span', { class: 'conn', role: 'status' }, dotEl, text);
  const paint = (online) => { dotEl.className = `dot ${online ? 'dot-ok' : 'dot-warn'}`; text.textContent = online ? t('top.online') : t('top.offline'); };
  store.on('online', paint); paint(store.get('online'));
  return el;
}

export async function signOut() {
  try { await api.post('/v1/auth/logout', {}, { quiet: true, retry: 0 }); } catch { /* the token may already be revoked */ }
  auth.clear(); navigate('/signed-out', { replace: true });
}

function accountButton() {
  const role = auth.role(); const who = auth.userRef() || 'Signed in';
  const btn = h('button', { class: 'role-pill', type: 'button', 'aria-haspopup': 'menu' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, fmt.initials(who)), h('span', { class: 'small' }, ROLE_LABEL[role] || fmt.words(role || 'Guest')), icon('chevron-down', { size: 16 }));
  btn.addEventListener('click', () => menu(btn, [
    { label: `${who}`, disabled: true },
    { separator: true },
    { label: t('nav.settings'), icon: 'settings', onClick: () => navigate('/settings') },
    { label: 'Keyboard shortcuts', icon: 'keyboard', onClick: showShortcuts },
    { label: t('nav.help'), icon: 'help', onClick: () => navigate('/help') },
    { separator: true },
    { label: t('nav.signOut'), icon: 'log-out', onClick: signOut },
  ]));
  return btn;
}

/* ───────────── command palette and shortcuts ───────────── */
export function openPalette() {
  const entries = routes().filter((r) => r.title && !r.pattern.includes(':') && (r.public || !r.roles.length || auth.hasRole(r.roles))).map((r) => ({ label: typeof r.title === 'string' ? r.title : r.nav?.label || r.pattern, path: r.pattern, group: r.nav?.group || 'Page' }));
  let selected = 0; let shown = entries;
  const input = h('input', { class: 'input palette-input', type: 'text', placeholder: t('palette.hint'), 'aria-label': t('top.search'), role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'g1-palette-list', autocomplete: 'off' });
  const list = h('ul', { class: 'palette-list', id: 'g1-palette-list', role: 'listbox' });
  const paint = () => { mount(list, shown.length ? shown.slice(0, 12).map((e, i) => h('li', { class: 'palette-item', role: 'option', 'aria-selected': String(i === selected), onClick: () => go(e) }, h('span', {}, e.label), h('span', { class: 'small muted' }, e.group))) : h('li', { class: 'palette-item muted' }, t('palette.none'))); };
  const dlg = modal({ title: t('top.search'), body: h('div', {}, input, list), size: 'sm', dismissible: true });
  dlg.el.classList.add('palette'); dlg.el.querySelector('.dialog-head')?.classList.add('sr-only'); dlg.el.querySelector('.dialog-body').style.padding = '0';
  const go = (e) => { dlg.close(); navigate(e.path); };
  input.addEventListener('input', () => { const q = input.value.trim().toLowerCase(); shown = q ? entries.filter((e) => `${e.label} ${e.group}`.toLowerCase().includes(q)) : entries; selected = 0; paint(); });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); selected = Math.min(selected + 1, Math.min(shown.length, 12) - 1); paint(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); selected = Math.max(selected - 1, 0); paint(); }
    else if (ev.key === 'Enter' && shown[selected]) { ev.preventDefault(); go(shown[selected]); }
  });
  paint(); input.focus();
}
export function showShortcuts() {
  const rows = [['Ctrl + K  or  /', 'Search and jump to a page'], ['?', 'Show this list'], ['g then h', 'Go to your home page'], ['Esc', 'Close a dialog or menu'], ['Tab / Shift + Tab', 'Move between controls']];
  modal({ title: t('shortcuts.title'), size: 'sm', body: h('dl', { class: 'kv' }, rows.flatMap(([k, v]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, v)])), actions: [] });
}
function installShortcuts() {
  let gPending = false; let timer = null;
  addEventListener('keydown', (ev) => {
    const tag = (ev.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || ev.target.isContentEditable;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); openPalette(); return; }
    if (typing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === '/') { ev.preventDefault(); openPalette(); }
    else if (ev.key === '?') { ev.preventDefault(); showShortcuts(); }
    else if (ev.key === 'g') { gPending = true; clearTimeout(timer); timer = setTimeout(() => { gPending = false; }, 900); }
    else if (ev.key === 'h' && gPending) { gPending = false; navigate(homeFor()); }
  });
}

/* ───────────── session expiry and offline ───────────── */
function watchSession(host) {
  let warned = false; let barEl = null;
  const tick = () => {
    const left = auth.msLeft();
    if (left === null) return;
    if (left <= 0) { bus.emit('auth:expired', { status: 401 }); return; }
    if (left <= 5 * 60 * 1000) {
      const text = t('session.expiring', { time: fmt.duration(left) });
      if (!barEl) { barEl = banner({ kind: 'warn', title: 'Sign-in ending soon', body: text, live: true }); host.prepend(barEl); if (!warned) { warned = true; announce(text, 'assertive'); } }
      else barEl.querySelector('.banner-body div').textContent = text;
    } else if (barEl) { barEl.remove(); barEl = null; warned = false; }
  };
  const timer = setInterval(tick, 15000); tick();
  return () => clearInterval(timer);
}
function offlineBar() {
  const bar = h('div', { class: 'offline-bar', role: 'status', hidden: true }, t('offline.bar'));
  store.on('online', (on) => { bar.hidden = on; if (!on) announce(t('offline.bar')); });
  addEventListener('offline', () => store.set('online', false)); addEventListener('online', () => store.set('online', true));
  return bar;
}
function progressLine() {
  const line = h('div', { class: 'progress progress-thin', role: 'progressbar', 'aria-hidden': 'true', hidden: true }, h('span', {}));
  line.style.position = 'fixed'; line.style.top = '0'; line.style.left = '0'; line.style.right = '0'; line.style.zIndex = '2000'; line.style.borderRadius = '0';
  line.firstChild.style.width = '40%';
  let timer = null;
  store.on('inflight', (n) => { clearTimeout(timer); if (n > 0) timer = setTimeout(() => { line.hidden = false; }, 400); else line.hidden = true; });
  return line;
}

/* ───────────── standard screens ───────────── */
export function renderNotFound(root) {
  mount(root, h('div', { class: 'card card-pad stack' }, h('h1', { id: 'g1-page-title', tabindex: '-1' }, t('notfound.title')), h('p', {}, t('notfound.body')), h('div', {}, button({ label: t('nav.home'), variant: 'primary', icon: 'home', onClick: () => navigate(auth.signedIn() ? homeFor() : '/') }))));
}
export function renderDenied(root) {
  mount(root, h('div', { class: 'card card-pad stack' }, h('h1', { id: 'g1-page-title', tabindex: '-1' }, t('denied.title')), h('p', {}, t('denied.body', { role: ROLE_LABEL[auth.role()] || auth.role() || 'a guest' })), h('div', {}, button({ label: t('nav.home'), variant: 'primary', onClick: () => navigate(homeFor()) }))));
}
export function renderSignedOut(root) {
  mount(root, h('div', { class: 'card card-pad stack max-form' }, h('h1', { id: 'g1-page-title', tabindex: '-1' }, t('signedout.title')), h('p', {}, t('signedout.body')), h('p', { class: 'small muted' }, 'If you were in the middle of something, anything you typed has been kept as a draft in this browser tab until you close it.')));
}

/* ───────────── build the shell and start the router ───────────── */
export function startShell() {
  const app = $('#g1-app');
  const roles = auth.roles();
  const simple = roles.length > 0 && roles.every((r) => r === 'candidate');
  const bannerHost = h('div', { class: 'stack stack-3' });
  const main = h('main', { id: 'g1-main', class: 'app-main', tabindex: '-1' });
  const actionsHost = h('div', { class: 'top-actions' });
  const titleEl = h('p', { class: 'muted small', id: 'g1-top-title' });
  const navEl = h('nav', { class: 'app-nav', 'aria-label': 'Main', dataset: { open: 'false' } });
  const navList = h('div', { class: 'stack' });
  const toggle = iconButton({ icon: 'menu', label: t('nav.menu'), class: 'nav-toggle', onClick: () => { const open = navEl.dataset.open !== 'true'; navEl.dataset.open = String(open); toggle.setAttribute('aria-expanded', String(open)); } });
  toggle.setAttribute('aria-expanded', 'false');
  navEl.append(h('a', { class: 'brand', href: href(auth.signedIn() ? homeFor() : '/') }, h('span', { class: 'brand-mark' }, brandMark({ size: 22 })), h('span', {}, h('span', { class: 'brand-name' }, 'MEASUR'), h('br'), h('span', { class: 'brand-sub' }, 'Proctoring'))), navList);
  const top = h('header', { class: 'app-top' }, h('div', { class: 'cluster' }, toggle, titleEl), h('div', { class: 'top-actions' }, actionsHost, connectionBadge(), iconButton({ icon: 'search', label: t('top.search'), onClick: openPalette }), themeButton(), languageButton(), auth.signedIn() ? accountButton() : null));
  const frame = h('div', { class: simple ? 'app-simple' : 'app' }, offlineBar(), simple ? null : navEl, top, h('div', { class: 'stack' }, bannerHost, main));
  if (simple) { frame.className = 'app-simple'; navEl.className = 'cluster no-print'; navEl.style.padding = '0 24px'; }
  mount(app, progressLine(), simple ? h('div', { class: 'app-simple' }, offlineBar(), top, simple ? h('nav', { class: 'app-nav no-print', 'aria-label': 'Main', id: 'g1-simple-nav' }) : null, bannerHost, main) : frame);
  const simpleNav = $('#g1-simple-nav');
  let paint = () => {};
  const rebuildNav = () => { paint = buildNav(simple ? simpleNav : navList, simple); };
  if (simple) { simpleNav.style.position = 'static'; simpleNav.style.height = 'auto'; simpleNav.style.flexDirection = 'row'; simpleNav.style.padding = '8px 24px'; simpleNav.style.overflowX = 'auto'; }
  rebuildNav();
  installShortcuts();
  watchSession(bannerHost);
  bus.on('auth:expired', () => { auth.clear(); mount(main, h('div', { class: 'card card-pad stack max-form', role: 'alert' }, h('h1', { id: 'g1-page-title', tabindex: '-1' }, t('session.expired')), h('p', {}, 'Sign in again through the MEASUR portal, then come back. Anything you typed has been kept as a draft.'))); focusTo($('#g1-page-title')); });
  bus.on('api:error', (err) => { if (err && err.status !== 401 && err.status !== 0) { const x = explainError(err); announce(`${x.title}. ${x.message}`, 'assertive'); } });
  bus.on('auth:mfa', () => toast('Your role needs a second sign-in step. Complete it in the portal, then return.', { kind: 'warn', timeout: 0 }));
  $('#g1-skip')?.addEventListener('click', (ev) => { ev.preventDefault(); focusTo(main); });

  startRouter({
    root: main,
    renderLoading: (root) => { if (!root.firstChild) mount(root, h('p', { class: 'muted', role: 'status' }, t('common.loading'))); },
    renderError: (root, e, base, retry) => mount(root, h('div', { class: 'stack' }, h('h1', { id: 'g1-page-title', tabindex: '-1' }, 'This page could not load'), errorState(e, { onRetry: retry }))),
    renderNotFound, renderDenied, renderSignedOut,
    setTitle: (title) => { const text = typeof title === 'string' ? title : ''; document.title = text ? `${text} · MEASUR Proctoring` : 'MEASUR Proctoring'; titleEl.textContent = text; },
    setActions: (nodes) => mount(actionsHost, nodes || null),
    onNavigate: () => { paint(); navEl.dataset.open = 'false'; toggle.setAttribute('aria-expanded', 'false'); },
    afterRender: (root) => { const target = $('#g1-page-title', root); if (target) focusTo(target); window.scrollTo({ top: 0 }); announce(document.title); },
  });
}
