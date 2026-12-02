// MEASUR Proctoring frontend, Batch G1: forms. One field model, plain-word validation, duplicate-submit protection, draft keeping.
import { h, uid, explainError, fmt, drafts, debounce, focusTo, isObject } from './g1-core.js';
import { icon } from './g1-icons.js';
import { button, banner, announce } from './g1-ui.js';

/** Turns ['a','b'] or [{value,label}] into [{value,label}]. */
export function normaliseOptions(options = []) {
  return options.map((o) => (isObject(o) ? { value: String(o.value), label: o.label ?? fmt.words(o.value), hint: o.hint, disabled: o.disabled } : { value: String(o), label: fmt.words(o) }));
}

const defaultMessage = (def, kind) => {
  const label = String(def.label || def.name).toLowerCase();
  const choose = def.type === 'select' || def.type === 'radio';
  if (kind === 'required') return def.requiredMessage || (def.type === 'checkbox' ? `Tick the box to continue: ${label}.` : choose ? `Choose ${label} so we know what you mean.` : `Enter ${label} to continue.`);
  if (kind === 'minLength') return `Write at least ${def.minLength} characters in ${label} so the next person understands.`;
  if (kind === 'maxLength') return `Shorten ${label} to ${def.maxLength} characters or fewer.`;
  if (kind === 'min') return `${fmt.words(label)} must be ${def.min} or more.`;
  if (kind === 'max') return `${fmt.words(label)} must be ${def.max} or less.`;
  if (kind === 'pattern') return def.patternMessage || `Check the format of ${label}.`;
  if (kind === 'number') return `${fmt.words(label)} must be a number.`;
  return 'Check this field.';
};

/** Returns an error message for one field value, or null. */
export function validateField(def, value, all = {}) {
  const empty = value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0) || (def.type === 'checkbox' && value === false);
  if (def.required && empty) return defaultMessage(def, 'required');
  if (empty) return null;
  if (def.type === 'number') {
    const n = Number(value);
    if (Number.isNaN(n)) return defaultMessage(def, 'number');
    if (def.min !== undefined && n < def.min) return defaultMessage(def, 'min');
    if (def.max !== undefined && n > def.max) return defaultMessage(def, 'max');
  }
  if (typeof value === 'string') {
    if (def.minLength && value.trim().length < def.minLength) return defaultMessage(def, 'minLength');
    if (def.maxLength && value.length > def.maxLength) return defaultMessage(def, 'maxLength');
    if (def.pattern && !new RegExp(def.pattern).test(value)) return defaultMessage(def, 'pattern');
  }
  if (def.validate) { const msg = def.validate(value, all); if (msg) return msg; }
  return null;
}

/**
 * field(def) builds one labelled control.
 * def: { name, label, type: text|textarea|number|email|password|select|checkbox|radio|date|datetime-local|time|list|file|hidden,
 *        required, hint, placeholder, options, rows, min, max, minLength, maxLength, pattern, validate(value, all), value, disabled, autocomplete, span, onChange, counter }
 * Returns { el, input, name, get(), set(v), setError(msg|null), validate(all), focus() }.
 */
export function field(def) {
  const id = uid(`f-${def.name}`);
  const hintId = `${id}-hint`; const errId = `${id}-err`;
  let input; let getValue; let setValue;
  const describedBy = () => [def.hint ? hintId : null, errorEl.hidden ? null : errId].filter(Boolean).join(' ') || null;
  const errorEl = h('p', { class: 'field-error-text', id: errId, hidden: true, role: 'alert' });
  const common = { id, name: def.name, disabled: !!def.disabled, 'aria-required': def.required ? 'true' : null };

  if (def.type === 'textarea') {
    input = h('textarea', { ...common, 'aria-label': def.label || def.name, class: 'textarea', rows: def.rows || 4, placeholder: def.placeholder, maxlength: def.maxLength || null });
    getValue = () => input.value; setValue = (v) => { input.value = v ?? ''; };
  } else if (def.type === 'select') {
    const opts = normaliseOptions(def.options);
    input = h('select', { ...common, 'aria-label': def.label || def.name, class: 'select' }, !def.required || def.placeholder ? h('option', { value: '' }, def.placeholder || (def.required ? 'Choose one' : 'Any')) : null, ...opts.map((o) => h('option', { value: o.value, disabled: !!o.disabled }, o.label)));
    getValue = () => input.value; setValue = (v) => { input.value = v === undefined || v === null ? '' : String(v); };
  } else if (def.type === 'checkbox') {
    input = h('input', { ...common, 'aria-label': def.label || def.name, type: 'checkbox' });
    getValue = () => input.checked; setValue = (v) => { input.checked = !!v; };
  } else if (def.type === 'radio') {
    const opts = normaliseOptions(def.options); const group = uid('r');
    const radios = opts.map((o) => h('input', { type: 'radio', 'aria-label': o.label, name: group, value: o.value, disabled: !!o.disabled }));
    input = h('div', { role: 'radiogroup', id, 'aria-labelledby': `${id}-label`, class: 'stack stack-2' }, ...opts.map((o, i) => h('label', { class: 'radio check-card' }, radios[i], h('span', {}, h('strong', {}, o.label), o.hint ? h('span', { class: 'field-hint' }, ` ${o.hint}`) : null))));
    getValue = () => radios.find((r) => r.checked)?.value ?? ''; setValue = (v) => { radios.forEach((r) => { r.checked = String(v) === r.value; }); };
    input.focus = () => (radios.find((r) => r.checked) || radios[0])?.focus();
    input.addEventListener('change', () => def.onChange?.(getValue()));
  } else if (def.type === 'list') {
    input = h('input', { ...common, 'aria-label': def.label || def.name, class: 'input', type: 'text', placeholder: def.placeholder || 'Separate items with commas', autocomplete: 'off' });
    getValue = () => input.value.split(',').map((s) => s.trim()).filter(Boolean); setValue = (v) => { input.value = Array.isArray(v) ? v.join(', ') : v ?? ''; };
  } else if (def.type === 'file') {
    input = h('input', { ...common, 'aria-label': def.label || def.name, class: 'input', type: 'file', accept: def.accept || null, multiple: !!def.multiple });
    getValue = () => (def.multiple ? [...input.files] : input.files[0] || null); setValue = () => {};
  } else if (def.type === 'hidden') {
    input = h('input', { type: 'hidden', name: def.name });
    getValue = () => input.value; setValue = (v) => { input.value = v ?? ''; };
  } else {
    input = h('input', { ...common, 'aria-label': def.label || def.name, class: 'input', type: def.type || 'text', placeholder: def.placeholder, min: def.min ?? null, max: def.max ?? null, maxlength: def.maxLength || null, autocomplete: def.autocomplete || 'off', inputmode: def.type === 'number' ? 'decimal' : null });
    getValue = () => { const v = input.value; if (def.type === 'number') return v === '' ? undefined : Number(v); return typeof v === 'string' ? v.trim() : v; }; setValue = (v) => { input.value = v === undefined || v === null ? '' : String(v); };
  }
  if (def.value !== undefined) setValue(def.value);
  if (def.type !== 'radio' && def.type !== 'hidden') { const d = describedBy(); if (d) input.setAttribute('aria-describedby', d); }

  const counter = def.counter || def.maxLength ? h('span', { class: 'small faint right', 'aria-hidden': 'true' }) : null;
  const paintCounter = () => { if (counter && def.maxLength) counter.textContent = `${String(getValue() || '').length}/${def.maxLength}`; };
  const wrap = h('div', { class: 'field' });
  const labelText = def.type === 'checkbox' ? null : h('label', { class: 'field-label', id: `${id}-label`, for: def.type === 'radio' ? null : id }, def.label, def.required ? null : h('span', { class: 'req' }, ' (optional)'));
  if (def.type === 'hidden') { wrap.append(input); wrap.hidden = true; }
  else if (def.type === 'checkbox') {
    wrap.append(h('label', { class: 'check', for: id }, input, h('span', {}, def.label, def.hint ? h('span', { class: 'field-hint' }, ` ${def.hint}`) : null)), errorEl);
  } else {
    wrap.append(...[labelText, def.hint ? h('p', { class: 'field-hint', id: hintId }, def.hint) : null, input, counter, errorEl].filter(Boolean));
  }
  if (def.span === 2) wrap.classList.add('span-2');

  const api = {
    el: wrap, input, name: def.name, def,
    get: getValue,
    set(v) { setValue(v); paintCounter(); },
    setError(msg) {
      wrap.classList.toggle('field-error', !!msg);
      errorEl.hidden = !msg; errorEl.replaceChildren(...(msg ? [icon('alert-circle', { size: 18 }), h('span', {}, msg)] : []));
      if (def.type !== 'radio') { if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); const d = describedBy(); if (d) input.setAttribute('aria-describedby', d); else input.removeAttribute('aria-describedby'); }
    },
    validate(all) { const msg = validateField(def, getValue(), all); api.setError(msg); return msg; },
    focus() { input.focus(); },
  };
  input.addEventListener('input', () => { paintCounter(); if (!errorEl.hidden) api.validate({}); def.onInput?.(getValue(), api); });
  input.addEventListener('change', () => def.onChange?.(getValue(), api));
  input.addEventListener('blur', () => { if (getValue() !== '' && getValue() !== undefined) { const msg = validateField(def, getValue(), {}); if (msg) api.setError(msg); } });
  paintCounter();
  return api;
}

/**
 * form({ fields, initial, submitLabel, cancelLabel, danger, onSubmit(values), onCancel, draftKey, columns: 1|2, success, extraActions })
 * Validates in plain words, shows a summary that links to each problem, disables the button while sending (no double submit),
 * maps server field errors back onto the fields, and keeps long text as a draft until it has been sent.
 */
export function form({ fields, initial = {}, submitLabel = 'Save', cancelLabel, danger = false, onSubmit, onCancel, draftKey, columns = 1, success, extraActions, hideSubmit = false } = {}) {
  const built = fields.map((def) => field({ ...def, value: initial[def.name] ?? def.value }));
  const byName = Object.fromEntries(built.map((f) => [f.name, f]));
  const summaryHost = h('div', { 'aria-live': 'polite' });
  const grid = h('div', { class: columns === 2 ? 'form-grid' : 'stack' }, built.map((f) => f.el));
  const submitBtn = hideSubmit ? null : button({ label: submitLabel, variant: danger ? 'danger' : 'primary', type: 'submit' });
  const statusEl = h('span', { class: 'small muted', role: 'status' });
  const el = h('form', { novalidate: true, class: 'stack' }, summaryHost, grid, h('div', { class: 'form-actions' }, submitBtn, cancelLabel ? button({ label: cancelLabel, onClick: () => onCancel?.() }) : null, extraActions || null, statusEl));

  const values = () => Object.fromEntries(built.map((f) => [f.name, f.get()]));
  const showSummary = (errors) => {
    const entries = Object.entries(errors);
    if (!entries.length) { summaryHost.replaceChildren(); return; }
    summaryHost.replaceChildren(h('div', { class: 'error-summary', role: 'alert', tabindex: '-1', id: uid('sum') }, h('strong', {}, entries.length === 1 ? 'There is one thing to fix' : `There are ${entries.length} things to fix`), h('ul', {}, ...entries.map(([name, msg]) => h('li', {}, h('a', { href: `#${byName[name]?.input?.id || ''}`, onClick: (ev) => { ev.preventDefault(); byName[name]?.focus(); } }, msg))))));
    focusTo(summaryHost.firstChild);
  };
  const setErrors = (map) => { for (const f of built) f.setError(map[f.name] || null); showSummary(Object.fromEntries(Object.entries(map).filter(([k]) => byName[k]))); };
  const validateAll = () => { const v = values(); const errs = {}; for (const f of built) { const m = f.validate(v); if (m) errs[f.name] = m; } showSummary(errs); if (Object.keys(errs).length) announce(`There ${Object.keys(errs).length === 1 ? 'is 1 thing' : `are ${Object.keys(errs).length} things`} to fix`, 'assertive'); return errs; };

  if (draftKey) {
    for (const f of built) {
      if (f.def.type === 'textarea' || f.def.type === 'text') {
        const key = `${draftKey}.${f.name}`; const saved = drafts.load(key, '');
        if (saved && !f.get()) { f.set(saved); statusEl.textContent = 'A saved draft was restored.'; }
        f.input.addEventListener('input', () => drafts.save(key, f.get()));
      }
    }
  }
  let busy = false;
  el.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (busy) return;
    const errs = validateAll();
    if (Object.keys(errs).length) return;
    busy = true; submitBtn?.setLoading(true, 'Sending…'); statusEl.textContent = '';
    try {
      const result = await onSubmit(values(), api);
      if (draftKey) for (const f of built) drafts.clear(`${draftKey}.${f.name}`);
      if (success) statusEl.textContent = success;
      return result;
    } catch (e) {
      const info = explainError(e);
      const serverFields = Array.isArray(e?.details?.fields) ? e.details.fields : [];
      const map = {};
      for (const sf of serverFields) { const name = typeof sf === 'string' ? sf : sf.path || sf.name || sf.field; const msg = typeof sf === 'object' ? sf.message : null; if (byName[name]) map[name] = msg || `Check ${byName[name].def.label.toLowerCase()}.`; }
      if (Object.keys(map).length) setErrors(map);
      summaryHost.prepend(banner({ kind: 'bad', title: info.title, body: info.message }));
      announce(info.title, 'assertive');
    } finally { busy = false; submitBtn?.setLoading(false); }
  });
  const api = {
    el, fields: byName, values, setErrors, validate: validateAll,
    setValues(v) { for (const [k, val] of Object.entries(v)) byName[k]?.set(val); },
    reset() { for (const f of built) { f.set(initial[f.name] ?? f.def.value ?? (f.def.type === 'checkbox' ? false : '')); f.setError(null); } summaryHost.replaceChildren(); statusEl.textContent = ''; },
    setBusy(v) { busy = v; submitBtn?.setLoading(v); },
    focusFirst() { built[0]?.focus(); },
  };
  return api;
}

/** A one-field-at-a-time helper for quick actions: builds a form inside a modal-sized card and returns the form. */
export function quickForm(def) { return form({ columns: 1, ...def }); }

/** A pick list rendered as large check cards (for criteria, reasons and similar), returns { el, get(), set() }. */
export function checkGroup({ name, label, options, value = [], hint, required = false }) {
  const opts = normaliseOptions(options); const boxes = opts.map((o) => h('input', { type: 'checkbox', 'aria-label': o.label, value: o.value, checked: value.includes(o.value) }));
  const legend = h('legend', { class: 'field-label' }, label, required ? null : h('span', { class: 'req' }, ' (optional)'));
  const err = h('p', { class: 'field-error-text', role: 'alert', hidden: true });
  const el = h('fieldset', { class: 'stack stack-2', style: { border: '0', padding: '0', margin: '0' } }, legend, hint ? h('p', { class: 'field-hint' }, hint) : null, ...opts.map((o, i) => h('label', { class: 'check check-card' }, boxes[i], h('span', {}, o.label, o.hint ? h('span', { class: 'field-hint' }, ` ${o.hint}`) : null))), err);
  return {
    el, name,
    get: () => boxes.filter((b) => b.checked).map((b) => b.value),
    set: (v) => boxes.forEach((b) => { b.checked = v.includes(b.value); }),
    validate() { const bad = required && !boxes.some((b) => b.checked); err.hidden = !bad; err.textContent = bad ? `Choose at least one ${label.toLowerCase()} so your reviewer knows what you mean.` : ''; return bad ? 'required' : null; },
  };
}

/** Debounced autosave status for long-running text: returns { touch(), status } so pages can show Saved at 08:45. */
export function autosave(saveFn, { delay = 800 } = {}) {
  const status = h('span', { class: 'save-state', role: 'status' });
  const run = debounce(async () => {
    status.textContent = 'Saving…';
    try { await saveFn(); status.textContent = `Saved at ${fmt.time(Date.now())}`; } catch (e) { status.textContent = explainError(e).retryable ? 'Could not save yet. Keep working; it will try again when you type.' : explainError(e).message; }
  }, delay);
  return { touch: run, status, flush: () => run.flush() };
}
