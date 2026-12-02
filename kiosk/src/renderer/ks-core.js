// Kiosk renderer core. Every screen is a separate script that registers itself here; ks-app.js decides which one is shown.
// No innerHTML anywhere: text always goes in as text, so server-supplied strings (program names, device names) cannot inject markup.
(() => {
  const KS = (window.KS = window.KS || {});
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /** h('div', { class: 'x', onclick: fn, 'aria-label': 'y', hidden: true }, 'text', child, [more children]) */
  KS.h = function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    apply(el, attrs);
    append(el, kids);
    return el;
  };
  KS.svg = function svg(tag, attrs, ...kids) {
    const el = document.createElementNS(SVG_NS, tag);
    apply(el, attrs);
    append(el, kids);
    return el;
  };
  function apply(el, attrs) {
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.setAttribute('class', Array.isArray(v) ? v.filter(Boolean).join(' ') : v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'hidden') el.hidden = !!v;
      else if (k === 'disabled') el.disabled = !!v;
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  function append(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k === null || k === undefined || k === false) continue;
      el.append(k instanceof Node ? k : document.createTextNode(String(k)));
    }
  }
  KS.$ = (id) => document.getElementById(id);
  KS.clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

  // ───── wording ─────
  KS.lang = 'en';
  KS.t = function t(key, params) {
    const table = KS.i18n[KS.lang] || KS.i18n.en;
    let s = table[key] ?? KS.i18n.en[key] ?? key;
    if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v ?? ''));
    return s;
  };
  KS.has = (key) => key in KS.i18n.en;

  // ───── formatting ─────
  KS.fmt = {
    /** 3725000 -> "1:02:05", 65000 -> "1:05" */
    clock(ms) {
      const s = Math.max(0, Math.round(ms / 1000));
      const hh = Math.floor(s / 3600); const mm = Math.floor((s % 3600) / 60); const ss = s % 60;
      return `${hh ? `${hh}:` : ''}${String(mm).padStart(hh ? 2 : 1, '0')}:${String(ss).padStart(2, '0')}`;
    },
    /** 95000 -> "1 min 35 s" (for sentences, spoken by screen readers) */
    span(ms) {
      const s = Math.max(0, Math.round(ms / 1000));
      if (s < 60) return `${s} s`;
      const m = Math.floor(s / 60);
      return m < 60 ? `${m} min ${s % 60} s` : `${Math.floor(m / 60)} h ${m % 60} min`;
    },
    time: () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };

  // ───── store ─────
  const listeners = new Set();
  KS.state = {
    phase: 'connecting', checks: [], canStart: false, paused: false, locked: false, error: null, errorKind: null, exam: null, rules: null, version: '', maxOfflineMinutes: 15,
    blocks: [], banners: [], remainingMs: null, sync: { online: true, pending: 0, offlineMs: 0 }, update: null, relaunch: false, endedReason: null, busy: false,
    rulesAccepted: false, readyAccepted: false, shield: false, sessionRef: null, connectStartedAt: Date.now(), blockedAt: null,
  };
  KS.set = function set(patch) {
    Object.assign(KS.state, patch);
    KS.emit();
  };
  KS.on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
  KS.emit = () => { for (const fn of listeners) { try { fn(KS.state); } catch (e) { console.error(e); } } };

  // ───── screen registry ─────
  const screens = new Map();
  /** KS.screen('welcome', { render(state, api) -> Node, mounted?(root, state), full?: true }) */
  KS.screen = (name, def) => { screens.set(name, def); };
  KS.screenNames = () => [...screens.keys()];
  KS.getScreen = (name) => screens.get(name);

  // ───── accessibility ─────
  KS.say = function say(text, assertive) {
    const el = KS.$(assertive ? 'alert' : 'live');
    if (!el) return;
    el.textContent = '';
    setTimeout(() => { el.textContent = text; }, 40);
  };
  KS.focusTitle = function focusTitle(root) {
    const target = root.querySelector('[data-autofocus]') || root.querySelector('h1');
    if (!target) return;
    target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  };

  // ───── bridge to the main process ─────
  KS.invoke = (channel, payload) => (window.kiosk ? window.kiosk.invoke(channel, payload) : Promise.resolve({ ok: false, reason: 'no_bridge' }));
  KS.layout = (mode) => KS.invoke('ui:layout', { mode });

  // ───── small reusable pieces used by several screens ─────
  KS.ui = {
    button(label, { kind = '', onClick, disabled = false, id, autofocus = false } = {}) {
      return KS.h('button', { type: 'button', class: ['btn', kind && `btn-${kind}`], id, disabled, onclick: onClick, dataset: autofocus ? { autofocus: '1' } : undefined }, label);
    },
    icon(name, size = 22) {
      const p = KS.icons[name] || KS.icons.dot;
      return KS.svg('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', class: `icon icon-${name}`, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, p.map((d) => KS.svg('path', { d })));
    },
    list(items, cls = 'plain-list') { return KS.h('ul', { class: cls }, items.map((i) => KS.h('li', {}, i))); },
    steps(keys) { return KS.h('ol', { class: 'steps' }, keys.map((k, i) => KS.h('li', {}, KS.h('span', { class: 'step-n', 'aria-hidden': 'true' }, String(i + 1)), KS.h('span', {}, KS.t(k))))); },
    chip(text, tone = 'neutral') { return KS.h('span', { class: `chip chip-${tone}` }, text); },
    heading(title, lead) { return [KS.h('h1', { id: 'title' }, title), lead ? KS.h('p', { class: 'lead' }, lead) : null]; },
  };

  // Simple stroke icons (24x24 paths). Names are used by the screens; "dot" is the fallback.
  KS.icons = {
    dot: ['M12 12h.01'],
    check: ['M5 12l5 5L20 7'],
    alert: ['M12 8v5', 'M12 17h.01', 'M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z'],
    monitor: ['M3 5h18v11H3z', 'M8 21h8', 'M12 16v5'],
    plug: ['M9 2v6', 'M15 2v6', 'M6 8h12v4a6 6 0 0 1-12 0z', 'M12 18v4'],
    shield: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'],
    wifi: ['M2 9a15 15 0 0 1 20 0', 'M5.5 12.5a10 10 0 0 1 13 0', 'M9 16a5 5 0 0 1 6 0', 'M12 20h.01'],
    clock: ['M12 7v5l3 2', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z'],
    camera: ['M3 8h4l2-3h6l2 3h4v11H3z', 'M12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z'],
    pause: ['M8 5v14', 'M16 5v14'],
    lock: ['M6 11h12v10H6z', 'M8 11V8a4 4 0 0 1 8 0v3'],
    window: ['M3 4h18v16H3z', 'M3 9h18'],
    cpu: ['M7 7h10v10H7z', 'M9 2v3', 'M15 2v3', 'M9 19v3', 'M15 19v3', 'M2 9h3', 'M2 15h3', 'M19 9h3', 'M19 15h3'],
    record: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z'],
    help: ['M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5', 'M12 18h.01', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z'],
    exit: ['M9 21H5V3h4', 'M16 17l5-5-5-5', 'M21 12H9'],
    refresh: ['M21 12a9 9 0 1 1-3-6.7', 'M21 4v5h-5'],
    download: ['M12 3v12', 'M7 11l5 5 5-5', 'M4 21h16'],
    eye: ['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'],
    user: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M4 21a8 8 0 0 1 16 0'],
    x: ['M6 6l12 12', 'M18 6L6 18'],
    minus: ['M5 12h14'],
  };
})();
