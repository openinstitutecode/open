// MEASUR Proctoring frontend, Batch G1: entry point. Reads the token handed over by the portal, loads only the code this
// person's role needs (good for weak connections), then starts the shell. A module that fails to load never blocks the rest.
import { auth, prefs, installErrorReporting, loadLabels, h, mount, $, route, navigate, parseHash } from './g1-core.js';
import { startShell, homeFor } from './g1-shell.js';

const MODULES = {
  always: [{ js: './g1-home.js' }, { js: './g1-public.js', css: 'g1-public.css' }],
  candidate: [{ js: './g1-candidate.js', css: 'g1-candidate.css' }, { js: './g2-candidate.js', css: 'g2-candidate.css' }, { js: './g4-kiosk.js', css: 'g4-kiosk.css' }],
  invigilator: [{ js: './g1-desk.js', css: 'g1-desk.css' }, { js: './g3-desk.js', css: 'g3-desk.css' }, { js: './g4-kiosk.js', css: 'g4-kiosk.css' }],
  supervisor: [{ js: './g1-desk.js', css: 'g1-desk.css' }, { js: './g3-desk.js', css: 'g3-desk.css' }, { js: './g4-kiosk.js', css: 'g4-kiosk.css' }, { js: './g6-planning.js', css: 'g6-admin.css' }],
  reviewer: [{ js: './g1-review.js', css: 'g1-review.css' }, { js: './g6-planning.js', css: 'g6-admin.css' }],
  exam_officer: [{ js: './g1-officer.js', css: 'g1-officer.css' }, { js: './g3-desk.js', css: 'g3-desk.css' }, { js: './g6-planning.js', css: 'g6-admin.css' }],
  support: [{ js: './g1-support.js', css: 'g1-support.css' }],
  registrar: [{ js: './g1-registrar.js', css: 'g1-registrar.css' }],
  admin: [{ js: './g1-admin.js', css: 'g1-admin.css' }, { js: './g5-admin.js', css: 'g5-admin.css' }, { js: './g6-admin.js', css: 'g6-admin.css' }, { js: './g4-kiosk.js', css: 'g4-kiosk.css' }],
};

function addCss(file) {
  return new Promise((resolve) => {
    if (!file || document.querySelector(`link[data-g1="${file}"]`)) { resolve(); return; }
    const link = h('link', { rel: 'stylesheet', href: `/app/${file}`, dataset: { g1: file } });
    link.addEventListener('load', resolve); link.addEventListener('error', resolve);
    document.head.append(link);
  });
}

async function loadModules() {
  const wanted = new Map();
  for (const m of MODULES.always) wanted.set(m.js, m);
  for (const role of auth.roles()) for (const m of MODULES[role] || []) wanted.set(m.js, m);
  const failed = [];
  await Promise.all([...wanted.values()].map(async (m) => {
    await addCss(m.css);
    try { await import(m.js); } catch (e) { console.error(`Could not load ${m.js}`, e); failed.push(m.js); }
  }));
  return failed;
}

async function main() {
  prefs.apply();
  installErrorReporting();
  auth.init();
  const failed = await loadModules();
  if (auth.signedIn()) loadLabels();
  if (!parseHash().path || parseHash().path === '/') { /* the home route decides where to go */ }
  startShell();
  if (failed.length) {
    const main = $('#g1-main');
    main?.prepend(h('p', { class: 'banner banner-warn', role: 'status' }, `Some screens could not load (${failed.join(', ')}). Reload the page; if it continues, tell support.`));
  }
}
main().catch((e) => {
  console.error(e);
  mount($('#g1-app'), h('div', { class: 'card card-pad stack max-form' }, h('h1', {}, 'MEASUR Proctoring could not start'), h('p', {}, 'Reload the page. If it keeps happening, quote this message to support:'), h('pre', {}, String(e?.message || e))));
});

/* Safety net: developer feature codes (PRO-xxx-000, FE-xxx-000) never reach a reader, even when a server message or a list of records carries one.
   Text is cleaned as it is added to the page; attributes, links and data are left alone. */
(() => {
  const CODE = /\s*\(?\b(?:PRO|FE)-[A-Z0-9]{2,5}-\d{3}\b\)?:?\s*/g;
  const HAS = /\b(?:PRO|FE)-[A-Z0-9]{2,5}-\d{3}\b/;
  const clean = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const hits = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (HAS.test(n.nodeValue)) hits.push(n);
    for (const n of hits) { const v = n.nodeValue.replace(CODE, ' ').replace(/\s{2,}/g, ' ').trim(); n.nodeValue = v; }
  };
  const start = () => {
    new MutationObserver((list) => { for (const m of list) for (const node of m.addedNodes) { if (node.nodeType === 1) clean(node); else if (node.nodeType === 3 && HAS.test(node.nodeValue)) node.nodeValue = node.nodeValue.replace(CODE, ' ').trim(); } }).observe(document.body, { childList: true, subtree: true });
    clean(document.body);
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
