// MEASUR Proctoring frontend, Batch G1: component library (primitives, feedback, overlays, page chrome).
// Pages import everything from here; forms, data and charts are re-exported at the bottom.
import { h, $, uid, mount, focusTo, explainError, statusLabel, fmt, bus, clamp, copyText, local, ApiError } from './g1-core.js';
import { icon, KIND_ICON } from './g1-icons.js';

export { icon, brandMark, ICON_NAMES } from './g1-icons.js';

/* ───────────── announcements for screen readers ───────────── */
export function announce(message, level = 'polite') {
  const region = $(level === 'assertive' ? '#g1-live-assertive' : '#g1-live-polite');
  if (!region) return;
  region.textContent = '';
  setTimeout(() => { region.textContent = message; }, 30);
}

/* ───────────── buttons ───────────── */
/**
 * button({ label, variant: primary|secondary|tertiary|danger|danger-outline|icon, icon, iconRight, size: sm|lg, block, loading, disabled, onClick, type, href, title })
 * The returned element has setLoading(bool, label?) and setDisabled(bool). Loading disables the control, so a double click cannot submit twice.
 */
export function button({ label, variant = 'secondary', icon: iconName, iconRight, size, block, loading = false, disabled = false, onClick, type = 'button', href, title, ariaLabel, id, class: extra, dataset, 'aria-pressed': pressed, 'aria-expanded': expanded } = {}) {
  const cls = ['btn', `btn-${variant}`, size ? `btn-${size}` : '', block ? 'btn-block' : '', extra || ''].filter(Boolean);
  const tag = href ? 'a' : 'button';
  const el = h(tag, { class: cls, id, title, 'aria-label': ariaLabel, dataset, 'aria-pressed': pressed, 'aria-expanded': expanded, ...(href ? { href } : { type }) });
  let current = label;
  const paint = (text, busy) => {
    el.replaceChildren(...[busy ? h('span', { class: 'spinner', 'aria-hidden': 'true' }) : iconName ? icon(iconName, { size: size === 'sm' ? 16 : 20 }) : null, text !== undefined && text !== null && text !== '' ? h('span', {}, text) : null, !busy && iconRight ? icon(iconRight, { size: 18 }) : null].filter(Boolean));
  };
  paint(label, false);
  if (onClick && !href) {
    el.addEventListener('click', async (ev) => {
      if (el.disabled || el.dataset.busy === '1') { ev.preventDefault(); return; }
      try {
        const result = onClick(ev, el);
        if (result && typeof result.then === 'function') {
          el.setLoading(true);
          try { await result; } finally { el.setLoading(false); }
        }
      } catch (e) { el.setLoading(false); throw e; }
    });
  }
  el.setLoading = (busy, text) => {
    el.dataset.busy = busy ? '1' : '0';
    el.classList.toggle('btn-loading', !!busy);
    if (busy) { el.setAttribute('aria-busy', 'true'); el.disabled = true; paint(text ?? label, true); }
    else { el.removeAttribute('aria-busy'); el.disabled = !!el.dataset.forcedDisabled; paint(text ?? current, false); }
  };
  el.setLabel = (text) => { current = text; paint(text, el.dataset.busy === '1'); };
  el.setDisabled = (value) => { el.dataset.forcedDisabled = value ? '1' : ''; el.disabled = !!value; if (href) el.setAttribute('aria-disabled', String(!!value)); };
  if (disabled) el.setDisabled(true);
  if (loading) el.setLoading(true);
  return el;
}
export const iconButton = ({ icon: name, label, onClick, variant = 'icon', size, title, ...rest }) => button({ icon: name, variant, size, onClick, ariaLabel: label, title: title || label, ...rest });

/** A primary action with a menu of related actions beside it. */
export function splitButton({ label, onClick, items, variant = 'primary', icon: iconName }) {
  const main = button({ label, variant, icon: iconName, onClick });
  const toggle = button({ variant, ariaLabel: `More ways to ${String(label).toLowerCase()}`, icon: 'chevron-down', 'aria-expanded': 'false' });
  const wrap = h('div', { class: 'btn-split' }, main, toggle);
  toggle.addEventListener('click', () => { toggle.setAttribute('aria-expanded', 'true'); menu(toggle, items, { onClose: () => toggle.setAttribute('aria-expanded', 'false') }); });
  wrap.main = main;
  return wrap;
}

/* ───────────── chips, tags, avatar ───────────── */
/** chip('covered' | 'waiting' | 'missing' | 'provisional' | 'neutral' | ok | warn | bad | info, 'Covered'). Icon + word + colour, never colour alone. */
export function chip(kind, text, { square = false, iconName } = {}) {
  const k = kind || 'neutral';
  return h('span', { class: ['chip', `chip-${k}`, square ? 'chip-square' : ''] }, icon(iconName || KIND_ICON[k] || 'minus', { size: 16 }), h('span', {}, text));
}
/** A chip whose word, colour and symbol come from the server's single table of status wording. */
export function statusChip(domain, value) {
  const label = statusLabel(domain, value);
  const el = chip(label.kind, label.text);
  el.setAttribute('aria-label', label.aria || `Status: ${label.text}`);
  return el;
}
export const tag = (text) => h('span', { class: 'tag' }, text);
export const dot = (kind = 'ok') => h('span', { class: `dot dot-${kind}`, 'aria-hidden': 'true' });
export function severityLabel(level) {
  const l = String(level || 'info').toLowerCase();
  const iconName = l === 'critical' || l === 'high' ? 'alert-circle' : l === 'medium' ? 'alert-triangle' : 'info';
  return h('span', { class: 'severity', dataset: { level: l } }, icon(iconName, { size: 16 }), fmt.words(l));
}
export function avatar(name, { size } = {}) { return h('span', { class: ['avatar', size === 'lg' ? 'avatar-lg' : ''], 'aria-hidden': 'true' }, fmt.initials(name)); }

/* ───────────── layout pieces ───────────── */
export function pageHead({ title, lede, actions, eyebrow, back }) {
  return h('header', { class: 'page-head' },
    h('div', {},
      back ? h('p', { class: 'small mb-4' }, h('a', { href: back.href }, '← ', back.label)) : null,
      eyebrow ? h('p', { class: 'eyebrow' }, eyebrow) : null,
      h('h1', { id: 'g1-page-title', class: 'focus-target', tabindex: '-1' }, title),
      lede ? h('p', { class: 'page-lede' }, lede) : null),
    actions ? h('div', { class: 'cluster' }, actions) : null);
}
export function card({ title, subtitle, actions, body, footer, tone, pad = true, class: extra, onClick, id } = {}) {
  const el = h('section', { class: ['card', tone ? `card-${tone}` : '', onClick ? 'card-click' : '', extra || ''], id });
  if (title || actions) el.append(h('div', { class: 'card-head' }, h('div', {}, title ? h('h3', {}, title) : null, subtitle ? h('p', { class: 'small muted' }, subtitle) : null), actions ? h('div', { class: 'cluster cluster-2' }, actions) : null));
  const bodyEl = h('div', { class: pad ? 'card-body' : '' }, body);
  el.append(bodyEl);
  if (footer) el.append(h('div', { class: 'card-foot' }, footer));
  if (onClick) { el.setAttribute('tabindex', '0'); el.setAttribute('role', 'button'); el.addEventListener('click', onClick); el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onClick(ev); } }); }
  el.bodyEl = bodyEl;
  return el;
}
export const section = (title, ...children) => h('section', { class: 'stack' }, h('h2', { class: 'section-title' }, title), ...children);
export function stat({ label, value, hint, tone, onClick }) {
  const el = h(onClick ? 'button' : 'div', { class: ['card', 'stat', tone ? `stat-${tone}` : '', onClick ? 'card-click' : ''], ...(onClick ? { type: 'button' } : {}) },
    h('span', { class: 'stat-label' }, label), h('span', { class: 'stat-value' }, value ?? '—'), hint ? h('span', { class: 'stat-hint' }, hint) : null);
  if (onClick) el.addEventListener('click', onClick);
  return el;
}
export function banner({ kind = 'info', title, body, actions, dismissible = false, onDismiss, live = true } = {}) {
  const iconName = { ok: 'check-circle', warn: 'alert-triangle', bad: 'alert-circle', info: 'info' }[kind] || 'info';
  const el = h('div', { class: ['banner', `banner-${kind}`], role: live ? (kind === 'bad' ? 'alert' : 'status') : null },
    h('span', { class: 'banner-icon' }, icon(iconName)),
    h('div', { class: 'banner-body' }, title ? h('p', { class: 'banner-title' }, title) : null, body ? h('div', {}, body) : null, actions ? h('div', { class: 'cluster mt-3' }, actions) : null),
    dismissible ? iconButton({ icon: 'x', label: 'Dismiss', variant: 'tertiary', size: 'sm', onClick: () => { el.remove(); onDismiss?.(); } }) : null);
  return el;
}
export function empty({ icon: iconName = 'inbox', title, message, action } = {}) {
  return h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, icon(iconName, { size: 28 })), h('h3', {}, title || 'Nothing here yet'), message ? h('p', { class: 'max-read' }, message) : null, action || null);
}
export function skeleton(lines = 3) { return h('div', { class: 'stack stack-3', role: 'status', 'aria-label': 'Loading' }, ...Array.from({ length: lines }, (_, i) => h('span', { class: 'skeleton', dataset: { i } }))); }
export function loadingBlock(text = 'Loading…') { return h('div', { class: 'cluster pad-5', role: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', {}, text)); }
export function copyButton(text, { label = 'Copy' } = {}) {
  const btn = button({ label, icon: 'copy', variant: 'tertiary', size: 'sm', onClick: async () => { const ok = await copyText(text); btn.setLabel(ok ? 'Copied' : 'Press Ctrl+C'); announce(ok ? 'Copied' : 'Could not copy'); setTimeout(() => btn.setLabel(label), 1800); } });
  return btn;
}

/** The standard error panel: what happened, what to do, and a reference to quote to support. */
export function errorState(err, { onRetry, compact = false } = {}) {
  const info = explainError(err);
  const actions = [];
  if (info.retryable && onRetry) actions.push(button({ label: 'Try again', variant: 'primary', icon: 'refresh', onClick: onRetry }));
  if (info.action === 'signin') actions.push(button({ label: 'Go to sign-in', variant: 'primary', onClick: () => bus.emit('auth:expired', err) }));
  const body = h('div', { class: 'stack stack-2' }, h('p', {}, info.message), err?.correlationId ? h('p', { class: 'small muted' }, 'Reference for support: ', h('code', {}, err.correlationId)) : null);
  if (compact) return banner({ kind: 'bad', title: info.title, body, actions });
  return h('div', { class: 'card card-bad card-pad stack', role: 'alert' }, h('h3', {}, info.title), body, actions.length ? h('div', { class: 'cluster' }, actions) : null);
}

/**
 * The standard way to load data into a region: skeleton after 250 ms, error with retry, empty state, then render.
 * viewState(container, () => api.get(...), (data) => node, { signal, isEmpty, empty: {title,message,action} })
 * Returns { reload() }.
 */
export function viewState(container, loader, render, { signal, isEmpty, emptyState, skeletonLines = 4, onData } = {}) {
  let seq = 0;
  const run = async () => {
    const mine = ++seq;
    const timer = setTimeout(() => { if (mine === seq) mount(container, skeleton(skeletonLines)); }, 250);
    try {
      const data = await loader();
      clearTimeout(timer);
      if (mine !== seq || signal?.aborted) return;
      onData?.(data);
      if (isEmpty && isEmpty(data)) mount(container, empty(emptyState || {}));
      else mount(container, render(data, { reload: run }));
    } catch (e) {
      clearTimeout(timer);
      if (mine !== seq || e?.name === 'AbortError') return;
      mount(container, errorState(e, { onRetry: run }));
    }
  };
  run();
  return { reload: run };
}

/* ───────────── overlays: modal, confirm, drawer, menu, toast, tooltip ───────────── */
let openOverlays = 0;
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function trapFocus(container, onEscape) {
  const handler = (ev) => {
    if (ev.key === 'Escape') { ev.stopPropagation(); onEscape(); return; }
    if (ev.key !== 'Tab') return;
    const items = [...container.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!items.length) { ev.preventDefault(); return; }
    const first = items[0]; const last = items[items.length - 1];
    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
  };
  container.addEventListener('keydown', handler);
  return () => container.removeEventListener('keydown', handler);
}

/**
 * modal({ title, body, actions: [button...], size: sm|md|lg, dismissible, onClose, side: false })
 * Returns { el, body, close(result), closed: Promise }. Focus is trapped and returned to the trigger on close.
 */
export function modal({ title, body, actions = [], size = 'md', dismissible = true, onClose, side = false, description } = {}) {
  const trigger = document.activeElement;
  const titleId = uid('dlg');
  const bodyEl = h('div', { class: 'dialog-body' }, body);
  const dialog = h('div', { class: [side ? 'drawer' : 'dialog', side && size === 'lg' ? 'drawer-wide' : size === 'lg' ? 'dialog-lg' : size === 'sm' ? 'dialog-sm' : ''], role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, 'aria-describedby': description ? `${titleId}-d` : null },
    h('div', { class: 'dialog-head' }, h('div', {}, h('h2', { id: titleId }, title), description ? h('p', { id: `${titleId}-d`, class: 'muted mt-2' }, description) : null), dismissible ? iconButton({ icon: 'x', label: 'Close', variant: 'tertiary', onClick: () => api.close(undefined) }) : null),
    bodyEl,
    actions.length ? h('div', { class: 'dialog-foot' }, actions) : null);
  const scrim = h('div', { class: ['scrim', side ? 'scrim-end' : ''] }, dialog);
  let resolveClosed; const closed = new Promise((r) => { resolveClosed = r; });
  let released = null; let done = false;
  const api = {
    el: dialog, body: bodyEl, closed,
    close(result) {
      if (done) return; done = true; released?.(); scrim.remove(); openOverlays -= 1;
      if (openOverlays <= 0) { document.body.classList.remove('has-overlay'); const root = $('#g1-app'); root?.removeAttribute('aria-hidden'); }
      try { trigger?.focus?.(); } catch { /* trigger is gone */ }
      onClose?.(result); resolveClosed(result);
    },
  };
  if (dismissible) scrim.addEventListener('mousedown', (ev) => { if (ev.target === scrim) api.close(undefined); });
  released = trapFocus(dialog, () => { if (dismissible) api.close(undefined); });
  document.body.append(scrim); openOverlays += 1; document.body.classList.add('has-overlay');
  $('#g1-app')?.setAttribute('aria-hidden', 'true');
  const first = dialog.querySelector('[data-autofocus]') || dialog.querySelector(`.dialog-body ${FOCUSABLE}`) || dialog.querySelector(FOCUSABLE);
  setTimeout(() => (first || dialog).focus(), 20);
  return api;
}
export const drawer = (opts) => modal({ ...opts, side: true });

/**
 * confirmDialog: explains the consequence first, names the action, and can require a typed phrase for the most serious ones.
 * Resolves true only when the person confirms.
 */
export function confirmDialog({ title, consequence, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, typed, details } = {}) {
  return new Promise((resolve) => {
    let dlg;
    const confirmBtn = button({ label: confirmLabel, variant: danger ? 'danger' : 'primary', onClick: () => dlg.close(true) });
    let input = null;
    if (typed) { confirmBtn.setDisabled(true); input = h('input', { class: 'input', type: 'text', autocomplete: 'off', 'aria-label': `Type ${typed} to confirm`, onInput: () => confirmBtn.setDisabled(input.value.trim() !== typed) }); }
    dlg = modal({
      title, size: 'sm',
      body: h('div', { class: 'stack' }, h('p', {}, consequence), details || null, typed ? h('div', { class: 'field' }, h('label', { class: 'field-label' }, `To confirm, type ${typed}`), input) : null),
      actions: [button({ label: cancelLabel, variant: 'secondary', onClick: () => dlg.close(false), dataset: { autofocus: '1' } }), confirmBtn],
      onClose: (r) => resolve(r === true),
    });
  });
}
/** A short text prompt as a dialog (never window.prompt). Resolves the text, or null when cancelled. */
export function promptDialog({ title, label, hint, initial = '', multiline = false, required = true, confirmLabel = 'Save', minLength = 0, validate = null } = {}) {
  return new Promise((resolve) => {
    let dlg; const id = uid('p');
    const input = h(multiline ? 'textarea' : 'input', { class: multiline ? 'textarea' : 'input', id, value: initial, 'aria-describedby': `${id}-h` });
    const error = h('p', { class: 'field-error-text', role: 'alert', hidden: true });
    const ok = button({ label: confirmLabel, variant: 'primary', onClick: () => {
      const v = input.value.trim();
      if (required && !v) { error.textContent = `Enter ${String(label).toLowerCase()} to continue.`; error.hidden = false; input.focus(); return; }
      if (minLength && v.length < minLength) { error.textContent = `Write at least ${minLength} characters so the next person understands.`; error.hidden = false; input.focus(); return; }
      const problem = validate ? validate(v) : null;
      if (problem) { error.textContent = problem; error.hidden = false; input.focus(); return; }
      dlg.close(v);
    } });
    dlg = modal({ title, size: 'sm', body: h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, label), hint ? h('p', { class: 'field-hint', id: `${id}-h` }, hint) : null, input, error), actions: [button({ label: 'Cancel', onClick: () => dlg.close(null) }), ok], onClose: (r) => resolve(typeof r === 'string' ? r : null) });
  });
}

/** menu(anchorElement, [{ label, icon, onClick, danger, separator, disabled }]) opens a keyboard-operable popup under the anchor. */
export function menu(anchor, items, { onClose } = {}) {
  const rect = anchor.getBoundingClientRect();
  const el = h('div', { class: 'menu', role: 'menu' });
  const buttons = [];
  for (const item of items) {
    if (item.separator) { el.append(h('div', { class: 'menu-sep', role: 'separator' })); continue; }
    const b = h('button', { class: 'menu-item', type: 'button', role: 'menuitem', disabled: !!item.disabled }, item.icon ? icon(item.icon, { size: 18 }) : null, item.label);
    if (item.danger) b.style.color = 'var(--bad)';
    b.addEventListener('click', () => { close(); item.onClick?.(); });
    buttons.push(b); el.append(b);
  }
  document.body.append(el);
  const width = el.offsetWidth; const left = clamp(rect.left + window.scrollX, 8, window.innerWidth - width - 8);
  el.style.left = `${left}px`; el.style.top = `${rect.bottom + window.scrollY + 6}px`;
  const onDoc = (ev) => { if (!el.contains(ev.target) && ev.target !== anchor) close(); };
  const onKey = (ev) => {
    const idx = buttons.indexOf(document.activeElement);
    if (ev.key === 'Escape') { ev.preventDefault(); close(); anchor.focus?.(); }
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); buttons[(idx + 1) % buttons.length]?.focus(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); buttons[(idx - 1 + buttons.length) % buttons.length]?.focus(); }
    else if (ev.key === 'Tab') close();
  };
  function close() { el.remove(); document.removeEventListener('mousedown', onDoc, true); document.removeEventListener('keydown', onKey, true); onClose?.(); }
  setTimeout(() => document.addEventListener('mousedown', onDoc, true), 0);
  document.addEventListener('keydown', onKey, true);
  buttons[0]?.focus();
  return { close };
}

/** toast('Saved', { kind: ok|bad|warn, timeout, action: { label, onClick } }). Errors stay until dismissed. */
export function toast(message, { kind = 'ok', timeout, action } = {}) {
  const host = $('#g1-toasts') || document.body.appendChild(h('div', { class: 'toasts', id: 'g1-toasts', 'aria-live': 'polite' }));
  const ms = timeout ?? (kind === 'bad' ? 0 : 5000);
  const el = h('div', { class: ['toast', `toast-${kind}`], role: kind === 'bad' ? 'alert' : 'status' },
    h('div', { class: 'grow' }, message),
    action ? button({ label: action.label, variant: 'tertiary', size: 'sm', onClick: () => { action.onClick(); el.remove(); } }) : null,
    iconButton({ icon: 'x', label: 'Dismiss message', variant: 'tertiary', size: 'sm', onClick: () => el.remove() }));
  host.append(el);
  if (ms) setTimeout(() => el.remove(), ms);
  return { dismiss: () => el.remove() };
}
export function toastError(err) { const info = explainError(err); toast(`${info.title}. ${info.message}`, { kind: 'bad' }); }

let tipEl = null;
export function tooltip(target, text) {
  const show = () => { hide(); tipEl = h('div', { class: 'tooltip', role: 'tooltip' }, text); document.body.append(tipEl); const r = target.getBoundingClientRect(); tipEl.style.left = `${clamp(r.left + r.width / 2 - tipEl.offsetWidth / 2, 8, window.innerWidth - tipEl.offsetWidth - 8)}px`; tipEl.style.top = `${r.bottom + 8}px`; };
  const hide = () => { tipEl?.remove(); tipEl = null; };
  target.addEventListener('mouseenter', show); target.addEventListener('mouseleave', hide); target.addEventListener('focus', show); target.addEventListener('blur', hide);
  return target;
}

/* ───────────── countdown ───────────── */
/**
 * countdown(deadlineMs, { onTick(msLeft), onDone, marks: [ms...], onMark(ms), format }) -> element with stop().
 * Uses the clock of the device but the deadline is supplied by the server; callers re-sync by calling setDeadline().
 */
export function countdown(deadlineMs, { onTick, onDone, marks = [], onMark, format = fmt.mmss, class: cls = 'big-timer' } = {}) {
  const el = h('span', { class: cls, role: 'timer', 'aria-live': 'off' });
  const seen = new Set(); let deadline = deadlineMs; let done = false;
  const tick = () => {
    const left = deadline - Date.now();
    el.textContent = format(Math.max(0, left));
    el.dataset.level = left <= 60000 ? 'critical' : left <= 300000 ? 'low' : 'ok';
    for (const m of marks) if (left <= m && !seen.has(m)) { seen.add(m); onMark?.(m, left); }
    onTick?.(left);
    if (left <= 0 && !done) { done = true; clearInterval(timer); onDone?.(); }
  };
  const timer = setInterval(tick, 500); tick();
  el.stop = () => clearInterval(timer);
  el.setDeadline = (ms) => { deadline = ms; done = false; seen.clear(); tick(); };
  return el;
}

/* ───────────── segmented control, switch, search, pager ───────────── */
export function segmented({ options, value, onChange, label }) {
  const wrap = h('div', { class: 'segmented', role: 'group', 'aria-label': label });
  const paint = (v) => { for (const b of wrap.children) b.setAttribute('aria-pressed', String(b.dataset.value === String(v))); };
  for (const opt of options) {
    const o = typeof opt === 'string' ? { value: opt, label: fmt.words(opt) } : opt;
    wrap.append(h('button', { type: 'button', dataset: { value: o.value }, 'aria-pressed': 'false', onClick: () => { paint(o.value); onChange?.(o.value); } }, o.label));
  }
  paint(value);
  wrap.setValue = paint;
  return wrap;
}
export function switchControl({ label, checked = false, onChange, hint, disabled = false }) {
  const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked, disabled, onChange: () => onChange?.(input.checked) });
  return h('label', { class: 'switch' }, input, h('span', { class: 'switch-track', 'aria-hidden': 'true' }), h('span', {}, label, hint ? h('span', { class: 'field-hint' }, hint) : null));
}
export function searchBox({ placeholder = 'Search', value = '', onInput, label = 'Search', delay = 300 } = {}) {
  let timer = null;
  const input = h('input', { class: 'input', type: 'search', value, placeholder, 'aria-label': label, autocomplete: 'off', onInput: () => { clearTimeout(timer); timer = setTimeout(() => onInput?.(input.value.trim()), delay); } });
  const wrap = h('div', { class: 'search' }, icon('search', { size: 18 }), input);
  wrap.input = input;
  return wrap;
}
export function pager({ offset = 0, limit = 25, total = 0, hasMore, onPage }) {
  const from = total ? offset + 1 : 0; const to = Math.min(offset + limit, total || offset + limit);
  return h('nav', { class: 'cluster between', 'aria-label': 'Pages of results' },
    h('span', { class: 'small muted', role: 'status' }, total ? `Showing ${from}–${to} of ${fmt.number(total)}` : 'No results'),
    h('div', { class: 'cluster cluster-2' },
      button({ label: 'Previous', size: 'sm', icon: 'chevron-left', disabled: offset <= 0, onClick: () => onPage(Math.max(0, offset - limit)) }),
      button({ label: 'Next', size: 'sm', iconRight: 'chevron-right', disabled: hasMore === undefined ? offset + limit >= total : !hasMore, onClick: () => onPage(offset + limit) })));
}
export function breadcrumbs(items) {
  return h('nav', { 'aria-label': 'Breadcrumb' }, h('ol', { class: 'breadcrumbs' }, ...items.map((it, i) => h('li', { 'aria-current': i === items.length - 1 ? 'page' : null }, it.href && i < items.length - 1 ? h('a', { href: it.href }, it.label) : it.label))));
}

/** A line of text that explains where a figure came from and how fresh it is (stale data is never shown silently). */

/** Progress bar with a text label (never colour alone). tone: 'ok' | 'warn' | 'bad'. */
export function progress({ value = 0, max = 100, label, tone, thin = false } = {}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  const bar = h('span', {});
  bar.style.width = `${pct}%`;
  const track = h('div', { class: ['progress', tone === 'warn' ? 'progress-amber' : '', tone === 'bad' ? 'progress-bad' : '', thin ? 'progress-thin' : ''], role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(max), 'aria-valuenow': String(value), 'aria-label': label || 'Progress' }, bar);
  return h('div', { class: 'stack stack-2' }, label ? h('span', { class: 'small' }, label) : null, track);
}

export function freshness(fetchedAtMs, { maxAgeMs = 30000 } = {}) {
  const el = h('span', { class: 'small muted', role: 'status' });
  const paint = () => { const age = Date.now() - fetchedAtMs; el.textContent = age > maxAgeMs ? `Last updated ${fmt.relative(fetchedAtMs)}. This may be out of date.` : `Updated ${fmt.time(fetchedAtMs)}`; el.classList.toggle('warn-text', age > maxAgeMs); };
  paint();
  return el;
}

/** Remembers one UI choice for this browser only. */
export const remember = { get: (k, d) => local.get(`g1.ui.${k}`, d), set: (k, v) => local.set(`g1.ui.${k}`, v) };
export { ApiError };

/* ───────────── re-exports so pages need only one import ───────────── */
export * from './g1-forms.js';
export * from './g1-data.js';
export * from './g1-charts.js';
