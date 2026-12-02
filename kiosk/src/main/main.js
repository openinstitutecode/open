// Electron entry point. Order: single-instance lock → hardening switches → config → native addon → wait for ready → controller.boot.
import { app, dialog, BrowserWindow, WebContentsView, ipcMain, session, screen, powerSaveBlocker, clipboard, desktopCapturer, globalShortcut, safeStorage, shell, powerMonitor } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../core/config.js';
import { loadNative } from './native-bridge.js';
import { buildPolicy } from '../core/policy.js';
import { WebviewGuard } from './webview-guard.js';
import { AppController } from './app-controller.js';
import { registerIpc } from './ipc.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const electron = { app, dialog, BrowserWindow, WebContentsView, ipcMain, session, screen, powerSaveBlocker, clipboard, desktopCapturer, globalShortcut, safeStorage, shell, powerMonitor };
const SCHEME = 'measur-kiosk';
const launchArg = (argv) => argv.find((a) => a.startsWith(`${SCHEME}:`)) || null;

function fatalDialog(message) {
  try { electron.dialog?.showErrorBox?.('MEASUR Exam', message); } catch { /* ignore */ }
  process.stderr.write(`${message}\n`);
  app.exit(2);
}

if (process.defaultApp) app.setAsDefaultProtocolClient(SCHEME, process.execPath, [path.resolve(process.argv[1] || '')]);
else app.setAsDefaultProtocolClient(SCHEME);

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  let controller = null;
  let pendingLaunch = launchArg(process.argv);

  app.on('second-instance', (_e, argv) => {
    // A second launch link while running is ignored: one kiosk, one session. The window is only brought forward.
    const w = controller?.windowMgr?.window;
    if (w && !w.isDestroyed()) { if (w.isMinimized()) w.restore(); w.focus(); }
    pendingLaunch ||= launchArg(argv);
  });
  app.on('open-url', (e, url) => { e.preventDefault(); pendingLaunch = url; });
  app.on('window-all-closed', () => { if (!controller || controller.releasing) app.quit(); });

  let cfg;
  let native;
  try {
    cfg = loadConfig({ packagedPath: path.join(root, 'kiosk.config.json'), installPath: path.join(path.dirname(process.execPath), 'kiosk.config.json'), dataDirFallback: path.join(app.getPath('userData'), 'kiosk') });
    native = loadNative({ root, log: (m) => process.stderr.write(`[native] ${m}\n`) });
    WebviewGuard.appSwitches(app, buildPolicy({}).policy);
  } catch (e) {
    app.whenReady().then(() => fatalDialog(e.message));
  }

  if (cfg) {
    app.whenReady().then(async () => {
      let manifestDoc = null;
      try { manifestDoc = JSON.parse(fs.readFileSync(path.join(root, 'integrity.manifest.json'), 'utf8')); } catch { /* an unsigned dev build has none */ }
      const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
      controller = new AppController({
        electron, cfg, native, version, manifestDoc,
        paths: { root, preloadUi: path.join(root, 'src/preload/preload-ui.cjs'), preloadExam: path.join(root, 'src/preload/preload-exam.cjs'), preloadMedia: path.join(root, 'src/preload/preload-media.cjs'), renderer: path.join(root, 'src/renderer') },
      });
      registerIpc({ ipcMain, ctl: controller });
      if (!pendingLaunch) {
        controller.boot(null).catch(() => {});
        return;
      }
      await controller.boot(pendingLaunch);
    });
  }
}
