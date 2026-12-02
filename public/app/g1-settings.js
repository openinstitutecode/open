// MEASUR Proctoring frontend, Batch G1: personal settings for every role. Appearance, text size, motion, language,
// sounds and who you are signed in as. Choices are kept on this device and take effect at once.
import { h, route, auth, prefs, fmt, navigate } from './g1-core.js';
import { pageHead, card, chip, button, banner, kv, toast, segmented, switchControl, form, icon } from './g1-ui.js';
import { LANGUAGES } from './g1-i18n.js';
import { ROLE_LABEL, signOut, showShortcuts } from './g1-shell.js';

const ALL_ROLES = ['candidate', 'invigilator', 'supervisor', 'reviewer', 'exam_officer', 'support', 'registrar', 'admin'];

function row(label, hint, control) {
  return h('div', { class: 'cluster between top setting-row' },
    h('div', { class: 'stack stack-2' }, h('strong', {}, label), hint ? h('span', { class: 'small muted' }, hint) : null),
    control);
}

// FE-SET-001 appearance and reading comfort
function appearanceCard() {
  const current = prefs.all();
  const sample = h('p', { class: 'setting-sample' }, 'The quick brown fox jumps over the lazy dog. Exams are fair when everyone can read the page.');
  return card({
    title: 'Appearance and reading',
    subtitle: 'Saved on this device only',
    body: h('div', { class: 'stack stack-5' },
      row('Colours', 'Match your device, or choose light or dark.', segmented({
        label: 'Colours', value: current.theme, onChange: (v) => prefs.set('theme', v),
        options: [{ value: 'system', label: 'Match device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }],
      })),
      row('Text size', 'Makes everything larger or smaller.', segmented({
        label: 'Text size', value: String(current.textScale), onChange: (v) => prefs.set('textScale', Number(v)),
        options: [{ value: '0.9', label: 'Small' }, { value: '1', label: 'Normal' }, { value: '1.15', label: 'Large' }, { value: '1.3', label: 'Larger' }],
      })),
      row('Spacing', 'Compact fits more on screen. Comfortable is easier to tap.', segmented({
        label: 'Spacing', value: current.density, onChange: (v) => prefs.set('density', v),
        options: [{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }],
      })),
      row('Reduce motion', 'Stops animations and fades.', switchControl({ label: 'Reduce motion', checked: !!current.reduceMotion, onChange: (v) => prefs.set('reduceMotion', v) })),
      sample),
  });
}

// FE-SET-002 language
function languageCard() {
  const current = prefs.all();
  return card({
    title: 'Language',
    body: h('div', { class: 'stack' },
      segmented({ label: 'Language', value: current.lang, onChange: (v) => { prefs.set('lang', v); toast('Language changed. Some pages update when you open them again.'); }, options: LANGUAGES }),
      h('p', { class: 'small muted' }, 'Exam questions stay in the language the exam was written in.')),
  });
}

// FE-SET-003 sounds: a gentle tone when staff are needed, never during an exam
function soundCard() {
  const current = prefs.all();
  return card({
    title: 'Sounds',
    body: row('Play a soft tone for new alerts', 'For staff screens. Candidates never hear tones during an exam.', switchControl({ label: 'Sounds', checked: !!current.sounds, onChange: (v) => prefs.set('sounds', v) })),
  });
}

// FE-SET-004 account: who am I, what can I use, and how to leave safely
function accountCard() {
  const roles = auth.roles();
  const claims = auth.claims ? auth.claims() : {};
  return card({
    title: 'Your account',
    body: h('div', { class: 'stack' },
      kv([
        ['Signed in as', auth.studentRef() || claims.sub || 'Unknown'],
        ['Role', roles.map((r) => ROLE_LABEL[r] || fmt.words(r)).join(', ') || 'Unknown'],
        ['Second step checked', (claims.amr || []).includes('mfa') ? 'Yes' : 'Not needed for this role'],
        ['Session ends', claims.exp ? `${fmt.dateTime(claims.exp * 1000)} (${fmt.relative(claims.exp * 1000)})` : 'Unknown'],
      ]),
      h('div', { class: 'cluster' },
        button({ label: 'Keyboard shortcuts', variant: 'secondary', icon: 'keyboard', onClick: () => showShortcuts() }),
        button({ label: 'Sign out', variant: 'tertiary', icon: 'log-out', onClick: () => signOut() }))),
  });
}

// FE-SET-005 reset to defaults
function resetCard() {
  return card({
    title: 'Start again',
    body: h('div', { class: 'stack' },
      h('p', { class: 'muted' }, 'Puts colours, text size, spacing, motion, language and sounds back to how they were.'),
      button({ label: 'Reset my settings', variant: 'secondary', onClick: () => {
        for (const key of ['theme', 'lang', 'density', 'textScale', 'reduceMotion', 'sounds']) prefs.set(key, { theme: 'system', lang: 'en', density: 'comfortable', textScale: 1, reduceMotion: false, sounds: false }[key]);
        toast('Settings reset.');
        navigate('/settings');
      } })),
  });
}

route('/settings', {
  title: 'Settings', roles: ALL_ROLES, code: 'FE-SET-001',
  nav: { group: 'Account', label: 'Settings', icon: 'settings', order: 90, groupOrder: 9 },
  render() {
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Settings', lede: 'Make the screen comfortable for you. Nothing here changes your exam.' }),
      appearanceCard(), languageCard(), soundCard(), accountCard(), resetCard());
  },
});
import './g1-settings-more.js';
import './g1-reading.js';
