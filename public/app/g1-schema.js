// MEASUR Proctoring frontend, Batch G1: forms described by the server. The backend publishes the field list for each form
// (GET /v1/b8/ui/forms/:form), so limits and options come from one place and the screen can never drift from the rules.
import { h, api, mount, fmt, uid } from './g1-core.js';
import { form, viewState, skeleton } from './g1-ui.js';

const cache = new Map();

export async function fetchSchema(name) {
  if (!cache.has(name)) cache.set(name, api.get(`/v1/b8/ui/forms/${encodeURIComponent(name)}`, { cacheMs: 600000 }));
  return cache.get(name);
}

/** Converts a server field description into a field() definition. `overrides` can change any one field by name. */
export function fieldFromSchema(f, overrides = {}) {
  const o = overrides[f.name] || {};
  const base = { name: f.name, label: o.label || f.label || fmt.words(f.name), required: o.required ?? true };
  if (f.type === 'enum') return { ...base, type: o.type || 'select', options: (f.values || []).map((v) => ({ value: v, label: (o.optionLabels || {})[v] || fmt.words(v) })), ...o };
  if (f.type === 'number' || f.type === 'integer') return { ...base, type: 'number', min: f.min, max: f.max, ...o };
  if (f.type === 'boolean') return { ...base, type: 'checkbox', required: false, ...o };
  const long = (f.max || 0) > 200;
  return { ...base, type: long ? 'textarea' : 'text', minLength: f.min, maxLength: f.max, rows: long ? 6 : undefined, ...o };
}

/**
 * schemaForm('support_request', { submitLabel, onSubmit(values), overrides, extraFields, draftKey, initial, header })
 * Returns a container that shows a skeleton, then the form. The container has .form once ready.
 */
export function schemaForm(name, { submitLabel = 'Send', onSubmit, overrides = {}, extraFields = [], draftKey, initial = {}, cancelLabel, onCancel, danger = false, hint } = {}) {
  const host = h('div', {});
  const holder = { form: null };
  viewState(host, () => fetchSchema(name), (schema) => {
    const fields = [...schema.fields.map((f) => fieldFromSchema(f, overrides)), ...extraFields];
    const f = form({ fields, initial, submitLabel, onSubmit, draftKey: draftKey || `form.${name}.${uid('d')}`.slice(0, 40), cancelLabel, onCancel, danger });
    holder.form = f;
    return h('div', { class: 'stack' }, hint ? h('p', { class: 'muted' }, hint) : null, f.el);
  }, { skeletonLines: 3 });
  Object.defineProperty(host, 'form', { get: () => holder.form });
  return host;
}

/** One-time token so a double click or a retry after a bad connection cannot send the same thing twice (UX-010). */
export async function submitToken() {
  try { const r = await api.post('/v1/b8/ui/submit-token', {}, { quiet: true, retry: 0 }); return r.submitToken || r.token || null; } catch { return null; }
}
