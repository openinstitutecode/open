// PR009 Clipboard Purge & Lock. The clipboard is wiped when the session starts and again when it ends. During the exam it is
// cleared on a timer and whenever the window gains focus (something may have been copied elsewhere), and copy, cut and paste events
// inside the page are blocked according to policy: block (nothing), within_exam (the page may paste text it copied itself), allow.
// The kiosk never reads clipboard contents; it only checks that the clipboard is non-empty and clears it.
export class ClipboardGuard {
  constructor({ electron, policy, bus, logger }) {
    this.clipboard = electron.clipboard;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.timer = null;
    this.clears = 0;
    this.blocked = 0;
    this.inExam = null; // text the exam page itself placed on the clipboard (within_exam mode)
  }

  #hasContent() {
    try {
      return this.clipboard.availableFormats().length > 0;
    } catch {
      return true;
    }
  }

  purge(reason = 'timer') {
    if (this.policy.clipboard.mode === 'allow') return false;
    if (this.policy.clipboard.mode === 'within_exam' && this.inExam !== null && reason === 'timer') {
      // Keep only what the exam page put there; anything else is removed.
      let cur = '';
      try { cur = this.clipboard.readText(); } catch { /* unreadable: treat as foreign */ }
      if (cur === this.inExam) return false;
    }
    if (!this.#hasContent()) return false;
    try {
      this.clipboard.clear();
    } catch {
      return false;
    }
    this.clears += 1;
    this.inExam = null;
    if (reason !== 'timer') this.logger.append('kiosk_clipboard_cleared', { reason }, { throttleKey: `clip:${reason}` });
    else if (this.clears % 20 === 1) this.logger.append('kiosk_clipboard_cleared', { reason, total: this.clears }, { throttleKey: 'clip:timer' });
    return true;
  }

  start() {
    this.purge('session_start');
    if (this.policy.clipboard.mode === 'allow') return;
    this.timer = setInterval(() => this.purge('timer'), this.policy.clipboard.purgeIntervalMs);
    this.timer.unref?.();
  }

  /** Renderer reports: { action: 'copy'|'cut'|'paste', text? (within_exam only, from the exam's own answer fields), target } */
  fromRenderer({ action, text, target } = {}) {
    const mode = this.policy.clipboard.mode;
    if (mode === 'allow') return { allow: true };
    if (mode === 'within_exam' && target === 'answer') {
      if ((action === 'copy' || action === 'cut') && typeof text === 'string' && text.length <= 20000) {
        this.inExam = text;
        try { this.clipboard.writeText(text); } catch { /* ignore */ }
        return { allow: true };
      }
      if (action === 'paste' && this.inExam !== null) return { allow: true, text: this.inExam };
    }
    this.blocked += 1;
    this.logger.append('kiosk_clipboard_blocked', { action, target: target || 'exam' }, { throttleKey: `cb:${action}` });
    this.bus.emit('clipboard.blocked', { action });
    return { allow: false };
  }

  onFocus() {
    this.purge('focus');
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.inExam = null;
    try { this.clipboard.clear(); } catch { /* ignore */ }
  }

  status() {
    return { mode: this.policy.clipboard.mode, clears: this.clears, blocked: this.blocked };
  }
}
