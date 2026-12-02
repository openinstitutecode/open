// Preload for the REMOTE exam page. The page is untrusted code from the exam server's origin; it receives only what it needs:
// the session credentials (so its own proctor client can sign requests), a way to say the exam is finished, and clipboard/focus
// reports. The main process refuses these calls unless the sender's origin is the configured exam origin.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

const HARDEN = `(() => {
  const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  for (const t of ['dragstart','dragover','drop','dragenter','dragend','contextmenu','beforeprint','auxclick']) addEventListener(t, stop, true);
  addEventListener('mousedown', (e) => { if (e.button === 1 || e.button === 3 || e.button === 4) stop(e); }, true);
  window.print = () => {};
  window.open = () => null;
})();`;

try { webFrame.executeJavaScript(HARDEN); } catch { /* frame not ready; the main-process guards still apply */ }

const answerTarget = (el) => (el && el.closest && el.closest('textarea, input[type="text"], [contenteditable="true"], [data-clipboard="answer"]') ? 'answer' : 'exam');

for (const action of ['copy', 'cut', 'paste']) {
  window.addEventListener(action, (e) => {
    let text;
    if (action !== 'paste') { try { text = String(window.getSelection()); } catch { text = ''; } }
    const r = ipcRenderer.sendSync('exam:clipboard', { action, text, target: answerTarget(e.target) });
    if (!r || !r.allow) { e.preventDefault(); e.stopImmediatePropagation(); } else if (action === 'paste' && typeof r.text === 'string') {
      e.preventDefault();
      document.execCommand('insertText', false, r.text);
    }
  }, true);
}

window.addEventListener('blur', () => ipcRenderer.send('exam:focus', 'blur'));
window.addEventListener('focus', () => ipcRenderer.send('exam:focus', 'focus'));
document.addEventListener('visibilitychange', () => ipcRenderer.send('exam:focus', document.hidden ? 'hidden' : 'visible'));
document.addEventListener('fullscreenchange', () => ipcRenderer.send('exam:focus', document.fullscreenElement ? 'fullscreen' : 'fullscreen_exit'));

contextBridge.exposeInMainWorld('measurKiosk', {
  isKiosk: true,
  getSession: () => ipcRenderer.invoke('exam:getSession'),
  // All signed calls go through the kiosk, which owns the single request counter and the signing key.
  request: (method, path, body) => ipcRenderer.invoke('exam:request', { method: String(method), path: String(path), body }),
  onSession: (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('exam:session', h); return () => ipcRenderer.removeListener('exam:session', h); },
  finished: (info) => ipcRenderer.invoke('exam:finished', { submitted: !!(info && info.submitted) }),
  announce: (text) => ipcRenderer.send('exam:announce', String(text).slice(0, 300)),
  onPause: (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('exam:paused', h); return () => ipcRenderer.removeListener('exam:paused', h); },
  onTimer: (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('exam:timer', h); return () => ipcRenderer.removeListener('exam:timer', h); },
});
