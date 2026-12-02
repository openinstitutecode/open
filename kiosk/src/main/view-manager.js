// Layout of the kiosk window. Two WebContentsViews sit inside the one full-screen window:
//   exam view : remote exam page, untrusted, preload-exam.cjs (exposes only getSession/finished/clipboard reports)
//   ui view   : local trusted page (preflight, blocks, shield, banners, exit dialog), preload-ui.cjs, stacked ABOVE the exam view
// The remote page and kiosk UI never share a DOM, so the page cannot remove, restyle or click through the kiosk's own screens.
// The UI view reports how much of the screen it needs: full (blocking), strip (banner) or none (exam interacts directly).
import path from 'node:path';

export class ViewManager {
  constructor({ electron, getWindow, paths, policy, devMode = false }) {
    this.e = electron;
    this.getWindow = getWindow;
    this.paths = paths;
    this.policy = policy;
    this.devMode = devMode;
    this.exam = null;
    this.ui = null;
    this.mode = 'full';
  }

  #prefs(preload, extra = {}) {
    return {
      preload, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: false, navigateOnDragDrop: false,
      backgroundThrottling: false, safeDialogs: true, webSecurity: true, allowRunningInsecureContent: false, devTools: this.policy.webview.devTools === 'allow' || this.devMode,
      ...extra,
    };
  }

  create() {
    const { WebContentsView, session } = this.e;
    const win = this.getWindow();
    // A dedicated, non-persistent session for the exam: nothing is kept after the exam, and no extension or cookie from the user's browser exists in it.
    const examSession = session.fromPartition(`measur-exam-${Date.now()}`, { cache: false });
    this.exam = new WebContentsView({ webPreferences: this.#prefs(this.paths.preloadExam, { session: examSession, partition: undefined }) });
    this.ui = new WebContentsView({ webPreferences: this.#prefs(this.paths.preloadUi) });
    this.exam.setBackgroundColor?.('#ffffff');
    this.ui.setBackgroundColor?.('#00000000');
    win.contentView.addChildView(this.exam);
    win.contentView.addChildView(this.ui); // added last = on top
    this.layout('full');
    win.on('resize', () => this.layout(this.mode));
    win.on('enter-full-screen', () => this.layout(this.mode));
    return { exam: this.exam, ui: this.ui };
  }

  /** mode: 'full' (UI covers everything), 'strip' (UI covers only the top banner), 'none' (exam gets all input). */
  layout(mode) {
    this.mode = mode;
    const win = this.getWindow();
    if (!win || win.isDestroyed()) return;
    const [w, h] = win.getContentSize();
    this.exam.setBounds({ x: 0, y: 0, width: w, height: h });
    if (mode === 'full') this.ui.setBounds({ x: 0, y: 0, width: w, height: h });
    else if (mode === 'strip') this.ui.setBounds({ x: 0, y: 0, width: w, height: 56 });
    else this.ui.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    this.ui.setVisible?.(mode !== 'none');
  }

  loadUi(page = 'shell.html') {
    return this.ui.webContents.loadFile(path.join(this.paths.renderer, page));
  }

  loadExam(url) {
    return this.exam.webContents.loadURL(url);
  }

  unloadExam() {
    this.exam?.webContents.loadURL('about:blank').catch(() => {});
  }

  sendUi(channel, payload) {
    const wc = this.ui?.webContents;
    if (wc && !wc.isDestroyed()) wc.send(channel, payload);
  }

  sendExam(channel, payload) {
    const wc = this.exam?.webContents;
    if (wc && !wc.isDestroyed()) wc.send(channel, payload);
  }

  contents() {
    return [this.exam?.webContents, this.ui?.webContents].filter(Boolean);
  }

  destroy() {
    for (const v of [this.exam, this.ui]) { try { v?.webContents.close(); } catch { /* gone */ } }
  }
}
