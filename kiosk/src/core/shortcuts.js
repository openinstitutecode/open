// PR007 shortcut rules (pure). `combo` strings look like "Ctrl+Shift+Esc", modifiers in the fixed order Ctrl, Alt, Shift, Meta.
// On macOS "Cmd" is reported as Meta. The tables below are what the native hooks swallow at OS level and what the window and page
// guards swallow again at application level (defence in depth: a missing native addon leaves the JavaScript layers in place).

export const MODS = ['Ctrl', 'Alt', 'Shift', 'Meta'];

const KEY_ALIASES = { escape: 'Esc', esc: 'Esc', del: 'Delete', ' ': 'Space', spacebar: 'Space', arrowleft: 'Left', arrowright: 'Right', arrowup: 'Up', arrowdown: 'Down', pageup: 'PageUp', pagedown: 'PageDown', os: 'Meta', win: 'Meta', windows: 'Meta', cmd: 'Meta', command: 'Meta', super: 'Meta', control: 'Ctrl', option: 'Alt', altgraph: 'Alt', printscreen: 'PrintScreen', snapshot: 'PrintScreen', prtsc: 'PrintScreen' };

export function normalizeKey(k) {
  const s = String(k ?? '');
  if (s.length === 1) return /[a-z]/i.test(s) ? s.toUpperCase() : s;
  return KEY_ALIASES[s.toLowerCase()] || (/^f\d{1,2}$/i.test(s) ? s.toUpperCase() : s[0].toUpperCase() + s.slice(1));
}

export function comboOf({ key, control = false, ctrl = false, alt = false, shift = false, meta = false }) {
  const k = normalizeKey(key);
  const mods = [];
  if (control || ctrl) mods.push('Ctrl');
  if (alt) mods.push('Alt');
  if (shift) mods.push('Shift');
  if (meta) mods.push('Meta');
  if (MODS.includes(k)) return mods.includes(k) ? mods.join('+') : [...mods, k].join('+'); // a lone modifier press
  return [...mods, k].join('+');
}

export function parseCombo(c) {
  const parts = String(c).split('+').map((p) => normalizeKey(p.trim()));
  const key = parts.pop();
  return { mods: new Set(parts), key };
}

const F_KEYS = Array.from({ length: 24 }, (_, i) => `F${i + 1}`);

/** Always blocked, whatever the policy says. */
export const ALWAYS_BLOCKED = {
  windows: ['Alt+Tab', 'Alt+Shift+Tab', 'Ctrl+Alt+Tab', 'Alt+Esc', 'Alt+F4', 'Ctrl+Esc', 'Ctrl+Shift+Esc', 'Alt+Space', 'Alt+Enter', 'Meta', 'Meta+Tab', 'Meta+D', 'Meta+E', 'Meta+R', 'Meta+L', 'Meta+M', 'Meta+S', 'Meta+V', 'Meta+X', 'Meta+A', 'Meta+N', 'Meta+W', 'Meta+G', 'Meta+H', 'Meta+I', 'Meta+K', 'Meta+P', 'Meta+Shift+S', 'Meta+Shift+Left', 'Meta+Shift+Right', 'Meta+Ctrl+D', 'Meta+Ctrl+F4', 'Meta+Ctrl+Left', 'Meta+Ctrl+Right', 'Meta+Up', 'Meta+Down', 'Meta+Left', 'Meta+Right', 'Meta+Space', 'Meta+Comma', 'Meta+Period', 'Meta+Home', 'Meta+Plus', 'Meta+Minus', 'Ctrl+Alt+Delete', 'PrintScreen', 'Alt+PrintScreen', 'Meta+PrintScreen', 'Meta+Alt+R', 'Meta+Alt+G', 'Meta+Alt+PrintScreen', 'Ctrl+Shift+Meta+Alt', 'Apps', 'Menu', 'BrowserBack', 'BrowserForward', 'BrowserHome', 'BrowserSearch', 'BrowserFavorites', 'LaunchMail', 'LaunchApp1', 'LaunchApp2', 'LaunchMediaSelect', 'Sleep', 'Help'],
  macos: ['Meta+Tab', 'Meta+Shift+Tab', 'Meta+Space', 'Meta+Alt+Space', 'Meta+Q', 'Meta+H', 'Meta+Alt+H', 'Meta+M', 'Meta+Alt+M', 'Meta+W', 'Meta+Alt+Esc', 'Meta+Shift+3', 'Meta+Shift+4', 'Meta+Shift+5', 'Meta+Shift+6', 'Meta+Ctrl+Shift+3', 'Meta+Ctrl+Shift+4', 'Meta+Ctrl+Q', 'Meta+Ctrl+Space', 'Meta+Ctrl+F', 'Meta+Ctrl+Shift+Q', 'Meta+Shift+Q', 'Meta+Alt+D', 'Meta+Shift+H', 'Meta+Shift+A', 'Meta+Shift+N', 'Meta+Shift+G', 'Meta+Shift+.', 'Meta+Shift+/', 'Ctrl+Up', 'Ctrl+Down', 'Ctrl+Left', 'Ctrl+Right', 'Ctrl+1', 'Ctrl+2', 'Ctrl+3', 'Ctrl+4', 'Meta+`', 'Meta+Shift+`', 'Meta+,', 'Meta+N', 'Meta+T', 'Meta+O', 'Meta+S', 'Meta+P', 'Meta+L', 'Meta+Alt+L', 'Meta+Alt+Ctrl+8', 'Meta+Alt+F5', 'Ctrl+Meta+Alt+8', 'Fn', 'Fn+F', 'Fn+E', 'Fn+A', 'Fn+H', 'Fn+C', 'Fn+N', 'Fn+Q', 'MissionControl', 'Launchpad', 'Eject', 'MediaPlayPause', 'Help', 'Power'],
  linux: ['Alt+Tab', 'Alt+Shift+Tab', 'Alt+F4', 'Alt+F2', 'Alt+Esc', 'Meta', 'Meta+Tab', 'Meta+D', 'Meta+L', 'Ctrl+Alt+T', 'Ctrl+Alt+Left', 'Ctrl+Alt+Right', 'Ctrl+Alt+Delete', 'Ctrl+Alt+F1', 'Ctrl+Alt+F2', 'Ctrl+Alt+F3', 'Ctrl+Alt+F4', 'PrintScreen', 'Shift+PrintScreen', 'Alt+PrintScreen'],
};

/** Blocked inside the exam view on every platform (browser features the page must not offer). */
export const APP_BLOCKED = ['Ctrl+P', 'Meta+P', 'Ctrl+S', 'Meta+S', 'Ctrl+O', 'Meta+O', 'Ctrl+N', 'Ctrl+Shift+N', 'Ctrl+T', 'Ctrl+Shift+T', 'Ctrl+W', 'Ctrl+Shift+W', 'Ctrl+Tab', 'Ctrl+Shift+Tab', 'Ctrl+PageUp', 'Ctrl+PageDown', 'Ctrl+L', 'Ctrl+K', 'Ctrl+E', 'Ctrl+D', 'Ctrl+Shift+D', 'Ctrl+H', 'Ctrl+J', 'Ctrl+F', 'Ctrl+G', 'Ctrl+U', 'Ctrl+Shift+I', 'Ctrl+Shift+J', 'Ctrl+Shift+C', 'Meta+Alt+I', 'Meta+Alt+J', 'Meta+Alt+C', 'Meta+Alt+U', 'Ctrl+Shift+Delete', 'Ctrl+Shift+B', 'Ctrl+Shift+O', 'Ctrl+Shift+M', 'Ctrl+Shift+A', 'Ctrl+Shift+R', 'Ctrl+Shift+P', 'Ctrl+Shift+S', 'Ctrl+Shift+E', 'Ctrl+Shift+X', 'Ctrl+Shift+L', 'Ctrl+Shift+Y', 'Alt+Left', 'Alt+Right', 'Alt+Home', 'Alt+D', 'Alt+E', 'Alt+F', 'Alt+Z', 'Meta+Left', 'Meta+Right', 'Meta+[', 'Meta+]', 'Meta+R', 'Meta+Shift+R', 'Meta+L', 'Meta+F', 'Meta+G', 'Meta+D', 'Meta+Y', 'Meta+Alt+B', 'Shift+F10', 'Shift+Delete', 'Ctrl+Insert', 'Shift+Insert', 'Ctrl+Alt+Shift'];

export const RELOAD_KEYS = ['F5', 'Ctrl+R', 'Ctrl+F5', 'Ctrl+Shift+F5', 'Shift+F5', 'Meta+R'];
export const ZOOM_KEYS = ['Ctrl+Plus', 'Ctrl+=', 'Ctrl+-', 'Ctrl+Minus', 'Ctrl+0', 'Meta+=', 'Meta+-', 'Meta+0', 'Meta+Plus', 'Meta+Minus'];
export const CLIPBOARD_KEYS = ['Ctrl+C', 'Ctrl+X', 'Ctrl+V', 'Meta+C', 'Meta+X', 'Meta+V', 'Ctrl+Insert', 'Shift+Insert', 'Shift+Delete', 'Ctrl+Shift+V', 'Meta+Shift+V', 'Meta+Alt+V'];

const setOf = (a) => new Set(a.map((c) => comboOf(parseComboLoose(c))));
function parseComboLoose(c) {
  const { mods, key } = parseCombo(c);
  return { key, ctrl: mods.has('Ctrl'), alt: mods.has('Alt'), shift: mods.has('Shift'), meta: mods.has('Meta') };
}

/**
 * Builds the decision function for a platform and policy. `extraAllowed` are combos an approved assistive technology needs.
 * Returns { check(combo) -> { blocked, reason }, hookList() -> combos for the native hook }.
 */
export function buildShortcutRules({ platformId, policy, extraAllowed = [] }) {
  const sc = policy.shortcuts;
  const always = setOf(ALWAYS_BLOCKED[platformId] || ALWAYS_BLOCKED.linux);
  const app = setOf(APP_BLOCKED);
  const reload = setOf(RELOAD_KEYS);
  const zoom = setOf(ZOOM_KEYS);
  const clip = setOf(CLIPBOARD_KEYS);
  const extra = setOf(sc.extraBlocked || []);
  const allowed = setOf([...(sc.allowed || []), ...extraAllowed]);
  const fkeys = new Set(F_KEYS);

  function check(combo) {
    if (!sc.enabled) return { blocked: false };
    const c = comboOf(parseComboLoose(combo));
    if (allowed.has(c) && !always.has(c)) return { blocked: false };
    if (always.has(c)) return { blocked: true, reason: 'system' };
    const { key, mods } = parseCombo(c);
    if (mods.has('Meta') && platformId === 'windows') return { blocked: true, reason: 'system' }; // every Win-key combination
    if (extra.has(c)) return { blocked: true, reason: 'policy' };
    if (sc.blockFunctionKeys && fkeys.has(key) && !(mods.size === 0 && key === 'F5' && policy.webview.reload === 'allow')) return { blocked: true, reason: 'function_key' };
    if (app.has(c)) return { blocked: true, reason: 'application' };
    if (reload.has(c) && policy.webview.reload === 'block') return { blocked: true, reason: 'reload' };
    if (zoom.has(c) && policy.webview.zoom === 'block') return { blocked: true, reason: 'zoom' };
    if (clip.has(c) && policy.clipboard.mode === 'block') return { blocked: true, reason: 'clipboard' };
    return { blocked: false };
  }

  const hookList = () => {
    const out = new Set([...always, ...extra]);
    if (sc.blockFunctionKeys) for (const f of fkeys) out.add(f);
    return [...out].filter((c) => !allowed.has(c));
  };
  return { check, hookList, comboOf: (e) => comboOf(e) };
}

/** Shortcuts that switch desktops or Spaces: counted separately so the log says "workspace switch" and not just "shortcut". */
export const WORKSPACE_COMBOS = new Set(['Meta+Tab', 'Meta+Ctrl+D', 'Meta+Ctrl+Left', 'Meta+Ctrl+Right', 'Meta+Ctrl+F4', 'Ctrl+Up', 'Ctrl+Down', 'Ctrl+Left', 'Ctrl+Right', 'Ctrl+Alt+Left', 'Ctrl+Alt+Right', 'MissionControl', 'Launchpad'].map((c) => comboOf(parseComboLoose(c))));
export const isWorkspaceCombo = (c) => WORKSPACE_COMBOS.has(comboOf(parseComboLoose(c)));
