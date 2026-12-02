// PR010 Context Menu & Drag-and-Drop Disable, PR017 Browser/WebView Hardening.
// Applies to the exam window's web contents: no DevTools, no address bar or navigation outside the exam origin, no new windows,
// no extensions, no autofill or password manager, no back/forward or swipe navigation, no context menu, no drag/drop, no printing,
// no downloads, no permission prompts except the camera, microphone and display capture the kiosk itself requests.
import { hostAllowed } from '../core/policy.js';

const PERMISSIONS_ALLOWED = new Set(['media', 'mediaKeySystem', 'display-capture', 'fullscreen', 'audioCapture', 'videoCapture']);

export class WebviewGuard {
  constructor({ electron, policy, bus, logger, getWindow, getContents, examOrigins = [], localOrigin = 'file://' }) {
    this.e = electron;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.getWindow = getWindow;
    this.getContents = getContents; // the exam view's webContents
    this.examOrigins = new Set(examOrigins);
    this.localOrigin = localOrigin;
    this.blocked = 0;
    this.offs = [];
  }

  #originOk(url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'file:') return true;
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname) && this.policy.mode === 'monitor')) return false;
      return this.examOrigins.has(u.origin) || hostAllowed(this.policy, u.host);
    } catch {
      return false;
    }
  }

  #note(what, detail = {}) {
    this.blocked += 1;
    this.logger.append('kiosk_webview_blocked', { what, ...detail }, { throttleKey: `wv:${what}:${detail.host || ''}` });
    this.bus.emit('webview.blocked', { what });
  }

  start() {
    const w = this.getWindow();
    const wc = this.getContents();
    const on = (t, ev, fn) => { t.on(ev, fn); this.offs.push(() => t.removeListener(ev, fn)); };
    const pol = this.policy.webview;
    const inp = this.policy.input;

    // navigation: only the exam origin (and the kiosk's own pages) may load
    on(wc, 'will-navigate', (ev, url) => {
      if (pol.navigation === 'allow' && this.#originOk(url)) return;
      if (this.#originOk(url) && this.examOrigins.has(new URL(url).origin)) return; // in-origin links inside the exam
      ev.preventDefault();
      this.#note('navigation', { host: safeHost(url) });
    });
    on(wc, 'will-redirect', (ev, url) => { if (!this.#originOk(url)) { ev.preventDefault(); this.#note('redirect', { host: safeHost(url) }); } });
    on(wc, 'will-frame-navigate', (ev) => { if (!this.#originOk(ev.url)) { ev.preventDefault(); this.#note('frame', { host: safeHost(ev.url) }); } });
    on(wc, 'will-attach-webview', (ev) => { ev.preventDefault(); this.#note('webview_tag'); });
    wc.setWindowOpenHandler(({ url }) => {
      this.#note('new_window', { host: safeHost(url) });
      return { action: 'deny' };
    });

    // back/forward gestures and mouse buttons
    on(w, 'swipe', (ev) => { ev.preventDefault?.(); this.#note('swipe'); });
    on(w, 'app-command', (ev, cmd) => { if (['browser-backward', 'browser-forward', 'browser-home', 'browser-refresh', 'browser-search', 'browser-favorites', 'browser-stop'].includes(cmd)) { ev.preventDefault(); this.#note('app_command', { cmd }); } });
    wc.navigationHistory?.clear?.();

    // developer tools
    if (pol.devTools === 'block') {
      on(wc, 'devtools-opened', () => { wc.closeDevTools(); this.#note('devtools'); this.bus.emit('webview.devtools_attempt', {}); });
    }

    // context menu and drag/drop (main side; the page also stops them)
    if (inp.contextMenu === 'block') on(wc, 'context-menu', (ev) => { ev.preventDefault(); this.logger.append('kiosk_input_blocked', { what: 'context_menu' }, { throttleKey: 'ctx' }); });
    on(wc, 'will-prevent-unload', (ev) => ev.preventDefault()); // the page cannot trap the kiosk with a beforeunload dialog

    // downloads, printing, permissions
    const ses = wc.session;
    on(ses, 'will-download', (ev) => { ev.preventDefault(); this.#note('download'); });
    ses.setPermissionRequestHandler((_wc, permission, cb, details) => {
      const ok = PERMISSIONS_ALLOWED.has(permission) && this.#originOk(details?.requestingUrl || wc.getURL());
      if (!ok) this.#note('permission', { permission });
      cb(ok);
    });
    ses.setPermissionCheckHandler((_wc, permission) => PERMISSIONS_ALLOWED.has(permission));
    ses.setDevicePermissionHandler?.(() => false);
    ses.setSpellCheckerEnabled?.(false);
    ses.setUSBProtectedClassesHandler?.(() => ['audio', 'video', 'hid', 'mass-storage', 'wireless', 'smart-card']);
    wc.print = () => { this.#note('print'); };
    // no extensions in this session
    this.#removeExtensions(ses);
    // zoom
    if (pol.zoom === 'block') { wc.setZoomFactor(1); wc.setVisualZoomLevelLimits?.(1, 1); on(wc, 'zoom-changed', () => wc.setZoomFactor(1)); }
    // a renderer crash or hang must not leave the candidate without an exam page
    on(wc, 'render-process-gone', (_e, d) => this.bus.emit('webview.crashed', d));
    return { origins: [...this.examOrigins] };
  }

  #removeExtensions(ses) {
    try {
      for (const ext of ses.getAllExtensions?.() || []) ses.removeExtension(ext.id);
    } catch { /* none installed */ }
  }

  /** Browser-level autofill and password manager are off through the web preferences and these Chromium switches (set before app ready). */
  static appSwitches(app, policy) {
    const s = ['disable-features', 'AutofillServerCommunication,PasswordManagerOnboarding,TranslateUI,MediaRouter,GlobalMediaControls,SpellCheck,PictureInPicture'];
    app.commandLine.appendSwitch(s[0], s[1]);
    if (policy.webview.autofill === 'block') {
      app.commandLine.appendSwitch('disable-save-password-bubble');
      app.commandLine.appendSwitch('disable-autofill-keyboard-accessory-view');
    }
    app.commandLine.appendSwitch('disable-pinch');
    app.commandLine.appendSwitch('overscroll-history-navigation', '0');
    app.commandLine.appendSwitch('disable-session-crashed-bubble');
    app.commandLine.appendSwitch('no-first-run');
  }

  stop() {
    for (const off of this.offs) off();
    this.offs = [];
  }

  status() {
    return { blocked: this.blocked, origins: [...this.examOrigins] };
  }
}

const safeHost = (u) => { try { return new URL(u).host; } catch { return 'invalid'; } };

/** Script injected into every frame of the exam page by the preload: stops what main cannot see (selection tricks, drag, print, beforeunload). */
export const PAGE_HARDENING_SOURCE = `(() => {
  const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  for (const t of ['dragstart','dragover','drop','dragenter','dragend']) addEventListener(t, stop, true);
  addEventListener('contextmenu', stop, true);
  addEventListener('beforeprint', stop, true);
  addEventListener('auxclick', stop, true);
  addEventListener('mousedown', (e) => { if (e.button === 1 || e.button === 3 || e.button === 4) stop(e); }, true);
  window.print = () => {};
  window.open = () => null;
  try { Object.defineProperty(window, 'showOpenFilePicker', { value: undefined }); Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }); } catch {}
})();`;
