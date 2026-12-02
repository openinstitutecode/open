// MEASUR Proctoring frontend, Batch G1: reading comfort for everyone. Spacing, underlined links, a reading ruler that follows the
// pointer or the keyboard focus, and a calm mode that stops motion and hides decoration. Choices stay on this device and apply on every page.
import { h, route, local, bus, auth } from './g1-core.js';
import { pageHead, card, banner, button, switchControl, segmented, toast } from './g1-ui.js';

const ALL = ['candidate', 'invigilator', 'supervisor', 'reviewer', 'exam_officer', 'support', 'registrar', 'admin'];
const KEY = 'g1.reading';
const DEFAULTS = { spacing: 'normal', links: false, ruler: false, calm: false, wide: false, cursor: false };

export const readingPrefs = () => ({ ...DEFAULTS, ...(local.get(KEY, {}) || {}) });

let ruler = null;
let moveHandler = null; let focusHandler = null;

function placeRuler(y) {
  if (!ruler) return;
  ruler.style.top = `${Math.max(0, y - 20)}px`;
}

function setRuler(on) {
  if (on && !ruler) {
    ruler = h('div', { class: 'reading-ruler', 'aria-hidden': 'true' });
    document.body.append(ruler);
    moveHandler = (e) => placeRuler(e.clientY);
    focusHandler = (e) => { const r = e.target?.getBoundingClientRect?.(); if (r) placeRuler(r.top + r.height / 2); };
    addEventListener('pointermove', moveHandler, { passive: true });
    addEventListener('focusin', focusHandler);
    placeRuler(innerHeight / 3);
  } else if (!on && ruler) {
    removeEventListener('pointermove', moveHandler);
    removeEventListener('focusin', focusHandler);
    ruler.remove(); ruler = null;
  }
}

/** Applies the saved choices to the page. Safe to call many times. */
export function applyReading() {
  const p = readingPrefs();
  const root = document.documentElement;
  root.dataset.spacing = p.spacing;
  root.classList.toggle('read-links', !!p.links);
  root.classList.toggle('read-calm', !!p.calm);
  root.classList.toggle('read-wide', !!p.wide);
  root.classList.toggle('read-cursor', !!p.cursor);
  setRuler(!!p.ruler);
}

function save(patch) {
  local.set(KEY, { ...readingPrefs(), ...patch });
  applyReading();
  bus.emit('reading', readingPrefs());
}

applyReading();

/* ───── FE-SET-005 reading comfort ───── */
route('/settings/reading', {
  title: 'Reading comfort', roles: ALL, code: 'FE-SET-005',
  nav: { group: 'Account', label: 'Reading comfort', icon: 'eye', order: 90 },
  render() {
    const p = readingPrefs();
    const sample = h('div', { class: 'card card-pad stack stack-2 reading-sample' },
      h('h3', {}, 'A short sample'),
      h('p', {}, 'Your exam is open from 09:00. Sign in ten minutes early, check your camera and microphone, and keep your photo ID ready. If anything goes wrong, press “I have a problem” and stay on the page.'),
      h('p', {}, 'Read more in the ', h('a', { href: '#/faq' }, 'questions and answers'), '.'));
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Reading comfort', lede: 'Make pages easier on your eyes. Changes apply straight away, on every page.', actions: [button({ label: 'Back to normal', variant: 'ghost', onClick: () => { save({ ...DEFAULTS }); toast('Back to normal.'); location.reload(); } })] }),
      sample,
      card({ title: 'Spacing', body: segmented({ label: 'Spacing between lines and letters', value: p.spacing, options: [{ value: 'normal', label: 'Normal' }, { value: 'roomy', label: 'Roomy' }, { value: 'extra', label: 'Extra roomy' }], onChange: (v) => save({ spacing: v }) }) }),
      card({ title: 'Choices', body: h('div', { class: 'stack stack-3' },
        switchControl({ label: 'Underline every link', hint: 'Links no longer rely on colour alone.', checked: p.links, onChange: (v) => save({ links: v }) }),
        switchControl({ label: 'Reading ruler', hint: 'A band follows your pointer or keyboard focus to keep your place.', checked: p.ruler, onChange: (v) => save({ ruler: v }) }),
        switchControl({ label: 'Calm mode', hint: 'No movement, no shadows, no decoration.', checked: p.calm, onChange: (v) => save({ calm: v }) }),
        switchControl({ label: 'Narrow column', hint: 'Shorter lines are easier to follow.', checked: p.wide, onChange: (v) => save({ wide: v }) }),
        switchControl({ label: 'Larger pointer', hint: 'Easier to find on the screen.', checked: p.cursor, onChange: (v) => save({ cursor: v }) })) }),
      banner({ kind: 'info', title: 'Text size, theme and language', body: h('span', {}, 'Those are in ', h('a', { href: '#/settings' }, 'settings'), '.') }));
  },
});
