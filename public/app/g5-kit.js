// MEASUR Proctoring frontend, Batch G5: shared pieces for the administrator and operations screens that replace the
// generated G1 pages. Step-up sign-in that does not end the session, dialogs that carry a real form, one way to load and
// refresh a list, and the plain wording the screens share. No inline style or script (the CSP forbids both).
import { h, api, fmt, mount, poll, explainError } from './g1-core.js';
import {
  chip,
  button,
  modal,
  banner,
  toast,
  toastError,
  confirmDialog,
  viewState,
  announce,
  form,
  icon,
  copyButton,
} from './g1-ui.js';

export const B6 = '/v1/admin/b6';
export const B7 = '/v1/admin/b7';
export const B8A = '/v1/b8/admin';
export const ADMIN = ['admin'];

/* ───────────── time and identity ───────────── */
/** "3 minutes ago" with the exact time on hover and for screen readers. */
export function when(value, { future = false } = {}) {
  if (!value) return h('span', { class: 'faint' }, '—');
  const exact = fmt.dateTime(value);
  return h('time', { datetime: new Date(value).toISOString?.() || String(value), title: exact }, future ? fmt.relative(value) : fmt.relative(value));
}

/** Both the friendly relative time and the exact one, for audit-style tables. */
export function whenBoth(value) {
  if (!value) return h('span', { class: 'faint' }, '—');
  return h('div', { class: 'g5-when' }, h('span', {}, fmt.dateTime(value)), h('span', { class: 'small faint' }, fmt.relative(value)));
}

/** A shortened id that shows in full on hover and can be copied. */
export function refCell(id, { label = 'Copy id' } = {}) {
  if (!id) return h('span', { class: 'faint' }, '—');
  return h('span', { class: 'g5-ref' }, h('code', { title: String(id) }, fmt.shortId(id)), copyButton(String(id), { label }));
}

/** Who did something. Names are not stored here, only the reference the audit log holds. */
export function personCell(ref) {
  if (!ref) return h('span', { class: 'faint' }, '—');
  return h('span', { class: 'g5-person' }, icon('user', { size: 16 }), h('code', { title: String(ref) }, fmt.shortId(ref)));
}

export const yesNo = (v) => (v ? 'Yes' : 'No');

/** Minutes left until a time, or null when it has passed. */
export function minutesLeft(iso, now = Date.now()) {
  if (!iso) return null;
  const ms = Date.parse(iso) - now;
  return Number.isNaN(ms) || ms <= 0 ? null : Math.ceil(ms / 60000);
}

/* ───────────── step-up sign-in ───────────── */
/**
 * Some actions need a recently confirmed second factor. The server answers 401 step_up_required for them. The shared request
 * layer treats any 401 as an expired session, so every call made through here is quiet and the answer is handled in place:
 * ask for the six digit code, record the step-up for that action, then run the action once more.
 */
export async function withStepUp(action, run) {
  try {
    return await run();
  } catch (e) {
    if (e?.code !== 'step_up_required') throw e;
    const needed = e.details?.action || action;
    const ok = await askStepUp(needed);
    if (!ok) throw Object.assign(new Error('Cancelled'), { cancelled: true });
    return run();
  }
}

function askStepUp(action) {
  return new Promise((resolve) => {
    let dlg;
    const f = form({
      fields: [
        {
          name: 'code',
          label: 'Six digit code from your authenticator',
          type: 'text',
          required: true,
          pattern: '^\\d{6}$',
          patternMessage: 'The code is six digits.',
          autocomplete: 'one-time-code',
          hint: 'This confirms it is really you. It stays valid for ten minutes for this kind of action.',
        },
      ],
      submitLabel: 'Confirm it is me',
      cancelLabel: 'Cancel',
      onCancel: () => dlg.close(false),
      onSubmit: async (v) => {
        await api.post(`${B6}/step-up`, { action, code: v.code }, { quiet: true });
        dlg.close(true);
      },
    });
    dlg = modal({
      title: 'Confirm your identity',
      size: 'sm',
      description: 'This action needs a fresh check.',
      body: f.el,
      onClose: (r) => resolve(r === true),
    });
  });
}

/** Runs a write through step-up handling, shows a toast, and reports a failure in words. Resolves the result or undefined. */
export async function perform(action, run, { success, reload } = {}) {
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
    toastError(e);
    return undefined;
  }
}

/* ───────────── dialogs that carry a form ───────────── */
/**
 * dialogForm({ title, description, fields, initial, submitLabel, danger, size, intro, onSubmit(values) })
 * Opens a dialog with a real form. Resolves the value onSubmit returned, or undefined when the person cancelled.
 */
export function dialogForm({ title, description, fields, initial = {}, submitLabel = 'Save', danger = false, size = 'md', intro, columns = 1, onSubmit }) {
  return new Promise((resolve) => {
    let dlg;
    let outcome;
    const f = form({
      fields,
      initial,
      columns,
      submitLabel,
      danger,
      cancelLabel: 'Cancel',
      onCancel: () => dlg.close(undefined),
      onSubmit: async (v, api2) => {
        outcome = await onSubmit(v, api2);
        dlg.close(outcome ?? true);
      },
    });
    dlg = modal({
      title,
      description,
      size,
      body: h('div', { class: 'stack' }, intro || null, f.el),
      onClose: (r) => resolve(r),
    });
  });
}

/** A short reason, asked for in a dialog. Resolves the text or null. */
export function askReason({ title, label = 'Why', hint, minLength = 10, confirmLabel = 'Continue', danger = false, consequence }) {
  return dialogForm({
    title,
    submitLabel: confirmLabel,
    danger,
    size: 'sm',
    intro: consequence ? h('p', {}, consequence) : null,
    fields: [{ name: 'reason', label, type: 'textarea', rows: 3, required: true, minLength, hint }],
    onSubmit: async (v) => v.reason,
  }).then((r) => (r === undefined || r === true ? null : r));
}

export const confirmThen = async (opts, fn) => {
  if (!(await confirmDialog(opts))) return undefined;
  return fn();
};

/* ───────────── loading and refreshing ───────────── */
/**
 * loadInto(host, ctx, { load, render, every, empty })
 * Loads into a host element with a skeleton, an error state with retry, and optional quiet refresh. Returns { reload }.
 */
export function loadInto(host, ctx, { load, render, every, isEmpty, emptyState, lines = 3 }) {
  const view = withLoading(
    host,
    () => load(),
    (data, helpers) => render(data, helpers),
    { signal: ctx.signal, isEmpty, emptyState, skeletonLines: lines },
  );
  if (every) poll(() => view.reload(), every, { signal: ctx.signal, immediate: false });
  return view;
}

/* ───────────── wording ───────────── */
export const PERMISSION_WORDS = {
  'evidence.view': 'See evidence',
  'session.view': 'See live sessions',
  'incident.manage': 'Manage incidents',
  'policy.view': 'See policies',
  'live.board.view': 'See the live board',
  'security.manage': 'Manage security',
  'release.manage': 'Manage releases',
  'recovery.manage': 'Manage recovery',
  'notices.manage': 'Manage notices',
  'risk.manage': 'Manage risks',
  'datasets.manage': 'Manage training data',
  'models.manage': 'Manage AI models',
  'backup.access': 'Approve backup access',
  'ops.manage': 'Run operations',
};
export const permissionWords = (p) => PERMISSION_WORDS[p] || fmt.words(p);

/** Status → chip colour. One table so the same word always has the same colour on every screen. */
const TONE = {
  active: 'ok',
  approved: 'ok',
  released: 'ok',
  published: 'ok',
  completed: 'ok',
  passed: 'ok',
  pass: 'ok',
  healthy: 'ok',
  ok: 'ok',
  verified: 'ok',
  resolved: 'ok',
  closed: 'ok',
  mitigating: 'info',
  scheduled: 'info',
  draft: 'info',
  staged: 'info',
  info: 'info',
  requested: 'warn',
  open: 'warn',
  quarantined: 'warn',
  pending: 'warn',
  degraded: 'warn',
  warning: 'warn',
  accepted: 'warn',
  overdue: 'warn',
  denied: 'bad',
  rejected: 'bad',
  failed: 'bad',
  fail: 'bad',
  outage: 'bad',
  critical: 'bad',
  revoked: 'bad',
  killed: 'bad',
  ended: 'neutral',
  expired: 'neutral',
  retired: 'neutral',
  withdrawn: 'neutral',
  cancelled: 'neutral',
  dismissed: 'neutral',
};
export const toneOf = (value) => TONE[String(value || '').toLowerCase()] || 'neutral';
export const statusPill = (value, text) => chip(toneOf(value), text || fmt.words(value));

/** A small bar of figures above a list. */
export function figures(items) {
  return h(
    'dl',
    { class: 'g5-figures' },
    items.map((it) =>
      h('div', { class: ['g5-figure', it.tone ? `g5-figure-${it.tone}` : ''] }, h('dt', {}, it.label), h('dd', {}, it.value), it.hint ? h('dd', { class: 'small muted' }, it.hint) : null),
    ),
  );
}

/** A labelled group of buttons that sits on a row. */
export function rowActions(...buttons) {
  return h('div', { class: 'g5-row-actions' }, buttons.filter(Boolean));
}

/** A page-level note that explains what a screen is for in one or two sentences. */
export function whatThisIs(text, { kind = 'info', title } = {}) {
  return banner({ kind, title, body: text, live: false });
}

/** The house name for the loading wrapper, as G3 uses it. */
export const withLoading = viewState;

export { announce, h, api, fmt, mount, poll, explainError, button, chip, banner, toast, toastError, confirmDialog, icon, form };
