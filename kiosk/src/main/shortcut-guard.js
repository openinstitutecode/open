// PR007 Low-Level Keyboard Hook (+ PR004 workspace switching).
// Layer 1 native: WH_KEYBOARD_LL (Windows) / CGEventTap (macOS) swallow combinations before the OS sees them.
// Layer 2 window: before-input-event on the exam window cancels anything the native layer missed or the addon is absent.
// Layer 3 global: Electron globalShortcut registers what it can as a last resort.
// Every blocked press is logged (throttled), and workspace-switching combos are logged as such.
import { buildShortcutRules, comboOf, isWorkspaceCombo } from '../core/shortcuts.js';

export class ShortcutGuard {
  constructor({ electron, native, policy, bus, logger, info, accessibility = null, usb = null, getWebContents }) {
    this.e = electron;
    this.native = native;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.info = info;
    this.accessibility = accessibility;
    this.usb = usb;
    this.getWebContents = getWebContents;
    this.rules = null;
    this.hookOn = false;
    this.registered = [];
    this.blockedCount = 0;
    this.listener = null;
  }

  #rebuild() {
    this.rules = buildShortcutRules({ platformId: this.info.id, policy: this.policy, extraAllowed: this.accessibility?.allowedModifierKeys() || [] });
  }

  start() {
    this.#rebuild();
    this.listener = (event, input) => {
      if (input.type !== 'keyDown' && input.type !== 'rawKeyDown') return;
      this.usb?.noteKey();
      const combo = comboOf({ key: input.key, control: input.control, alt: input.alt, shift: input.shift, meta: input.meta });
      const d = this.rules.check(combo);
      if (d.blocked) {
        event.preventDefault();
        this.#blocked(combo, d.reason, 'window');
      }
    };
    this.attached = this.getWebContents(); // exam view and UI view both get the same listener
    for (const wc of this.attached) wc.on('before-input-event', this.listener);
    this.#startHook();
    this.#registerGlobals();
    this.accessibility && this.bus.on('accessibility.active', () => { this.#rebuild(); this.#startHook(); });
    return { native: this.hookOn, globals: this.registered.length };
  }

  #startHook() {
    if (!this.native.installKeyboardHook) return;
    if (this.hookOn) this.native.removeKeyboardHook();
    try {
      this.hookOn = !!this.native.installKeyboardHook({ block: this.rules.hookList(), swallowUnknownSystemKeys: true }, (ev) => {
        this.#blocked(ev.combo, 'system', 'native', ev);
      });
    } catch (e) {
      this.hookOn = false;
      this.logger.append('kiosk_native_mode_failed', { reason: 'keyboard_hook', message: String(e.message) });
    }
  }

  #registerGlobals() {
    const { globalShortcut } = this.e;
    if (!globalShortcut) return;
    const want = ['F1', 'F3', 'F5', 'F11', 'F12', 'CommandOrControl+Shift+I', 'CommandOrControl+R', 'CommandOrControl+W', 'CommandOrControl+P', 'CommandOrControl+Shift+Esc', 'Alt+F4', 'CommandOrControl+Q'];
    for (const acc of want) {
      try {
        if (globalShortcut.register(acc, () => this.#blocked(acc.replace('CommandOrControl', this.info.id === 'macos' ? 'Meta' : 'Ctrl'), 'global', 'global'))) this.registered.push(acc);
      } catch { /* the OS refused this accelerator; the other layers still cover it */ }
    }
  }

  #blocked(combo, reason, layer, ev = {}) {
    this.blockedCount += 1;
    const workspace = isWorkspaceCombo(combo);
    this.logger.append(workspace ? 'kiosk_workspace_switch' : 'kiosk_shortcut_blocked', { combo, reason, layer, ...(ev.injected ? { injected: true } : {}) }, { throttleKey: `sc:${combo}` });
    this.bus.emit('shortcut.blocked', { combo, reason, layer, workspace });
  }

  /** Test hook and diagnostics: would this key be blocked? */
  wouldBlock(combo) {
    return this.rules.check(combo);
  }

  stop() {
    for (const wc of this.attached || []) if (this.listener && !wc.isDestroyed?.()) wc.removeListener('before-input-event', this.listener);
    for (const acc of this.registered) { try { this.e.globalShortcut.unregister(acc); } catch { /* gone */ } }
    this.registered = [];
    if (this.hookOn) { try { this.native.removeKeyboardHook(); } catch { /* ignore */ } }
    this.hookOn = false;
  }

  status() {
    return { nativeHook: this.hookOn, globals: this.registered.length, blocked: this.blockedCount };
  }
}
