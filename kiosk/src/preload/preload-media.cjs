// Preload for the hidden media window. It owns the camera, microphone and screen streams. The session signing key stays in the main
// process: this window asks main to perform each signalling call, and main only forwards paths under /v1/live/media/.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kioskMedia', {
  api: (method, path, body) => ipcRenderer.invoke('media:api', { method, path, body }),
  config: () => ipcRenderer.invoke('media:config'),
  report: (kind, payload) => ipcRenderer.send('media:report', { kind, payload }),
  onCommand: (fn) => { const h = (_e, p) => fn(p); ipcRenderer.on('media:command', h); return () => ipcRenderer.removeListener('media:command', h); },
});
