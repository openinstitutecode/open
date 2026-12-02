// The kiosk's conductor. It owns the order of everything: recover from a crash, authenticate with the launch link, verify the signed
// policy, run the system check, take over the screen, start the session, keep it alive, react to violations, and release the
// computer again on a valid exit. Guards publish facts on the bus; this file decides what a fact means (block the exam, log, warn).
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Bus } from '../core/bus.js';
import { BlockManager } from '../core/blocks.js';
import { describeRules } from '../core/rules-summary.js';
import { KeyRing, hmacHex } from '../core/crypto.js';
import { ApiClient } from '../core/api-client.js';
import { EventLogger } from '../core/event-log.js';
import { LogStore } from '../core/log-store.js';
import { FileKeyProvider } from '../core/key-provider.js';
import { SyncQueue } from '../core/sync-queue.js';
import { Heartbeat } from '../core/heartbeat.js';
import { buildPolicy } from '../core/policy.js';
import { parseLaunchUrl } from '../core/config.js';
import { platformInfo, run } from '../core/platform.js';
import { Blocklist } from '../core/blocklist.js';
import { ProcessScanner } from '../core/process-scanner.js';
import { AccessibilityAllowlist } from '../core/accessibility.js';
import { ClockGuard } from '../core/ntp-check.js';
import { NetworkWatcher } from '../core/vpn-detect.js';
import { UsbMonitor } from '../core/usb-monitor.js';
import { IntegrityGuard, manifestDigest } from '../core/integrity.js';
import { PreflightEngine } from '../core/preflight.js';
import { RecoveryJournal, Restorer, RecoveryManager } from '../core/crash-recovery.js';
import { RemoteControl } from '../core/remote-control.js';
import { ExitPolicy } from '../core/exit-policy.js';
import { Updater } from '../core/updater.js';
import { MediaLock } from '../core/media-lock.js';
import { collectVmSignals, listProcesses, listUsbDevices, listNetwork } from '../core/probes.js';
import { scoreVm, judgeVm } from '../core/vm-detect.js';
import { WatchdogSupervisor } from '../watchdog/supervisor.js';
import { WindowManager } from './window-manager.js';
import { ViewManager } from './view-manager.js';
import { NativeMode } from './native-mode.js';
import { DisplayGuard } from './display-guard.js';
import { WorkspaceGuard } from './workspace-guard.js';
import { ShortcutGuard } from './shortcut-guard.js';
import { FocusGuard } from './focus-guard.js';
import { CaptureGuard } from './capture-guard.js';
import { ClipboardGuard } from './clipboard-guard.js';
import { WebviewGuard } from './webview-guard.js';
import { NetworkGuard } from './network-guard.js';
import { KioskError, sleep } from '../core/util.js';

export class AppController {
  constructor({ electron, cfg, native, paths, version, manifestDoc = null }) {
    this.e = electron;
    this.cfg = cfg;
    this.native = native;
    this.paths = paths;
    this.version = version;
    this.manifestDoc = manifestDoc;
    this.info = platformInfo();
    this.bus = new Bus();
    this.blocks = new BlockManager({ bus: this.bus });
    this.keyRing = new KeyRing(cfg.pinnedKeys);
    this.instanceId = crypto.randomUUID();
    this.phase = 'connecting';
    this.lang = cfg.uiLanguage;
    this.guards = {};
    this.examOrigins = new Set();
    this.checks = [];
    this.canStart = false;
    this.paused = false;
    this.locked = false;
    this.ended = false;
    this.submitted = false;
    this.session = null;
    this.hs = null;
    this.policy = null;
    this.mediaWindow = null;
    this.mediaWaiters = new Map();
    this.lastMedia = null;
    this.releasing = false;
    this.timers = [];
    this.vmResult = null;
    fs_mkdir(cfg.dataDir);
    this.journal = new RecoveryJournal(path.join(cfg.dataDir, 'recovery.json'));
    this.recovery = new RecoveryManager({ journal: this.journal, restorer: new Restorer({ info: this.info, native }), bus: this.bus, lockFile: path.join(cfg.dataDir, 'running.lock') });
  }

  /** Arguments that start this same app again. An unpackaged run (`electron .`) needs the app folder first, or Electron would open its default app. */
  #relaunchArgs() {
    return process.defaultApp && process.argv[1] ? [path.resolve(process.argv[1]), this.launchUrl] : [this.launchUrl];
  }

  get sessionId() {
    return this.hs?.sessionId || null;
  }

  // ───────────────────────────── boot
  async boot(launchUrl) {
    this.launchUrl = launchUrl;
    try {
      const rec = await this.recovery.recover();
      this.recovered = rec.crashed ? rec : null;
      this.recovery.markRunning();
      const { launchToken } = parseLaunchUrl(launchUrl, this.cfg);
      this.api = new ApiClient({ base: this.cfg.apiOrigin, userAgent: `MeasurKiosk/${this.version} (${this.info.id})`, onSessionExpired: () => this.renewSession() });
      this.#createWindow();
      await this.views.loadUi('shell.html');
      this.windowMgr.show();
      this.#setPhase('connecting');
      const store = this.#openStore();
      this.store = store;
      this.logger = new EventLogger({ store, bus: this.bus, clock: { now: () => this.api.now() }, instanceId: this.instanceId });
      this.#preLog();
      const hs = await this.api.handshake({ launchToken, instance: this.#instanceInfo() });
      await this.#acceptHandshake(hs);
      await this.#maybeUpdate();
      await this.#prepareGuards();
      this.#setPhase('preflight');
      await this.runPreflight();
    } catch (e) {
      this.#fatal(e);
    }
  }

  retryBoot() {
    this.#teardownTimers();
    return this.boot(this.launchUrl);
  }

  #createWindow() {
    this.policy ||= buildPolicy({}).policy; // strict defaults until the signed policy arrives
    const dev = this.cfg.devMode;
    this.windowMgr = new WindowManager({ electron: this.e, native: this.native, policy: this.policy, bus: this.bus, logger: { append: (...a) => this.logger?.append(...a) }, journal: this.journal, info: this.info, preloadPath: this.paths.preloadUi, htmlPath: this.paths.renderer, devMode: dev });
    const win = this.windowMgr.create({ soft: true });
    this.views = new ViewManager({ electron: this.e, getWindow: () => win, paths: this.paths, policy: this.policy, devMode: dev });
    this.views.create();
    win.once('ready-to-show', () => win.show());
    this.bus.on('window.close_attempt', () => { if (this.phase === 'running') this.views.sendUi('kiosk:exit:open', {}); else if (['preflight', 'error', 'connecting', 'ended'].includes(this.phase)) this.#quitSoft(); });
  }

  #openStore() {
    const kp = new FileKeyProvider({ dir: this.cfg.dataDir, safeStorage: this.e.safeStorage });
    this.keyStrength = kp.strength;
    return new LogStore({ file: path.join(this.cfg.dataDir, 'kiosk-log.sqlite'), keyProvider: kp });
  }

  #instanceInfo() {
    const macs = Object.values(os.networkInterfaces()).flat().filter((i) => i && !i.internal && i.mac !== '00:00:00:00:00:00').map((i) => i.mac).sort();
    return {
      instanceId: this.instanceId, version: this.version, platform: this.info.id, arch: this.info.arch, osRelease: this.info.release, electron: process.versions.electron || null,
      fingerprint: crypto.createHash('sha256').update([os.hostname(), this.info.cpuModel, this.info.totalMem, ...macs].join('|')).digest('hex').slice(0, 32),
      native: this.native.capabilities?.() || { loaded: false }, keyStorage: this.keyStrength, manifest: this.manifestDoc ? manifestDigest(this.manifestDoc.payload).slice(0, 16) : null, dev: this.cfg.devMode,
    };
  }

  #preLog() {
    if (this.recovered) this.logger.append('kiosk_crash_recovered', { restored: this.recovered.restored.map((r) => r.kind), failed: this.recovered.failed.map((r) => r.kind) });
  }

  async #acceptHandshake(hs) {
    this.hs = hs;
    const payload = this.keyRing.open(hs.policyDoc, { type: 'kiosk-policy' });
    if (payload.sid !== hs.sessionId) throw new KioskError('policy_mismatch', 'Signed policy belongs to another session');
    const examOrigin = new URL(payload.examUrl).origin;
    this.examUrl = payload.examUrl;
    this.examOrigins = new Set([examOrigin, ...(payload.examOrigins || [])]);
    const built = buildPolicy(payload.policy || {}, { examHosts: [...this.examOrigins].map((o) => new URL(o).host), apiHost: this.cfg.apiHost });
    this.policy = built.policy;
    this.policyWarnings = built.warnings;
    this.examTitle = typeof payload.examTitle === 'string' ? payload.examTitle.slice(0, 200) : null;
    this.relaunched = !!hs.relaunch;
    this.mediaHosts = payload.mediaHosts || [];
    this.grants = payload.grants || [];
    this.profile = payload.profile || null;
    this.logger.arm({ logKey: hs.logKey, sessionId: hs.sessionId });
    if (built.warnings.length) this.logger.append('kiosk_preflight_result', { policyWarnings: built.warnings.slice(0, 10) }, { severity: 'info' });
    this.blocklist = new Blocklist({ os: this.info.id });
    if (hs.blocklistDoc) this.blocklist.applySigned(this.keyRing.open(hs.blocklistDoc, { type: 'blocklist' }));
    this.api.persist = { load: () => this.store.getState('counter', 0), save: (n) => { if (n % 20 === 0) this.store.setState('counter', n); } };
    this.#applyPolicyToWindow();
  }

  #applyPolicyToWindow() {
    this.windowMgr.policy = this.policy;
    this.views.policy = this.policy;
  }

  async #maybeUpdate() {
    if (!this.policy.updates.checkOnLaunch || this.cfg.devMode) return;
    try {
      this.updater = new Updater({ api: this.api, keyRing: this.keyRing, info: this.info, currentVersion: this.version, dir: path.join(this.cfg.dataDir, 'updates'), bus: this.bus, logger: this.logger, native: this.native, store: this.store, allowedHosts: this.cfg.allowedUpdateHosts?.length ? this.cfg.allowedUpdateHosts : [this.cfg.apiHost], signerPin: this.cfg.signerPin || null });
      const c = await this.updater.check();
      if (!c.upToDate && c.mandatory) {
        const d = await this.updater.prepare((p) => this.views.sendUi('kiosk:state', { update: p }));
        this.#setPhase('error', { error: `Version ${d.version} must be installed before this exam. Install it and start again.` });
        this.pendingInstall = d;
        throw new KioskError('update_required', `Update ${d.version} is required`);
      }
    } catch (e) {
      if (e.code === 'update_required') throw e;
      this.logger.append('kiosk_update_checked', { failed: e.code || 'error' }); // an unreachable update server never blocks an exam
    }
  }

  // ───────────────────────────── guards (created now, started when the exam starts)
  async #prepareGuards() {
    const common = { policy: this.policy, bus: this.bus, logger: this.logger };
    const { journal, native, info } = this;
    this.accessibility = new AccessibilityAllowlist({ policy: this.policy, grants: this.grants, os: info.id, logger: this.logger, bus: this.bus });
    const g = this.guards;
    g.usb = new UsbMonitor({ ...common, info, native });
    g.clipboard = new ClipboardGuard({ electron: this.e, ...common });
    g.display = new DisplayGuard({ electron: this.e, native, ...common });
    g.workspace = new WorkspaceGuard({ ...common, info, native, journal });
    g.scanner = new ProcessScanner({ ...common, info, blocklist: this.blocklist, native, accessibility: this.accessibility });
    g.clock = new ClockGuard({ ...common, servers: this.cfg.clockServers, httpFallback: [`${this.cfg.apiOrigin}/v1/kiosk/probe?bytes=0`], wall: () => Date.now() });
    g.network = new NetworkWatcher({ ...common, info, probeNetwork: listNetwork, lister: listProcesses, native });
    g.integrity = new IntegrityGuard({ ...common, native, root: this.paths.root, keyRing: this.keyRing, manifestDoc: this.manifestDoc, expectedSigner: this.cfg.signerPin || null, electronApp: this.e.app });
    g.native = new NativeMode({ ...common, info, native, journal });
    g.media = new MediaLock({ ...common });
    this.#wire();
  }

  // ───────────────────────────── reactions to facts
  #wire() {
    const b = this.bus;
    const block = (id, title, message) => { if (this.policy.mode === 'enforce') this.blocks.set(id, { title, message }); };
    b.on('displays.blocking', ({ count, allowed }) => block('display', 'Too many screens', `${count} screens are connected. Disconnect extra monitors, projectors or mirroring until only ${allowed} remains.`));
    b.on('displays.cleared', () => this.blocks.clear('display'));
    b.on('scanner.blocking', ({ name }) => block(`proc:${name}`, 'A prohibited program is open', `Close ${name}. Check the system tray as well.`));
    b.on('scanner.cleared', ({ name }) => this.blocks.clear(`proc:${name}`));
    b.on('usb.attached', ({ action, name, kind }) => { if (action === 'lock' || action === 'block_launch') block('usb', 'A USB device was connected', `Remove ${name || `the ${kind} device`} to continue.`); });
    b.on('usb.cleared', () => this.blocks.clear('usb'));
    b.on('network.blocked', (r) => block('network', 'VPN or proxy detected', `Turn off: ${r.reasons.join('; ')}`));
    b.on('network.clear', () => this.blocks.clear('network'));
    b.on('integrity.failed', ({ findings }) => block('integrity', 'The exam app was modified', findings.map((f) => f.detail).join('; ')));
    b.on('clock.violation', ({ kind, action }) => { if (action === 'lock') { block('clock', 'Your clock changed', 'Turn on automatic date and time, then wait.'); this.#later(12000, () => this.guards.clock.check().then((r) => { if (r.ok && Math.abs(r.offsetMs) <= this.policy.clock.maxSkewMs) this.blocks.clear('clock'); })); } });
    b.on('media.violation', ({ issues }) => block('media', 'Camera or microphone problem', issues.map((i) => i.detail).join('; ')));
    b.on('focus.limit', () => block('focus', 'Too many focus losses', 'An invigilator has been told. Wait for them to continue your exam.'));
    b.on('sync.offline_limit', () => block('offline', 'No connection', 'The exam server has not been reachable for a while. Your work is kept safe. Reconnect to continue.'));
    b.on('sync.online', () => this.blocks.clear('offline'));
    b.on('webview.crashed', () => this.#recoverExamView());
    b.on('heartbeat.session_over', () => this.#sessionOver());
    b.on('blocks.changed', ({ blocked, reasons }) => {
      this.views.sendUi('kiosk:blocks', { reasons });
      this.views.sendExam('exam:paused', { paused: this.paused || blocked });
      this.mediaCmd({ cmd: 'pause_video', on: false });
      if (blocked) this.logger.append('kiosk_preflight_result', { blocks: reasons.map((r) => r.id) }, { severity: 'medium', throttleKey: `blk:${reasons.map((r) => r.id).join(',')}` });
    });
    b.on('log.appended', (r) => { if (['high', 'critical'].includes(r.severity)) this.views.sendUi('kiosk:sync', this.sync?.status()); });
    b.on('accessibility.active', () => this.views.sendUi('kiosk:banner', { id: 'at', level: 'info', text: 'Assistive technology detected and allowed.', ttlMs: 5000 }));
    b.on('shortcut.blocked', ({ combo, workspace }) => { if (workspace) this.views.sendUi('kiosk:banner', { id: 'ws', level: 'warn', text: 'Switching desktops is not allowed during the exam.', ttlMs: 3500 }); void combo; });
    b.on('capture.detected', () => block('capture', 'Screen recording detected', 'Stop screen recording or sharing software.'));
    b.on('bus.fault', (f) => this.logger?.append('kiosk_log_gap', { fault: f.type }, { severity: 'low', throttleKey: `fault:${f.type}` }));
  }

  #later(ms, fn) {
    const t = setTimeout(() => { try { const r = fn(); r?.catch?.(() => {}); } catch { /* best effort */ } }, ms);
    t.unref?.();
    this.timers.push(t);
  }

  #every(ms, fn) {
    const t = setInterval(() => { try { const r = fn(); r?.catch?.(() => {}); } catch { /* best effort */ } }, ms);
    t.unref?.();
    this.timers.push(t);
  }

  #teardownTimers() {
    for (const t of this.timers) { clearTimeout(t); clearInterval(t); }
    this.timers = [];
  }

  // ───────────────────────────── pre-flight
  #preflightDeps() {
    return {
      policy: this.policy, info: this.info, native: this.native, blocklist: this.blocklist, accessibility: this.accessibility, integrity: this.guards.integrity, clockGuard: this.guards.clock, networkWatcher: this.guards.network,
      displayCount: () => this.guards.display.list().length,
      listProcesses: () => listProcesses(this.info, { native: this.native }),
      listUsb: () => listUsbDevices(this.info, { native: this.native }),
      isAdmin: () => this.#isAdmin(),
      measureBandwidth: () => this.#bandwidth(),
      probeMedia: () => this.#probeMedia(),
      get vmResult() { return this._vm; }, set vmResult(v) { this._vm = v; },
    };
  }

  async #isAdmin() {
    if (this.native.isAdmin) return !!this.native.isAdmin();
    if (this.info.id === 'windows') return (await run('net', ['session'])).code === 0;
    return typeof process.getuid === 'function' ? process.getuid() === 0 : null;
  }

  async #bandwidth() {
    try {
      const url = `${this.cfg.apiOrigin}/v1/kiosk/probe?bytes=262144`;
      const rtts = [];
      let bytes = 0;
      const t0 = performance.now();
      for (let i = 0; i < 3; i++) {
        const s = performance.now();
        const res = await fetch(url, { cache: 'no-store' });
        const buf = await res.arrayBuffer();
        bytes += buf.byteLength;
        rtts.push(performance.now() - s);
      }
      const secs = (performance.now() - t0) / 1000;
      return { ok: true, kbps: (bytes * 8) / 1000 / secs, rttMs: Math.min(...rtts) };
    } catch {
      return { ok: false };
    }
  }

  async #ensureMediaWindow() {
    if (this.mediaWindow && !this.mediaWindow.isDestroyed()) return;
    const { BrowserWindow } = this.e;
    this.mediaWindow = new BrowserWindow({ show: false, width: 320, height: 240, skipTaskbar: true, webPreferences: { preload: this.paths.preloadMedia, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, devTools: this.cfg.devMode } });
    this.mediaWindow.webContents.session.setPermissionRequestHandler((_wc, perm, cb) => cb(['media', 'display-capture', 'audioCapture', 'videoCapture'].includes(perm)));
    this.mediaWindow.webContents.session.setDisplayMediaRequestHandler?.(async (_req, cb) => {
      const sources = await this.e.desktopCapturer.getSources({ types: ['screen'] });
      cb(sources.length ? { video: sources[0] } : {});
    });
    await this.mediaWindow.loadFile(path.join(this.paths.renderer, 'media.html'));
    await new Promise((r) => { this.mediaWaiters.set('ready', r); setTimeout(r, 4000); });
  }

  mediaCmd(c) {
    if (this.mediaWindow && !this.mediaWindow.isDestroyed()) this.mediaWindow.webContents.send('media:command', c);
  }

  async #probeMedia() {
    if (!this.policy.media.requireWebcam && !this.policy.media.requireMic) return { ok: true };
    await this.#ensureMediaWindow();
    const r = await new Promise((resolve) => {
      this.mediaWaiters.set('devices', resolve);
      this.mediaCmd({ cmd: 'choose' });
      setTimeout(() => resolve({ ok: false, problems: ['The camera check timed out'] }), 15000);
    });
    this.lastMedia = r;
    if (r.ok) this.guards.media.locked = { video: r.video && { ...r.video, fp: '' }, audio: r.audio && { ...r.audio, fp: '' } };
    for (const x of r.rejected || []) this.logger.append('kiosk_virtual_camera', x, { throttleKey: `vc:${x.label}` });
    return { ok: r.ok, video: r.video, audio: r.audio, problems: r.problems || [] };
  }

  fromMedia(kind, payload) {
    if (kind === 'ready') this.mediaWaiters.get('ready')?.();
    else if (kind === 'devices') this.mediaWaiters.get('devices')?.(payload);
    else if (kind === 'lock_issues') {
      this.logger.append('kiosk_media_changed', { issues: payload.issues.map((i) => i.kind) }, { throttleKey: `ml:${payload.issues.map((i) => i.kind).join()}` });
      this.bus.emit('media.violation', payload);
    } else if (kind === 'lock_ok') this.blocks.clear('media');
    else if (kind === 'stream_state') this.logger.append('kiosk_media_stream_state', payload, { throttleKey: `ms:${payload.kind}:${payload.state}` });
    else if (kind === 'quality') this.logger.append('kiosk_media_stream_state', { quality: payload.tier, lossPct: payload.lossPct, rttMs: payload.rttMs }, { throttleKey: `mq:${payload.tier}` });
    else if (kind === 'screen_failed') this.logger.append('kiosk_media_stream_state', { kind: 'screen', state: 'failed', name: payload.name });
  }

  mediaConfig() {
    return { requireWebcam: this.policy.media.requireWebcam, requireMic: this.policy.media.requireMic, blockVirtual: this.policy.media.blockVirtual, screenStream: this.policy.media.screenStream };
  }

  async mediaApi(method, path, body) {
    if (!['GET', 'POST'].includes(method) || !/^\/v1\/live\/media\/(?:primary_cam|screen|mic)\/(?:open|signals)(?:\?.*)?$/.test(path)) throw new Error('path not allowed');
    return method === 'GET' ? this.api.get(path) : this.api.post(path, body || {});
  }

  async runPreflight(only = null) {
    if (!this.preflight) this.preflight = new PreflightEngine({ deps: this.#preflightDeps(), bus: this.bus, logger: this.logger, clock: { now: () => this.api.now() } });
    const r = await this.preflight.run({ only });
    this.vmResult = this.preflight.d.vmResult;
    this.checks = r.checks;
    this.canStart = r.canStart;
    this.#setPhase('preflight', { checks: r.checks, canStart: r.canStart });
    return r;
  }

  async preflightFix(id) {
    return this.runPreflight([id]);
  }

  // ───────────────────────────── start the exam
  async startExam() {
    if (this.phase === 'running' || this.phase === 'starting') return { ok: false, reason: 'already_started' };
    if (!this.canStart) return { ok: false, reason: 'preflight_failed', message: 'Fix the items marked in red first.' };
    this.#setPhase('starting');
    try {
      const pf = await this.api.preflight({ ticket: this.hs.ticket, report: { ...this.preflight.report(), kiosk: this.#capabilityReport() } });
      if (!pf.ok) throw new KioskError('preflight_refused', pf.message || 'The server did not accept the system check.');
      await this.#lockDown();
      const st = await this.api.start({ ticket: this.hs.ticket, traits: { screen: this.#screenTraits(), kiosk: this.version } });
      this.session = st;
      this.api.setSession(st);
      await this.#runSession();
      this.#setPhase('running', { remainingMs: st.remainingMs });
      await this.views.loadExam(this.examUrl);
      this.views.layout('none');
      this.views.exam.webContents.focus();
      return { ok: true };
    } catch (e) {
      await this.#unlock();
      this.#setPhase('preflight', { checks: this.checks, canStart: this.canStart });
      this.logger.append('kiosk_preflight_result', { startFailed: e.code || 'error' });
      return { ok: false, reason: e.code || 'start_failed', message: e.message };
    }
  }

  #screenTraits() {
    const b = this.e.screen.getPrimaryDisplay().bounds;
    return `${b.width}x${b.height}`;
  }

  #capabilityReport() {
    const c = this.native.capabilities?.() || {};
    return { chrome: process.versions.chrome || null, native: c, shortcuts: this.guards.shortcut?.status(), policyMode: this.policy.mode, keyStorage: this.keyStrength, accessibility: this.accessibility.rendererHints().active };
  }

  async #lockDown() {
    const { guards: g, policy } = this;
    const win = () => this.windowMgr.window;
    await g.native.begin({ examName: 'MEASUR Exam' }).then((r) => { if (r.fatal) throw new KioskError('native_mode', r.message || 'The operating-system exam mode could not start'); });
    await g.workspace.start();
    await this.windowMgr.enforce();
    g.clipboard.start();
    g.capture = new CaptureGuard({ electron: this.e, native: this.native, policy, bus: this.bus, logger: this.logger, info: this.info, getWindow: win });
    g.capture.start();
    g.shortcut = new ShortcutGuard({ electron: this.e, native: this.native, policy, bus: this.bus, logger: this.logger, info: this.info, accessibility: this.accessibility, usb: g.usb, getWebContents: () => this.views.contents() });
    g.shortcut.start();
    this.bus.on('shortcut.blocked', ({ combo }) => { if (/PrintScreen|Shift\+[345]$/.test(combo)) g.capture.noteBlockedKey(combo); });
    g.focus = new FocusGuard({ electron: this.e, policy, bus: this.bus, logger: this.logger, getWindow: win, send: (c, p) => this.views.sendUi(c, p) });
    g.focus.start();
    g.web = new WebviewGuard({ electron: this.e, policy, bus: this.bus, logger: this.logger, getWindow: win, getContents: () => this.views.exam.webContents, examOrigins: [...this.examOrigins] });
    g.web.start();
    g.net = new NetworkGuard({ electron: this.e, policy, bus: this.bus, logger: this.logger, getSession: () => this.views.exam.webContents.session });
    g.net.start();
    await g.display.start();
    await g.usb.start();
    await Promise.allSettled([g.scanner.start(), g.network.start(), g.clock.start(), g.integrity.start()]);
    this.#every(5 * 60000, () => this.#recheckVm());
    this.#every(5 * 60000, () => this.#refreshBlocklist());
  }

  async #recheckVm() {
    if (this.policy.vm.action === 'allow') return;
    const v = judgeVm(scoreVm(await collectVmSignals(this.info, { native: this.native })), this.policy.vm);
    if (v.decision !== 'pass') {
      this.logger.append('kiosk_vm_detected', { vendor: v.vendor, score: v.score, confidence: v.confidence, evidence: v.evidence.slice(0, 5).map((e) => e.source) });
      if (v.decision === 'block' && this.policy.mode === 'enforce') this.blocks.set('vm', { title: 'Virtual machine detected', message: 'Run the exam on a physical computer.' });
    } else this.blocks.clear('vm');
  }

  async #refreshBlocklist() {
    try {
      const r = await this.api.blocklist(this.blocklist.version);
      if (r.doc) this.blocklist.applySigned(this.keyRing.open(r.doc, { type: 'blocklist' }));
    } catch { /* the built-in list stays in force */ }
  }

  async #runSession() {
    const st = this.session;
    this.sync = new SyncQueue({ store: this.store, api: this.api, logger: this.logger, bus: this.bus, sessionIdRef: () => this.sessionId, batchSize: this.policy.telemetry.batchSize, flushMs: this.policy.telemetry.flushMs, clock: { now: () => this.api.now() }, maxOfflineMinutes: this.policy.telemetry.maxOfflineMinutes });
    this.sync.start();
    this.heartbeat = new Heartbeat({ api: this.api, bus: this.bus, intervalSec: Math.max(this.policy.telemetry.heartbeatSec, st.heartbeatSec || 0) || 10, clock: { now: () => this.api.now() }, getState: () => this.#heartbeatState() });
    await this.heartbeat.start();
    this.bus.on('heartbeat.ok', (r) => { if (typeof r.remainingMs === 'number') this.views.sendUi('kiosk:timer', { remainingMs: r.remainingMs }); if (r.plan?.tier) this.mediaCmd({ cmd: 'clamp', tier: r.plan.tier }); });
    this.remote = new RemoteControl({ api: this.api, keyRing: this.keyRing, bus: this.bus, logger: this.logger, sessionIdRef: () => this.sessionId, session: () => this.api.session, policy: this.policy, clock: { now: () => this.api.now() } });
    this.#remoteHandlers();
    this.remote.start();
    if (this.policy.watchdog.enabled && !this.cfg.devMode) {
      this.watchdog = new WatchdogSupervisor({ dataDir: this.cfg.dataDir, bus: this.bus, logger: this.logger, policy: this.policy, apiBase: this.cfg.apiOrigin, instanceId: this.instanceId, getCredentials: () => ({ token: this.api.session.token, signingKey: this.api.session.signingKey, counter: this.api.counter }), execPath: process.execPath, relaunch: { file: process.execPath, args: this.#relaunchArgs() } });
      await this.watchdog.start().catch((e) => this.logger.append('kiosk_watchdog_lost', { why: `start_failed:${e.message}` }));
    }
    this.exit = new ExitPolicy({ keyRing: this.keyRing, api: this.api, logger: this.logger, policy: this.policy, sessionIdRef: () => this.sessionId, instanceId: this.instanceId, clock: { now: () => this.api.now() } });
    this.mediaCmd({ cmd: 'publish' });
    this.#every(60000, () => this.store.purgeSynced(this.sessionId));
  }

  #heartbeatState() {
    return { guards: { window: this.windowMgr.status().fullscreen, shortcuts: !!this.guards.shortcut?.status().nativeHook || !!this.guards.shortcut, scanner: this.guards.scanner.status().running, capture: !!this.guards.capture?.status().protection, clipboard: true, network: !!this.guards.net, watchdog: this.watchdog ? this.watchdog.alive() : false, blocked: this.blocks.blocked }, head: this.logger.head(), focus: this.guards.focus?.status().focused ?? true };
  }

  #remoteHandlers() {
    const r = this.remote;
    const banner = (level) => ({ text }) => { this.views.sendUi('kiosk:banner', { id: `rc-${Date.now()}`, level, text: String(text || '').slice(0, 400) }); return {}; };
    r.handle('warn', banner('warn')).handle('message', banner('info'));
    r.handle('pause', () => { this.paused = true; this.views.sendUi('kiosk:paused', { paused: true }); this.views.sendExam('exam:paused', { paused: true }); this.mediaCmd({ cmd: 'pause_video', on: false }); return {}; });
    r.handle('resume', () => { this.paused = false; this.views.sendUi('kiosk:paused', { paused: false }); this.views.sendExam('exam:paused', { paused: this.blocks.blocked }); return {}; });
    r.handle('lock', () => { this.locked = true; this.views.sendUi('kiosk:lock', { locked: true }); this.views.sendExam('exam:paused', { paused: true }); return {}; });
    r.handle('unlock', () => { this.locked = false; this.blocks.clear('focus'); this.views.sendUi('kiosk:lock', { locked: false }); this.views.sendExam('exam:paused', { paused: this.paused || this.blocks.blocked }); return {}; });
    r.handle('terminate', async (_p, cmd) => { this.logger.append('kiosk_exit_released', { via: 'terminate_command', by: cmd.by ? 'proctor' : undefined }); this.#later(500, () => this.shutdown('terminated')); return {}; });
    r.handle('ping', () => ({ at: this.api.now() }));
    r.handle('refresh_policy', async () => { await this.#refreshBlocklist(); return { blocklist: this.blocklist.version }; });
  }

  // ───────────────────────────── session upkeep
  async renewSession() {
    if (!this.session?.renewSecret) return false;
    try {
      const ts = this.api.now();
      const r = await this.api.renew({ sessionId: this.sessionId, instanceId: this.instanceId, proof: { ts, mac: hmacHex(this.session.renewSecret, `renew|${this.sessionId}|${ts}`) } });
      this.session = { ...this.session, ...r };
      this.api.setSession(r);
      this.views.sendExam('exam:session', { sessionId: this.sessionId });
      return true;
    } catch {
      return false;
    }
  }

  #recoverExamView() {
    if (this.phase !== 'running') return;
    this.logger.append('kiosk_webview_blocked', { what: 'renderer_crash' }, { severity: 'medium' });
    this.views.loadExam(this.examUrl).catch(() => {});
  }

  async #sessionOver() {
    if (this.releasing || this.ended) return;
    const r = await this.exit?.requestExit({ submitted: true });
    if (r?.ok) this.shutdown('session_over');
  }

  // ───────────────────────────── bridges for the exam page
  sessionForExam() {
    if (!this.session) return { ready: false };
    return { ready: true, sessionId: this.sessionId, apiBase: '', kiosk: true, version: this.version, remainingMs: this.session.remainingMs, deadlineAt: this.session.deadlineAt, accessibility: this.accessibility.rendererHints() };
  }

  /** Signed calls for the exam page. The page never sees the token or key. Kiosk-private and media paths are refused. */
  async examRequest(method, path, body) {
    if (!['GET', 'POST', 'PUT'].includes(method)) throw new Error('method not allowed');
    if (!/^\/v1\/live\//.test(path) || /^\/v1\/live\/(?:kiosk|media)\//.test(path) || path.includes('..')) throw new Error('path not allowed');
    return method === 'GET' ? this.api.get(path) : this.api.signedRequest(method, path, body ?? {});
  }

  examFinished(submitted) {
    this.submitted = submitted;
    this.logger.append('kiosk_exit_released', { via: 'exam_finished', submitted }, { severity: 'info' });
    this.#later(300, async () => {
      const r = await this.exit.requestExit({ submitted });
      if (r.ok) this.shutdown('submitted');
      else this.views.sendUi('kiosk:banner', { id: 'fin', level: 'info', text: 'Your exam is finished. Ask your invigilator for the exit code.' });
    });
    return { ok: true };
  }

  fromExamFocus(kind) {
    if (['blur', 'hidden', 'focus', 'visible'].includes(kind)) this.guards.focus?.fromRenderer(kind);
    else if (kind === 'fullscreen_exit') this.windowMgr.assert();
  }

  // ───────────────────────────── exit
  async requestExit() {
    if (!this.exit) return { ok: false, reason: 'not_started' };
    const r = await this.exit.requestExit({ submitted: this.submitted });
    if (r.ok) this.#later(200, () => this.shutdown('exit'));
    return r;
  }

  async exitPin(pin) {
    const r = await this.exit.enterPin(pin);
    if (r.ok) this.#later(200, () => this.shutdown('pin'));
    return r;
  }

  exitCode(code) {
    const r = this.exit.enterCode(code);
    if (r.ok) this.#later(200, () => this.shutdown('code'));
    return r;
  }

  acknowledge() {
    return { ok: true };
  }

  helpText() {
    return 'Ask your invigilator for help.';
  }

  setLanguage(lang) {
    this.lang = lang;
    return { ok: true };
  }

  publicState() {
    return { phase: this.phase, checks: this.checks, canStart: this.canStart, paused: this.paused, locked: this.locked, lang: this.lang, error: this.fatalMessage || null, ...this.#uiExtras() };
  }

  /** What the interface needs to explain the exam to the candidate. Contains no tokens, keys or log data. */
  #uiExtras() {
    return {
      exam: this.examTitle ? { title: this.examTitle } : null,
      rules: this.policy ? describeRules(this.policy) : null,
      version: this.version,
      maxOfflineMinutes: this.policy?.telemetry?.maxOfflineMinutes ?? 15,
      relaunch: !!this.relaunched,
      sessionRef: this.sessionId ? String(this.sessionId).slice(0, 8) : null,
    };
  }

  #setPhase(phase, extra = {}) {
    this.phase = phase;
    this.views?.sendUi('kiosk:state', { phase, paused: this.paused, locked: this.locked, ...this.#uiExtras(), ...extra });
  }

  #fatal(e) {
    this.fatalMessage = e.message;
    this.logger?.append('kiosk_preflight_result', { fatal: e.code || 'error', message: String(e.message).slice(0, 200) }, { severity: 'medium' });
    this.#setPhase('error', { error: e.message, errorKind: e.code || null });
    this.views?.sendUi('kiosk:error', { message: e.message });
  }

  async #unlock() {
    for (const k of ['shortcut', 'focus', 'capture', 'web', 'net']) { try { this.guards[k]?.stop(); } catch { /* ignore */ } }
    this.guards.clipboard?.stop();
    this.guards.display?.stop();
    this.guards.usb?.stop();
    this.guards.scanner?.stop();
    this.guards.network?.stop();
    this.guards.clock?.stop();
    this.guards.integrity?.stop();
    await this.guards.workspace?.stop();
    await this.guards.native?.end();
    await this.windowMgr.release().catch(() => {});
    await this.recovery.restoreAll();
  }

  /** The single way out. Order matters: deliver what is buffered, tell the watchdog the exit is legitimate, release the computer, quit. */
  async shutdown(reason) {
    if (this.releasing) return;
    this.releasing = true;
    this.ended = true;
    this.#teardownTimers();
    try {
      this.views.sendUi('kiosk:ended', { reason });
      this.heartbeat?.stop();
      this.mediaCmd({ cmd: 'stop' });
      this.remote?.stop();
      this.logger.append('kiosk_stopped', { reason, losses: this.guards.focus?.status().losses, blocked: this.guards.net?.status().blocked });
      await this.sync?.drain(10000);
      this.sync?.stop();
      await this.watchdog?.stopClean();
      await this.#unlock();
      await sleep(1500);
      this.recovery.markClean();
      this.store?.close();
    } finally {
      this.mediaWindow?.destroy();
      this.e.app.exit(0);
    }
  }

  #quitSoft() {
    this.releasing = true;
    this.recovery.markClean();
    this.windowMgr.release().finally(() => this.e.app.exit(0));
  }
}

function fs_mkdir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}
