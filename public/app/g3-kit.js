// MEASUR Proctoring frontend, Batch G3: shared pieces for the invigilator and supervisor desk.
// Preferences that follow the person, the new-red-tile cue, dialogs that ask for a reason, keyboard movement across a grid
// of tiles, and the small bits of wording every G3 page uses. No inline style or script (the CSP forbids both).
import { h, api, fmt, createStore, local, bus, poll, mount } from './g1-core.js';
import {
  chip,
  button,
  modal,
  banner,
  toast,
  toastError,
  icon,
  segmented,
  tag,
  viewState,
  announce,
} from './g1-ui.js';

export const D = '/v1/g3/desk';
export const SUP = '/v1/g3/sup';
export const sessionHref = (sid) => `#/desk/session/${sid}`;

/* ───────────── plain words ───────────── */
export const BAND_WORDS = {
  critical: 'Needs you now',
  attention: 'Worth a look',
  normal: 'Going well',
};
export const BAND_KIND = { critical: 'bad', attention: 'warn', normal: 'ok' };
export const SEVERITY_KIND = {
  critical: 'bad',
  high: 'bad',
  medium: 'warn',
  low: 'info',
  info: 'neutral',
};
export const CONNECTION_WORDS = {
  ok: 'Connected',
  trouble: 'A feed is lost',
  lost: 'Connection lost',
};
export const CONNECTION_KIND = { ok: 'ok', trouble: 'warn', lost: 'bad' };
export const STATE_WORDS = {
  waiting: 'Waiting room',
  admitted: 'Let in',
  active: 'Sitting',
  paused: 'Paused',
  locked: 'Locked',
  disconnected: 'Disconnected',
  submitted: 'Submitted',
  closed: 'Closed',
  terminated: 'Ended',
  abandoned: 'Left',
};

export const bandChip = (band) =>
  chip(BAND_KIND[band] || 'neutral', BAND_WORDS[band] || fmt.words(band));
export const connectionChip = (c) =>
  chip(CONNECTION_KIND[c] || 'neutral', CONNECTION_WORDS[c] || fmt.words(c));
export const severityChip = (s) => chip(SEVERITY_KIND[s] || 'neutral', fmt.words(s || 'info'));
export const stateWord = (s) => STATE_WORDS[s] || fmt.words(s);

/** "3 minutes ago" for a timestamp, or an em dash. */
export const ago = (v) => (v ? fmt.relative(v) : '—');
/** Minutes as words that read aloud well: "1 h 05 min". */
export const minutesWords = (m) =>
  m === null || m === undefined ? '—' : fmt.duration(Number(m) * 60000);
export const plural = (n, one, many) =>
  `${fmt.number(n)} ${Number(n) === 1 ? one : many || `${one}s`}`;

/* ───────────── desk preferences that follow the person ───────────── */
export const deskPrefs = createStore({
  loaded: false,
  density: 'comfortable',
  sound: false,
  flash: true,
  sort: { key: 'priority', dir: 'asc' },
  defaultView: null,
});

export function applyDensity(density = deskPrefs.get('density')) {
  document.documentElement.dataset.deskDensity = density;
}

export async function loadDeskPrefs({ signal, force = false } = {}) {
  if (deskPrefs.get('loaded') && !force) return deskPrefs.snapshot();
  try {
    const p = await api.get(`${D}/prefs`, { signal, quiet: true });
    deskPrefs.set('density', p.density);
    deskPrefs.set('sound', !!p.sound);
    deskPrefs.set('flash', !!p.flash);
    deskPrefs.set('sort', p.sort);
    deskPrefs.set('defaultView', p.defaultView);
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    // Offline or not allowed: fall back to what this browser last used so the board is not blank.
    const keep = local.get('g3.prefs', null);
    if (keep) for (const [k, v] of Object.entries(keep)) deskPrefs.set(k, v);
  }
  deskPrefs.set('loaded', true);
  applyDensity();
  return deskPrefs.snapshot();
}

export async function saveDeskPrefs(patch) {
  const body = {};
  if (patch.density !== undefined) body.density = patch.density;
  if (patch.sound !== undefined) body.sound = patch.sound;
  if (patch.flash !== undefined) body.flash = patch.flash;
  if (patch.sort !== undefined) body.sort = patch.sort;
  if (patch.defaultView !== undefined) body.defaultView = patch.defaultView;
  for (const [k, v] of Object.entries(patch)) deskPrefs.set(k, v);
  local.set('g3.prefs', {
    density: deskPrefs.get('density'),
    sound: deskPrefs.get('sound'),
    flash: deskPrefs.get('flash'),
    sort: deskPrefs.get('sort'),
  });
  applyDensity();
  try {
    await api.put(`${D}/prefs`, body);
  } catch (e) {
    toastError(e);
  }
}

/* ───────────── sound and flash ───────────── */
let audio = null;
/** Two short soft tones. Browsers only allow sound after the person has touched the page, so a refusal is silent and reported. */
export async function playCue() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') await audio.resume();
    const now = audio.currentTime;
    [660, 880].forEach((freq, i) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + i * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.22 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.22 + 0.2);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(now + i * 0.22);
      osc.stop(now + i * 0.22 + 0.22);
    });
    return audio.state === 'running';
  } catch {
    return false;
  }
}

/** A brief visible pulse on the page edge. Disabled when the person asked for reduced motion. */
export function flashScreen() {
  if (document.documentElement.dataset.motion === 'reduce') return;
  const el = h('div', { class: 'g3-flash', 'aria-hidden': 'true' });
  document.body.append(el);
  setTimeout(() => el.remove(), 1200);
}

/* ───────────── dialogs ───────────── */
/**
 * Asks for one of a list of reasons and a note. Resolves { reason, note } or null when cancelled.
 * reasons: [{ value, label }]; noteRequiredFor: values whose note is mandatory; minNote: length when required.
 */
export function reasonDialog({
  title,
  intro,
  reasons = [],
  reasonLabel = 'Reason',
  noteLabel = 'Add a few words',
  noteHint,
  noteRequiredFor = [],
  minNote = 10,
  confirmLabel = 'Confirm',
  danger = false,
  requireReason = true,
  details = null,
  initialReason = '',
} = {}) {
  return new Promise((resolve) => {
    let dlg;
    let chosen = initialReason || (reasons.length === 1 ? reasons[0].value : '');
    const error = h('p', { class: 'field-error-text', role: 'alert', hidden: true });
    const note = h('textarea', {
      class: 'textarea',
      rows: 3,
      'aria-label': noteLabel,
      maxlength: 400,
    });
    const noteField = h(
      'div',
      { class: 'field' },
      h('label', { class: 'field-label' }, noteLabel),
      noteHint ? h('p', { class: 'field-hint' }, noteHint) : null,
      note,
    );
    const radios = reasons.map((r) => {
      const input = h('input', {
        type: 'radio',
        'aria-label': r.label,
        name: 'reason',
        value: r.value,
        checked: chosen === r.value,
        onChange: () => {
          chosen = r.value;
          error.hidden = true;
        },
      });
      return h(
        'label',
        { class: 'radio check-card' },
        input,
        h(
          'span',
          {},
          h('strong', {}, r.label),
          r.hint ? h('span', { class: 'field-hint' }, r.hint) : null,
        ),
      );
    });
    const ok = button({
      label: confirmLabel,
      variant: danger ? 'danger' : 'primary',
      onClick: () => {
        const text = note.value.trim();
        if (reasons.length && requireReason && !chosen) {
          error.textContent = 'Choose a reason to continue.';
          error.hidden = false;
          return;
        }
        if (noteRequiredFor.includes(chosen) && text.length < minNote) {
          error.textContent = `Write at least ${minNote} characters so the next person understands.`;
          error.hidden = false;
          note.focus();
          return;
        }
        dlg.close({ reason: chosen || null, note: text });
      },
    });
    dlg = modal({
      title,
      size: 'sm',
      body: h(
        'div',
        { class: 'stack' },
        intro ? h('p', {}, intro) : null,
        details,
        reasons.length
          ? h(
              'div',
              { class: 'field', role: 'radiogroup', 'aria-label': reasonLabel },
              h('span', { class: 'field-label' }, reasonLabel),
              h('div', { class: 'stack stack-2' }, radios),
            )
          : null,
        noteField,
        error,
      ),
      actions: [
        button({ label: 'Cancel', onClick: () => dlg.close(null), dataset: { autofocus: '1' } }),
        ok,
      ],
      onClose: (r) => resolve(r || null),
    });
  });
}

/** Shows what will happen to a number of people and asks the person to type that number. Resolves true when it matches. */
export function countConfirm({
  title,
  consequence,
  count,
  noun = 'candidates',
  confirmLabel = 'Confirm',
  danger = false,
  list = null,
}) {
  return new Promise((resolve) => {
    let dlg;
    const input = h('input', {
      class: 'input g3-count-input',
      type: 'text',
      inputmode: 'numeric',
      autocomplete: 'off',
      'aria-label': `Type ${count} to confirm`,
    });
    const ok = button({
      label: confirmLabel,
      variant: danger ? 'danger' : 'primary',
      disabled: true,
      onClick: () => dlg.close(true),
    });
    input.addEventListener('input', () => ok.setDisabled(input.value.trim() !== String(count)));
    dlg = modal({
      title,
      size: 'sm',
      body: h(
        'div',
        { class: 'stack' },
        h('p', {}, consequence),
        list,
        h(
          'div',
          { class: 'field' },
          h(
            'label',
            { class: 'field-label' },
            `This affects ${plural(count, noun.replace(/s$/, ''), noun)}. Type ${count} to confirm.`,
          ),
          input,
        ),
      ),
      actions: [
        button({ label: 'Cancel', onClick: () => dlg.close(false), dataset: { autofocus: '1' } }),
        ok,
      ],
      onClose: (r) => resolve(r === true),
    });
  });
}

/* ───────────── keyboard movement across tiles ───────────── */
/**
 * Arrow keys move focus between tiles in a grid, Home and End jump to the first and last, and Enter opens the focused tile.
 * Works with whatever the browser laid out: it asks each tile where it is and picks the nearest one in the direction pressed.
 */
export function gridKeys(container, selector = '[data-tile]') {
  const tiles = () =>
    [...container.querySelectorAll(selector)].filter((t) => t.offsetParent !== null);
  const onKey = (ev) => {
    if (ev.target.closest('input, textarea, select') || ev.altKey || ev.ctrlKey || ev.metaKey)
      return;
    const list = tiles();
    if (!list.length) return;
    const current = list.indexOf(ev.target.closest(selector));
    const move = (to) => {
      ev.preventDefault();
      list[Math.max(0, Math.min(list.length - 1, to))].focus();
    };
    if (ev.key === 'Home') return move(0);
    if (ev.key === 'End') return move(list.length - 1);
    if (current < 0) {
      if (['ArrowRight', 'ArrowDown', 'j'].includes(ev.key)) move(0);
      return;
    }
    if (ev.key === 'ArrowRight' || ev.key === 'j') return move(current + 1);
    if (ev.key === 'ArrowLeft' || ev.key === 'k') return move(current - 1);
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    const here = list[current].getBoundingClientRect();
    const dir = ev.key === 'ArrowDown' ? 1 : -1;
    let best = -1;
    let bestScore = Infinity;
    list.forEach((t, i) => {
      if (i === current) return;
      const r = t.getBoundingClientRect();
      const dy = (r.top - here.top) * dir;
      if (dy <= 4) return;
      const score = dy * 4 + Math.abs(r.left - here.left);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    if (best >= 0) move(best);
  };
  container.addEventListener('keydown', onKey);
  return () => container.removeEventListener('keydown', onKey);
}

/* ───────────── exam picker ───────────── */
/** A select of exams this person can open, remembering the last one used. Returns { el, value(), ready }. */
export function examPicker({
  value = null,
  onChange,
  signal,
  label = 'Exam',
  allowAny = false,
} = {}) {
  const select = h('select', { class: 'select', 'aria-label': label });
  const el = h(
    'div',
    { class: 'field g3-exam-picker' },
    h('label', { class: 'sr-only' }, label),
    select,
  );
  let current = value || local.get('g3.lastExam', null);
  const ready = api
    .get(`${D}/exams`, { signal, quiet: true })
    .then((d) => {
      const items = d.items || [];
      select.replaceChildren(
        ...(allowAny ? [h('option', { value: '' }, 'All exams')] : []),
        ...items.map((e) =>
          h('option', { value: e.examId }, `${e.title}${e.today ? ' (today)' : ''}`),
        ),
      );
      if (!items.length) {
        select.replaceChildren(h('option', { value: '' }, 'No exams found'));
        return items;
      }
      if (!current || (!items.some((e) => e.examId === current) && !allowAny))
        current = (items.find((e) => e.today) || items[0]).examId;
      select.value = current || '';
      return items;
    })
    .catch(() => []);
  select.addEventListener('change', () => {
    current = select.value;
    if (current) local.set('g3.lastExam', current);
    onChange?.(current);
  });
  return {
    el,
    ready,
    value: () => select.value || null,
    set: (v) => {
      select.value = v;
      current = v;
    },
  };
}

/* ───────────── small builders ───────────── */
export const lines = (...parts) => h('div', { class: 'stack stack-2' }, ...parts);
export const muted = (text) => h('p', { class: 'small muted' }, text);
export const note = (kind, title, body, actions) => banner({ kind, title, body, actions });

/** A two-column list of label and value that never uses colour alone. */
export function facts(entries) {
  return h(
    'dl',
    { class: 'g3-facts' },
    entries.filter(Boolean).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v ?? '—')]),
  );
}

/** A row of coloured states with words, for a list of checks (ok, waiting, problem, info). */
export function checkList(checks) {
  const mark = {
    ok: ['ok', 'check-circle', 'Done'],
    waiting: ['warn', 'clock', 'Waiting'],
    problem: ['bad', 'alert-circle', 'Problem'],
    info: ['neutral', 'info', 'Not needed'],
  };
  return h(
    'ul',
    { class: 'g3-checks' },
    checks.map((c) => {
      const [kind, ic, word] = mark[c.state] || mark.info;
      return h(
        'li',
        { class: ['g3-check', `g3-check-${kind}`] },
        h('span', { class: 'g3-check-icon' }, icon(ic, { size: 20 })),
        h(
          'div',
          {},
          h('strong', {}, c.label),
          h('span', { class: 'sr-only' }, `: ${word}. `),
          h('p', { class: 'small' }, c.detail),
        ),
      );
    }),
  );
}

/**
 * Loads something and shows a skeleton while waiting, a calm "taking longer" note when slow and a Try again button on failure.
 * Every G3 page loads its data through this one wrapper, so the waiting behaviour is the same everywhere.
 */
export function withLoading(host, loader, render, opts) {
  return viewState(host, loader, render, opts);
}

/** Re-runs a loader on an interval and on a "refresh" event, stopping with the page. */
export function every(ms, fn, signal) {
  return poll(fn, ms, { signal, immediate: false });
}

export { h, api, fmt, mount, toast, toastError, tag, segmented, bus, announce };
