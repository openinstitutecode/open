// Loads the compiled native addon (native/build/Release/measur_native.node) when it exists. Every function the rest of the kiosk
// uses is reached through this object, so a missing addon degrades to the JavaScript-level guards instead of crashing.
// `capabilities` tells the controller exactly which OS-level protections are active; the controller reports that to the server.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

export const NATIVE_FUNCTIONS = [
  'installKeyboardHook', 'removeKeyboardHook', 'setTaskbarVisible', 'setPresentationOptions', 'setTopmost', 'setGestureBlocking',
  'startAssessment', 'endAssessment', 'listProcesses', 'killProcess', 'listUsb', 'watchUsb', 'vmSignals', 'debuggerPresent', 'listModules',
  'verifyCodeSignature', 'listListeners', 'isAdmin', 'displays', 'screenRecordingActive', 'captureProtectionState', 'frontmostApp',
];

export function loadNative({ root, platform = process.platform, requireFn = createRequire(import.meta.url), log = () => {} } = {}) {
  const candidates = [path.join(root, 'native', 'build', 'Release', 'measur_native.node'), path.join(root, '..', 'native', 'build', 'Release', 'measur_native.node'), path.join(process.resourcesPath || root, 'measur_native.node')];
  for (const c of candidates) {
    if (!fs.existsSync(c)) continue;
    try {
      const addon = requireFn(c);
      const missing = NATIVE_FUNCTIONS.filter((f) => typeof addon[f] !== 'function' && !isExpectedMissing(f, platform));
      if (missing.length) log(`native addon is missing: ${missing.join(', ')}`);
      return wrap(addon, platform, c);
    } catch (e) {
      log(`native addon failed to load: ${e.message}`);
    }
  }
  return wrap(null, platform, null);
}

// Some calls only exist on one platform; their absence on the other is not an error.
const WIN_ONLY = ['setTaskbarVisible', 'setGestureBlocking', 'listModules'];
const MAC_ONLY = ['setPresentationOptions', 'startAssessment', 'endAssessment', 'screenRecordingActive', 'frontmostApp'];
const isExpectedMissing = (f, platform) => (platform !== 'win32' && WIN_ONLY.includes(f)) || (platform !== 'darwin' && MAC_ONLY.includes(f));

export function wrap(addon, platform, file) {
  const has = (f) => !!addon && typeof addon[f] === 'function';
  const out = { loaded: !!addon, file, platform };
  for (const f of NATIVE_FUNCTIONS) {
    if (has(f)) out[f] = (...a) => addon[f](...a);
  }
  out.capabilities = () => ({
    loaded: !!addon,
    keyboardHook: has('installKeyboardHook'),
    systemUiLock: has('setTaskbarVisible') || has('setPresentationOptions'),
    assessmentSession: has('startAssessment'),
    processList: has('listProcesses'),
    usbEvents: has('watchUsb'),
    vmSignals: has('vmSignals'),
    antiDebug: has('debuggerPresent'),
    moduleScan: has('listModules'),
    codeSignature: has('verifyCodeSignature'),
    gestures: has('setGestureBlocking') || has('setPresentationOptions'),
  });
  return out;
}

/** A stand-in used by tests and by development runs without a build toolchain. Records every call. */
export function fakeNative(overrides = {}) {
  const calls = [];
  const rec = (name, ret) => (...a) => { calls.push({ name, args: a }); return typeof ret === 'function' ? ret(...a) : ret; };
  const base = {
    loaded: true,
    calls,
    installKeyboardHook: rec('installKeyboardHook', true),
    removeKeyboardHook: rec('removeKeyboardHook', true),
    setTaskbarVisible: rec('setTaskbarVisible', true),
    setPresentationOptions: rec('setPresentationOptions', true),
    setTopmost: rec('setTopmost', true),
    setGestureBlocking: rec('setGestureBlocking', true),
    startAssessment: rec('startAssessment', true),
    endAssessment: rec('endAssessment', true),
    killProcess: rec('killProcess', true),
    verifyCodeSignature: rec('verifyCodeSignature', { valid: true, signer: 'MEASUR' }),
    isAdmin: rec('isAdmin', false),
    capabilities: () => ({ loaded: true, keyboardHook: true, systemUiLock: true, assessmentSession: true, processList: true, usbEvents: true, vmSignals: true, antiDebug: true, moduleScan: true, codeSignature: true, gestures: true }),
  };
  return { ...base, ...overrides };
}
