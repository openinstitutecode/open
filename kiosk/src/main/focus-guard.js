// PR005 Focus-Loss Detection & Shielding.
// OS focus events (Windows WM_ACTIVATEAPP / macOS NSApplicationDidResignActiveNotification surface in Electron as window 'blur' and
// app 'browser-window-blur') hide the exam content at once (a CSS shield sent to the page) and log a violation. The window is
// pulled back to the front; content returns when focus is back. The renderer's own visibilitychange is a second source.
export class FocusGuard {
  constructor({ electron, policy, bus, logger, getWindow, send, clock = { now: () => Date.now() } }) {
    this.e = electron;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.getWindow = getWindow;
    this.send = send; // (channel, payload) -> renderer
    this.clock = clock;
    this.lostAt = null;
    this.losses = 0;
    this.totalLostMs = 0;
    this.graceTimer = null;
    this.refocusTimer = null;
    this.shielded = false;
    this.ready = false;
    this.offs = [];
  }

  start() {
    const w = this.getWindow();
    const on = (target, ev, fn) => { target.on(ev, fn); this.offs.push(() => target.removeListener(ev, fn)); };
    on(w, 'blur', () => this.#lost('window_blur'));
    on(w, 'focus', () => this.#regained());
    on(w, 'hide', () => this.#lost('window_hidden'));
    on(w, 'show', () => { if (w.isFocused()) this.#regained(); });
    on(w.webContents, 'did-finish-load', () => { this.ready = true; });
    const { powerMonitor } = this.e;
    if (powerMonitor) {
      for (const ev of ['suspend', 'resume', 'lock-screen', 'unlock-screen']) on(powerMonitor, ev, () => {
        this.logger.append('kiosk_power_event', { event: ev });
        this.bus.emit('power.event', { event: ev });
        if (ev === 'lock-screen' || ev === 'suspend') this.#lost(`power_${ev}`);
        if (ev === 'unlock-screen' || ev === 'resume') setTimeout(() => this.#refocus(), 300);
      });
    }
    this.ready = true;
    if (!w.isFocused()) this.#lost('not_focused_at_start');
  }

  /** Reports from the page (document visibility, window blur inside the page, fullscreen exit). */
  fromRenderer(kind) {
    if (kind === 'hidden' || kind === 'blur') this.#lost(`page_${kind}`);
    else if (kind === 'visible' || kind === 'focus') this.#regained();
  }

  #lost(source) {
    if (this.lostAt !== null || this.policy.mode !== 'enforce' && !this.ready) return;
    this.lostAt = this.clock.now();
    this.losses += 1;
    const grace = this.policy.focus.graceMs;
    const act = () => {
      if (this.lostAt === null) return;
      if (this.policy.focus.hideContent) this.#shield(true);
      this.logger.append('kiosk_focus_lost', { source, count: this.losses, app: this.#frontApp() }, { severity: 'high' });
      this.bus.emit('focus.lost', { source, count: this.losses });
      if (this.policy.focus.maxLossesBeforeLock && this.losses >= this.policy.focus.maxLossesBeforeLock) this.bus.emit('focus.limit', { losses: this.losses });
    };
    if (grace > 0) this.graceTimer = setTimeout(act, grace);
    else act();
    if (this.policy.focus.refocus && this.policy.mode === 'enforce') {
      this.#refocus();
      this.refocusTimer = setInterval(() => this.#refocus(), 400);
      this.refocusTimer.unref?.();
    }
  }

  #frontApp() {
    try { return this.getNative?.()?.frontmostApp?.() || undefined; } catch { return undefined; }
  }

  #regained() {
    if (this.lostAt === null) return;
    clearTimeout(this.graceTimer);
    clearInterval(this.refocusTimer);
    const ms = this.clock.now() - this.lostAt;
    this.lostAt = null;
    this.totalLostMs += ms;
    if (this.shielded) {
      this.#shield(false);
      this.logger.append('kiosk_focus_restored', { lostMs: ms, total: this.totalLostMs });
    }
    this.bus.emit('focus.restored', { lostMs: ms });
  }

  #refocus() {
    const w = this.getWindow();
    if (!w || w.isDestroyed()) return;
    try {
      w.show();
      w.moveTop();
      w.focus();
      this.e.app?.focus?.({ steal: true });
    } catch { /* the window is closing */ }
  }

  #shield(on) {
    this.shielded = on;
    this.send('kiosk:shield', { on, reason: 'focus' });
  }

  status() {
    return { focused: this.lostAt === null, losses: this.losses, totalLostMs: this.totalLostMs, shielded: this.shielded };
  }

  stop() {
    clearTimeout(this.graceTimer);
    clearInterval(this.refocusTimer);
    for (const off of this.offs) off();
    this.offs = [];
  }
}
