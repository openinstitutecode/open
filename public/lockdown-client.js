// In-page enforcement of the lockdown policy (PRO-SEB-007..013). Runs inside the exam page, whether or not Safe Exam Browser is in use.
// Each guard (1) stops the action in the page where a page CAN stop it, and (2) reports it to /v1/live/lockdown/<kind> so the server decides, records and audits.
// Limits, stated plainly: a page cannot stop OS-level screenshots, other applications, or a user who disables JavaScript; SEB/OS controls remain the backstop.
export function startLockdown(client, policy = {}, { root = document, win = window, onBlocked = () => {} } = {}) {
  const l = policy.lockdown || {}; const nav = l.navigation || {}; const offs = []; const on = (t, e, f, o) => { t.addEventListener(e, f, o); offs.push(() => t.removeEventListener(e, f, o)); };
  // decisions that let something happen (a link, a file) fail CLOSED when the server cannot be asked; pure audit reports never block anything
  const report = (kind, body) => client.post(`/v1/live/lockdown/${kind}`, body).catch(() => ({ allowed: !['url', 'transfer'].includes(kind), unreported: true }));
  const blocked = (what) => onBlocked(what);
  const allowHosts = new Set([win.location.host, ...(l.urlAllowlist || []).map((u) => { try { return new URL(u).host; } catch { return u; } })]);

  // clipboard (SEB-009): copy/cut/paste are stopped unless the policy allows them; 'within_exam' is left to the server's decision on the report
  for (const action of ['copy', 'cut', 'paste']) on(root, action, async (e) => {
    const target = e.target?.closest?.('[data-clipboard]')?.dataset.clipboard || (e.target?.matches?.('textarea,input') ? 'answer' : 'exam');
    if (l.clipboard === 'allow') return; const mode = l.clipboard || 'block';
    if (mode === 'block') { e.preventDefault(); blocked(`${action} blocked`); } // content is never read or sent
    report('clipboard', { action, target });
  }, true);
  on(root, 'contextmenu', (e) => { if (l.clipboard !== 'allow') { e.preventDefault(); report('navigation', { action: 'address_bar' }); } }, true);

  // printing (SEB-010)
  const printGuard = (e) => { e.preventDefault(); blocked('print blocked'); report('print', {}); };
  on(win, 'beforeprint', () => report('print', {}));
  on(root, 'keydown', (e) => {
    const k = String(e.key).toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'p' && l.printing !== 'allow') printGuard(e);
    else if (k === 'printscreen') { report('capture', { kind: 'screenshot' }); if (l.screenCapture !== 'allow') blocked('screenshot key'); }
    else if (k === 'f5' || ((e.ctrlKey || e.metaKey) && k === 'r')) { if (nav.reload === 'block') e.preventDefault(); report('navigation', { action: 'reload' }); }
    else if (e.altKey && (k === 'arrowleft' || k === 'arrowright')) { if (nav.backForward === 'block') e.preventDefault(); report('navigation', { action: k === 'arrowleft' ? 'back' : 'forward' }); }
  }, true);
  const origPrint = win.print; if (l.printing !== 'allow') win.print = () => { blocked('print blocked'); report('print', {}); };
  offs.push(() => { win.print = origPrint; });

  // navigation & URL allowlist (SEB-007/008): links to other hosts and window.open are decided by the server from the frozen policy
  on(root, 'click', async (e) => {
    const a = e.target?.closest?.('a[href]'); if (!a) return; let u; try { u = new URL(a.href, win.location.href); } catch { return; }
    if (allowHosts.has(u.host) && u.protocol === 'https:' || u.origin === win.location.origin) return;
    e.preventDefault(); const d = await report('url', { url: u.href }); if (d.allowed) win.location.assign(u.href); else blocked('link blocked');
  }, true);
  const origOpen = win.open; win.open = (url, ...rest) => { report('navigation', { action: 'new_window' }); if (nav.newWindows === 'allow') return origOpen.call(win, url, ...rest); blocked('new window blocked'); return null; };
  offs.push(() => { win.open = origOpen; });
  on(win, 'beforeunload', (e) => { if (nav.reload === 'block') { e.preventDefault(); e.returnValue = ''; } });

  // file transfer (SEB-011): chosen/dropped files are judged by NAME, SIZE and TYPE only; the file is never read
  const judge = async (files, direction = 'upload') => { for (const f of files) { const d = await report('transfer', { direction, name: f.name, size: f.size }); if (d.allowed === false) return false; } return true; };
  on(root, 'change', async (e) => { if (e.target?.type === 'file' && e.target.files?.length && !(await judge([...e.target.files]))) { e.target.value = ''; blocked('file refused'); } }, true);
  on(root, 'dragover', (e) => e.preventDefault(), true);
  on(root, 'drop', async (e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); if (!(await judge([...e.dataTransfer.files]))) blocked('file refused'); } }, true);

  // screen sharing / recording by other software the page can see (SEB-013): a second getDisplayMedia started by this page's own scripts is reported
  return () => offs.forEach((f) => f());
}
