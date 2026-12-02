// PR012 Approved Accessibility Whitelist.
// Screen readers and magnifiers must keep working during a lockdown exam (many institutions are legally required to allow them).
// The rule is narrow: an approved tool is exempt from the process scanner and may use the accessibility tree, but the lockdown
// keys stay blocked. Whether a tool is approved comes from policy, and from the candidate's recorded accommodation on the server.
import { norm } from './blocklist.js';

export const KNOWN_AT = [
  { id: 'nvda', names: ['nvda', 'nvda_slave', 'nvda_noUIAccess', 'nvda_uiAccess'], platform: 'windows', kind: 'screen_reader' },
  { id: 'jaws', names: ['jfw', 'jhook', 'jaws', 'fsdomsrv', 'jfwui', 'jawsui'], platform: 'windows', kind: 'screen_reader' },
  { id: 'narrator', names: ['narrator', 'narratorquickstart', 'screenreader'], platform: 'windows', kind: 'screen_reader' },
  { id: 'voiceover', names: ['voiceover', 'voiceoverutility', 'vod', 'voiceover.app', 'universalaccessd', 'accessibility-bridge'], platform: 'macos', kind: 'screen_reader' },
  { id: 'zoomtext', names: ['zoomtext', 'zt', 'zoomtext64', 'ztdaemon'], platform: 'windows', kind: 'magnifier' },
  { id: 'magnifier', names: ['magnify', 'magnifier'], platform: 'windows', kind: 'magnifier' },
  { id: 'dragon', names: ['natspeak', 'dragonbar', 'dragon', 'dragonnaturallyspeaking', 'dragon professional'], platform: 'windows', kind: 'dictation' },
  { id: 'dictation', names: ['speechrecognition', 'speechrecognitiond', 'dictationd', 'sirikit'], platform: 'macos', kind: 'dictation' },
  { id: 'orca', names: ['orca', 'speech-dispatcher', 'brltty', 'espeak', 'espeak-ng'], platform: 'linux', kind: 'screen_reader' },
  { id: 'osk', names: ['osk', 'osk.exe', 'accessibilitykeyboard'], platform: 'windows', kind: 'on_screen_keyboard' },
  { id: 'braille', names: ['brailleback', 'brailledisplay', 'brltty', 'braille display driver'], platform: 'any', kind: 'braille' },
];

export class AccessibilityAllowlist {
  /**
   * @param policy   kiosk policy (accessibility.allow, accessibility.tools)
   * @param grants   tools the server says THIS candidate may use (from the recorded accommodation), e.g. ['nvda']
   */
  constructor({ policy, grants = [], os = 'windows', logger = null, bus = null }) {
    this.policy = policy;
    this.os = os;
    this.logger = logger;
    this.bus = bus;
    this.grants = new Set(grants.map(norm));
    this.seen = new Set();
    this.names = new Map();
    this.#rebuild();
  }

  setGrants(grants) {
    this.grants = new Set(grants.map(norm));
    this.#rebuild();
  }

  #rebuild() {
    this.names.clear();
    if (!this.policy.accessibility.allow) return;
    const wanted = new Set([...this.policy.accessibility.tools, ...this.grants].map(norm));
    for (const t of KNOWN_AT) {
      if (t.platform !== 'any' && t.platform !== this.os) continue;
      if (!wanted.has(t.id)) continue;
      for (const n of t.names) this.names.set(norm(n), t);
    }
  }

  isApproved(proc) {
    const t = this.names.get(norm(proc.name));
    if (!t) return false;
    if (!this.seen.has(t.id)) {
      this.seen.add(t.id);
      if (this.policy.accessibility.logUse) this.logger?.append('kiosk_accessibility_active', { tool: t.id, kind: t.kind });
      this.bus?.emit('accessibility.active', { tool: t.id, kind: t.kind });
    }
    return true;
  }

  /**
   * Keys an approved screen reader needs even though they are normally swallowed. Only returned while an approved reader is
   * actually running; the lockdown keys (Alt+Tab, Win/Cmd, Ctrl+Alt+Del, PrintScreen) are never in this set.
   */
  allowedModifierKeys() {
    if (!this.seen.size) return [];
    const kinds = new Set(KNOWN_AT.filter((t) => this.seen.has(t.id)).map((t) => t.kind));
    const keys = [];
    if (kinds.has('screen_reader')) keys.push('Insert', 'CapsLock', 'NumpadInsert', 'Control+Option');
    if (kinds.has('magnifier')) keys.push('Control+Alt');
    return keys;
  }

  /** Screen-reader-only content hooks the renderer needs: aria-live region id and the focus-trap exceptions. */
  rendererHints() {
    return { ariaLive: this.seen.size > 0 || this.grants.size > 0, active: [...this.seen], allowTextSelection: this.seen.has('dragon') || this.seen.has('dictation') };
  }
}
