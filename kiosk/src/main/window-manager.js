// PR001 Borderless Always-On-Top Window.
// Creates one chromeless, full-screen window on the primary display at the highest practical z-order (Windows: HWND_TOPMOST at the
// "screen-saver" level, above the taskbar; macOS: a window level above the menu bar and Dock plus presentation options that hide them)
// and takes it back if anything moves, resizes, hides or demotes it. System UI changes are journaled first (PR026).
import path from 'node:path';

export const MAC_PRESENTATION = {
  HideDock: 1 << 1, HideMenuBar: 1 << 3, DisableAppleMenu: 1 << 4, DisableProcessSwitching: 1 << 5, DisableForceQuit: 1 << 6,
  DisableSessionTermination: 1 << 7, DisableHideApplication: 1 << 8, DisableMenuBarTransparency: 1 << 9, FullScreen: 1 << 10,
};
export const MAC_LOCK_MASK = MAC_PRESENTATION.HideDock | MAC_PRESENTATION.HideMenuBar | MAC_PRESENTATION.DisableAppleMenu | MAC_PRESENTATION.DisableProcessSwitching
  | MAC_PRESENTATION.DisableForceQuit | MAC_PRESENTATION.DisableSessionTermination | MAC_PRESENTATION.DisableHideApplication | MAC_PRESENTATION.FullScreen;

export class WindowManager {
  constructor({ electron, native, policy, bus, logger, journal, info, preloadPath, htmlPath, devMode = false }) {
    this.e = electron;
    this.native = native;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.journal = journal;
    this.info = info;
    this.preloadPath = preloadPath;
    this.htmlPath = htmlPath;
    this.devMode = devMode;
    this.win = null;
    this.timer = null;
    this.locked = false;
    this.enforcing = false;
    this.reasserts = 0;
    this.sysUndo = [];
  }

  get window() {
    return this.win;
  }

  /** Builds the window. It is created hidden and shown only after the page is ready, so no frame of desktop ever shows through. */
  /** soft = the pre-flight stage: a normal full-size window the candidate can still leave to close other programs. */
  create({ soft = true } = {}) {
    const { BrowserWindow, screen } = this.e;
    const hard = !soft && !this.devMode;
    const b = screen.getPrimaryDisplay().bounds;
    this.win = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: b.height,
      show: false, frame: false, fullscreen: hard, kiosk: hard, resizable: false, movable: false, minimizable: !hard, maximizable: false, closable: true,
      fullscreenable: true, skipTaskbar: hard, alwaysOnTop: hard && this.policy.window.alwaysOnTop, hasShadow: false, backgroundColor: '#0b1220',
      autoHideMenuBar: true, titleBarStyle: 'hidden', enableLargerThanScreen: false, acceptFirstMouse: true, focusable: true, thickFrame: false,
      webPreferences: {
        preload: this.preloadPath, sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false,
        webviewTag: false, devTools: this.policy.webview.devTools === 'allow' || this.devMode, spellcheck: false, enableWebSQL: false, navigateOnDragDrop: false,
        autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false, safeDialogs: true, disableBlinkFeatures: 'Auxclick', webSecurity: true, allowRunningInsecureContent: false,
      },
    });
    this.win.setMenu?.(null);
    this.#pin();
    return this.win;
  }

  #pin() {
    const w = this.win;
    const enforcing = () => this.policy.mode === 'enforce' && this.enforcing;
    const retake = (why) => {
      if (!enforcing() || w.isDestroyed()) return;
      this.reasserts += 1;
      this.bus.emit('window.retaken', { why });
      this.assert();
    };
    w.on('minimize', () => { if (this.policy.window.blockMinimize) { retake('minimize'); w.restore(); } });
    w.on('hide', () => retake('hide'));
    w.on('move', () => retake('move'));
    w.on('resize', () => { if (this.policy.window.blockResize) retake('resize'); });
    w.on('leave-full-screen', () => retake('leave-full-screen'));
    w.on('always-on-top-changed', (_e, on) => { if (!on) retake('always-on-top-lost'); });
    w.on('close', (ev) => {
      if (this.allowClose) return;
      ev.preventDefault();
      this.bus.emit('window.close_attempt', {});
    });
    w.on('session-end', (ev) => { if (enforcing()) ev.preventDefault?.(); });
    w.webContents.on('render-process-gone', (_e, d) => this.bus.emit('window.renderer_gone', d));
    w.webContents.on('unresponsive', () => this.bus.emit('window.unresponsive', {}));
  }

  /** Re-applies the full-screen, top-most state. Cheap and idempotent: also run on a timer. */
  assert() {
    const w = this.win;
    if (!w || w.isDestroyed()) return;
    const b = this.e.screen.getPrimaryDisplay().bounds;
    if (!this.devMode) {
      if (!w.isVisible()) w.show();
      if (!w.isFullScreen()) w.setFullScreen(true);
      w.setKiosk?.(true);
      w.setAlwaysOnTop(true, this.policy.window.level, 1);
      const cur = w.getBounds();
      if (cur.x !== b.x || cur.y !== b.y || cur.width !== b.width || cur.height !== b.height) w.setBounds(b);
      if (this.info.id === 'macos') w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
      if (!w.isFocused()) w.focus();
      try {
        const h = w.getNativeWindowHandle?.();
        if (h && this.native.setTopmost) this.native.setTopmost(h, this.policy.window.level);
      } catch { /* optional hardening */ }
    }
    w.moveTop?.();
  }

  /** Takes control of the screen. Journals each system change before making it. */
  async enforce() {
    this.enforcing = true;
    this.assert();
    await this.lockSystemUi();
    this.timer = setInterval(() => this.assert(), 750);
    this.timer.unref?.();
    this.logger.append('kiosk_started', { bounds: this.e.screen.getPrimaryDisplay().bounds, level: this.policy.window.level, native: this.native.capabilities?.() });
  }

  async lockSystemUi() {
    if (this.locked || this.devMode || this.policy.mode !== 'enforce') return;
    if (this.info.id === 'windows' && this.native.setTaskbarVisible) {
      this.journal?.record('taskbar', { op: 'taskbar_show' }, 'Taskbar was hidden');
      this.native.setTaskbarVisible(false);
    }
    if (this.info.id === 'macos' && this.native.setPresentationOptions) {
      this.journal?.record('presentation', { op: 'presentation_reset' }, 'Dock and menu bar were hidden');
      this.native.setPresentationOptions(MAC_LOCK_MASK);
    }
    this.locked = true;
  }

  async unlockSystemUi() {
    if (!this.locked) return;
    if (this.info.id === 'windows') this.native.setTaskbarVisible?.(true);
    if (this.info.id === 'macos') this.native.setPresentationOptions?.(0);
    this.locked = false;
  }

  async load(url) {
    await this.win.loadURL(url);
  }

  async loadLocal(file) {
    await this.win.loadFile(path.join(this.htmlPath, file));
  }

  show() {
    this.win?.show();
    this.assert();
  }

  /** Releases everything; the only way the window can close. */
  async release() {
    this.enforcing = false;
    clearInterval(this.timer);
    this.timer = null;
    await this.unlockSystemUi();
    this.allowClose = true;
    if (this.win && !this.win.isDestroyed()) {
      this.win.setAlwaysOnTop(false);
      this.win.setKiosk?.(false);
      this.win.setFullScreen(false);
      this.win.close();
    }
  }

  status() {
    const w = this.win;
    return { exists: !!w && !w.isDestroyed(), visible: !!w && !w.isDestroyed() && w.isVisible(), fullscreen: !!w && !w.isDestroyed() && w.isFullScreen(), focused: !!w && !w.isDestroyed() && w.isFocused(), reasserts: this.reasserts, systemUiLocked: this.locked };
  }
}
