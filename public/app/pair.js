// Phone page opened from the QR code (/pair#<token>) (PRO-2CAM-004/005/006, ACC-002). The token is single-use and leaves the address bar immediately.
import { $, h, status, shell, errorBox, announce } from './common.js';
import { startCompanion } from '/client/companion.js';
shell('Second camera');
const main = $('#main'); const token = location.hash.slice(1); history.replaceState(null, '', location.pathname);
const show = (...n) => { main.replaceChildren(...n); };
if (!token) show(h('div', { class: 'banner warn', role: 'alert' }, 'This page opens from the QR code on your examination screen. Scan the code again.'));
else show(h('h2', {}, 'Use this phone as your second camera'), h('p', {}, 'Place the phone as shown in the placement guide on your computer, plugged in and with the screen on. Press the button when it is in position.'),
  h('p', {}, 'Your phone name and camera view are shared with your examination as described in the monitoring notice.'),
  h('button', { id: 'go', onclick: async (ev) => { ev.target.disabled = true; const out = h('div', { id: 'phone-status', role: 'status' }, 'Connecting…'); main.append(out);
    try { const c = await startCompanion({ apiBase: '', token, label: navigator.userAgent.includes('iPhone') ? 'iPhone' : 'Phone', status: (chk) => { out.replaceChildren(status('Connected. Keep this page open.', 'ok'), ...(chk.advice || []).map((a) => h('p', {}, String(a)))); announce('Phone connected as second camera.'); } }); window.__companion = c; }
    catch (e) { out.replaceChildren(errorBox(e)); ev.target.disabled = false; } } }, 'Start second camera'));
