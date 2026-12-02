// Preload for the trusted kiosk UI view. It exposes a small whitelisted bridge: the UI can call named handlers in the main process
// and listen to named events, nothing else. The UI page is a local file; remote content never gets this bridge.
const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = new Set([
  'ui:state', 'ui:preflight:run', 'ui:preflight:fix', 'ui:start', 'ui:exit:request', 'ui:exit:pin', 'ui:exit:code', 'ui:layout', 'ui:acknowledge', 'ui:help',
  'ui:language', 'ui:retry',
]);
const EVENTS = new Set([
  'kiosk:state', 'kiosk:shield', 'kiosk:blocks', 'kiosk:preflight:progress', 'kiosk:banner', 'kiosk:lock', 'kiosk:paused', 'kiosk:exit:open', 'kiosk:ended',
  'kiosk:error', 'kiosk:sync', 'kiosk:timer',
]);

contextBridge.exposeInMainWorld('kiosk', {
  invoke: (channel, payload) => (INVOKE.has(channel) ? ipcRenderer.invoke(channel, payload) : Promise.reject(new Error('channel not allowed'))),
  on: (channel, fn) => {
    if (!EVENTS.has(channel)) throw new Error('channel not allowed');
    const h = (_e, payload) => fn(payload);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
  platform: process.platform,
});
