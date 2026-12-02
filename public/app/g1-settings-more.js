// MEASUR Proctoring frontend, Batch G1: more for every signed-in person. Keyboard shortcuts in full, "about this device" that can be
// copied for support, and control over what this browser keeps. All of it runs in the browser and sends nothing.
import { h, route, auth, fmt, copyText, local, sessionStore, api } from './g1-core.js';
import { pageHead, card, chip, button, banner, kv, toast, confirmDialog, table } from './g1-ui.js';
import { ROLE_LABEL } from './g1-shell.js';

const ALL = ['candidate', 'invigilator', 'supervisor', 'reviewer', 'exam_officer', 'support', 'registrar', 'admin'];

/* ───── FE-SET-002 keyboard shortcuts ───── */
const SHORTCUTS = [
  ['Everywhere', [['Ctrl + K  or  /', 'Search and jump to any page you can use'], ['?', 'Show the short list'], ['g then h', 'Go to your home page'], ['Esc', 'Close a window or menu'], ['Tab / Shift + Tab', 'Move between buttons and links']]],
  ['Tables', [['Click a heading', 'Sort by that column'], ['Enter on a row', 'Open it, where a row opens'], ['Type in the filter box', 'Narrow the rows']]],
  ['Forms', [['Enter', 'Send the form from a single-line box'], ['Ctrl + Enter', 'Send from a long text box'], ['Esc', 'Leave without sending']]],
];

route('/settings/shortcuts', {
  title: 'Keyboard shortcuts', roles: ALL, code: 'FE-SET-002',
  nav: { group: 'Account', label: 'Keyboard shortcuts', icon: 'keyboard', order: 93 },
  render() {
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Keyboard shortcuts', lede: 'Everything can be done without a mouse.' }),
      SHORTCUTS.map(([title, rows]) => card({ title, body: h('dl', { class: 'kv' }, rows.flatMap(([k, v]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, v)])) })));
  },
});

/* ───── FE-SET-003 about this device ───── */
function facts() {
  const nav = navigator;
  const conn = nav.connection || {};
  return [
    ['Page address', location.origin],
    ['Browser', nav.userAgent],
    ['Language', nav.language],
    ['Screen', `${screen.width} × ${screen.height} (window ${innerWidth} × ${innerHeight}, ratio ${devicePixelRatio})`],
    ['Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone],
    ['Secure connection', window.isSecureContext ? 'Yes' : 'No'],
    ['Online', nav.onLine ? 'Yes' : 'No'],
    ['Connection type', conn.effectiveType ? `${conn.effectiveType}, about ${conn.downlink || '?'} Mbit/s` : 'Not reported'],
    ['Processors', String(nav.hardwareConcurrency || 'Not reported')],
    ['Memory', nav.deviceMemory ? `${nav.deviceMemory} GB or more` : 'Not reported'],
    ['Cookies allowed', nav.cookieEnabled ? 'Yes' : 'No'],
    ['Signed in as', (auth.roles() || []).map((r) => ROLE_LABEL[r] || r).join(', ') || 'Nobody'],
  ];
}

route('/settings/about', {
  title: 'About this device', roles: ALL, code: 'FE-SET-003',
  nav: { group: 'Account', label: 'About this device', icon: 'info', order: 94 },
  render(ctx) {
    const rows = facts();
    const server = h('div', {});
    api.get('/healthz', { signal: ctx.signal, quiet: true }).then((d) => {
      server.replaceChildren(card({ title: 'The service', body: kv([['Status', d.status || 'ok'], ['Version', d.version || d.release || 'Not reported'], ['Time at the service', d.time ? fmt.dateTime(d.time) : 'Not reported']]) }));
    }).catch(() => server.replaceChildren(card({ title: 'The service', body: h('p', {}, 'The service did not answer.') })));
    const text = rows.map(([k, v]) => `${k}: ${v}`).join('\n');
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'About this device', lede: 'The facts support will ask for.', actions: [button({ label: 'Copy for support', variant: 'primary', onClick: async () => { (await copyText(text)) ? toast('Copied. Paste it into your message.') : toast('Select the text and copy it.'); } })] }),
      banner({ kind: 'info', title: 'Safe to share', body: 'This holds no passwords, answers or personal files.' }),
      card({ body: kv(rows) }), server);
  },
});

/* ───── FE-SET-004 what this browser keeps ───── */
const KEEPS = [
  ['g1.prefs', 'Your look and reading settings'],
  ['g1.candidate.checklist', 'Your exam-day checklist ticks'],
  ['g1.review.notes', 'Your private reviewer notes'],
  ['g1.officer.checkpoints', 'Your “before I decide” ticks'],
];

route('/settings/data', {
  title: 'What this browser keeps', roles: ALL, code: 'FE-SET-004',
  nav: { group: 'Account', label: 'Saved on this device', icon: 'database', order: 95 },
  render(ctx) {
    const list = h('div', {});
    const draw = () => {
      const keys = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('g1.')) keys.push(k); } } catch { /* storage blocked */ }
      const label = (k) => (KEEPS.find(([x]) => x === k) || [k, k.startsWith('g1.draft') ? 'A form you had not finished' : 'Saved by this app'])[1];
      const size = (k) => { try { return (localStorage.getItem(k) || '').length; } catch { return 0; } };
      list.replaceChildren(keys.length ? table({
        caption: 'Items saved on this device', columns: [
          { key: 'label', label: 'What it is' }, { key: 'size', label: 'Size', numeric: true, render: (r) => fmt.bytes(r.size) },
          { key: 'x', label: '', render: (r) => button({ label: 'Remove', variant: 'ghost', onClick: async () => { if (await confirmDialog({ title: 'Remove this item?', consequence: 'It is removed from this device only.', confirmLabel: 'Remove', danger: true })) { try { localStorage.removeItem(r.key); } catch { /* ignore */ } draw(); } } }) },
        ], rows: keys.map((k) => ({ key: k, label: label(k), size: size(k) })),
      }) : card({ body: h('p', {}, 'Nothing is saved on this device.') }));
    };
    draw();
    const clearAll = button({ label: 'Remove everything', variant: 'danger', onClick: async () => {
      if (!(await confirmDialog({ title: 'Remove everything saved here?', consequence: 'Settings, notes, ticks and unfinished forms on this device are removed. Your account is not affected.', confirmLabel: 'Remove everything', danger: true }))) return;
      try { for (const k of Object.keys(localStorage).filter((x) => x.startsWith('g1.'))) localStorage.removeItem(k); } catch { /* ignore */ }
      draw(); toast('Removed.');
    } });
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'What this browser keeps', lede: 'Small notes the app keeps on this device so you do not lose your place.', actions: [clearAll] }),
      list,
      card({ title: 'Signed-in session', body: h('p', {}, 'Your sign-in lasts only while this tab is open. Closing the tab signs you out.') }));
  },
});
