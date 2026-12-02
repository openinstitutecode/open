// MEASUR Proctoring frontend, Batch G1: routes every signed-in person shares: home redirect, settings, signed-out page.
import { h, route, auth, prefs, navigate, fmt, bus, sessionStore, mount } from './g1-core.js';
import { pageHead, card, field, banner, button, kv, toast, segmented, switchControl, announce, confirmDialog } from './g1-ui.js';
import { homeFor, ROLE_LABEL, renderSignedOut, showShortcuts } from './g1-shell.js';
import { LANGUAGES } from './g1-i18n.js';

// FE-SHL-001 home redirect by role
route('/', {
  title: 'Home', public: true, code: 'FE-SHL-001',
  render(ctx) {
    if (auth.signedIn()) { navigate(homeFor(), { replace: true }); return h('p', { class: 'muted', role: 'status' }, 'Taking you to your home page…'); }
    return h('div', { class: 'card card-pad stack max-form' },
      h('p', { class: 'eyebrow' }, 'MEASUR Proctoring'),
      h('h1', { id: 'g1-page-title', class: 'display', tabindex: '-1' }, 'Open this from the MEASUR portal'),
      h('p', { class: 'muted' }, 'Your portal signs you in and brings you here with the right tools for your role. If you were sent here by a link and see this page, return to the portal and open the exam from there.'),
      h('p', { class: 'small' }, h('a', { href: '#/help' }, 'Help with browsers, cameras and connections')));
  },
});

// FE-SHL-002 signed-out screen
route('/signed-out', { title: 'Signed out', public: true, code: 'FE-SHL-002', render: (ctx) => { renderSignedOut(ctx.root); } });

// Personal settings live in g1-settings.js
import './g1-settings.js';
import './g1-help.js';
