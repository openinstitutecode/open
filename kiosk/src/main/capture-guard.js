// PR008 Screen Capture & Recording Block.
// setContentProtection(true) sets WDA_EXCLUDEFROMCAPTURE on Windows 10 2004+ (WDA_MONITOR before that) and NSWindowSharingNone on
// macOS, so screenshots and recorders see a black window. The capture keys (PrintScreen, Cmd+Shift+3/4/5) are blocked by the
// shortcut guard; this guard verifies the protection stayed on and watches for capture software.
export class CaptureGuard {
  constructor({ electron, native, policy, bus, logger, info, getWindow, scanner = null }) {
    this.e = electron;
    this.native = native;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.info = info;
    this.getWindow = getWindow;
    this.scanner = scanner;
    this.timer = null;
    this.verifiedOk = null;
    this.recordingSeen = false;
  }

  start() {
    if (!this.policy.capture.block) return { protected: false };
    const w = this.getWindow();
    w.setContentProtection(true);
    this.verifiedOk = this.verify();
    this.timer = setInterval(() => this.#tick(), 2000);
    this.timer.unref?.();
    if (this.verifiedOk === false) this.logger.append('kiosk_capture_blocked', { kind: 'protection_not_verified' }, { severity: 'high' });
    return { protected: true, verified: this.verifiedOk };
  }

  /** Re-applies protection if something cleared it, and asks the native layer to confirm the window affinity. */
  verify() {
    const w = this.getWindow();
    if (!w || w.isDestroyed()) return null;
    try {
      const h = w.getNativeWindowHandle?.();
      const st = h && this.native.captureProtectionState ? this.native.captureProtectionState(h) : null;
      if (st && st.protected === false) {
        w.setContentProtection(true);
        this.logger.append('kiosk_capture_blocked', { kind: 'protection_was_cleared', state: st }, { severity: 'high', throttleKey: 'cap-cleared' });
        return false;
      }
      return st ? !!st.protected : true;
    } catch {
      return null;
    }
  }

  #tick() {
    this.verifiedOk = this.verify();
    // macOS can tell whether any process is currently capturing the screen (CGWindowList sharing state, ScreenCaptureKit sessions).
    if (this.info.id === 'macos' && this.native.screenRecordingActive) {
      let rec = null;
      try { rec = this.native.screenRecordingActive(); } catch { /* optional */ }
      if (rec?.active && !this.recordingSeen) {
        this.recordingSeen = true;
        this.logger.append('kiosk_capture_detected', { by: rec.by || 'unknown' });
        this.bus.emit('capture.detected', rec);
      } else if (rec && !rec.active) this.recordingSeen = false;
    }
  }

  /** Called by the shortcut guard when a capture key was swallowed. */
  noteBlockedKey(combo) {
    this.logger.append('kiosk_capture_blocked', { kind: 'key', combo }, { throttleKey: `cap:${combo}` });
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    const w = this.getWindow?.();
    if (w && !w.isDestroyed()) w.setContentProtection(false);
  }

  status() {
    return { protection: this.policy.capture.block, verified: this.verifiedOk, recordingSeen: this.recordingSeen };
  }
}
