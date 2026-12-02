// Turns the server's frozen exam policy into the kiosk's enforcement plan. Server fields from the SEB-era `lockdown` block
// (urlAllowlist, clipboard, virtualMachines, screenCapture, prohibitedApps, navigation) are honoured, and `lockdown.kiosk` adds
// the kiosk-only settings. Unknown or invalid values fall back to the strict default and are reported as warnings.
import { clone, deepFreeze, merge, isPlainObject, clamp } from './util.js';

export const DEFAULT_POLICY = {
  mode: 'enforce', // 'monitor' records everything and blocks nothing (lab trials only; the server refuses it for high-stakes exams)
  window: { alwaysOnTop: true, blockMinimize: true, blockResize: true, level: 'screen-saver', hideChrome: true },
  nativeMode: { use: true, windowsTakeATest: false, requireOnMac: false },
  displays: { max: 1, action: 'block', recheckMs: 2000 },
  workspace: { blockSwitching: true, blockGestures: true },
  focus: { hideContent: true, graceMs: 0, refocus: true, maxLossesBeforeLock: 0 },
  exit: { requireToken: true, allowPin: true, pinAttempts: 3, pinLockMs: 120000 },
  shortcuts: { enabled: true, blockFunctionKeys: true, extraBlocked: [], allowed: [] },
  capture: { block: true, blackout: true, detectRecorders: true },
  clipboard: { mode: 'block', purgeIntervalMs: 1500 }, // block | within_exam | allow
  input: { contextMenu: 'block', dragDrop: 'block', selection: 'allow' },
  usb: { monitor: true, action: 'flag', allowHid: true, storage: 'flag', hidBurstMsPerKey: 25 },
  accessibility: { allow: true, tools: ['nvda', 'jaws', 'voiceover', 'narrator', 'zoomtext', 'dragon'], logUse: true },
  vm: { action: 'block', minScoreToBlock: 60, allowTestLabs: false },
  processes: { intervalMs: 3000, action: 'terminate', extraBlocked: [], allow: [], graceMs: 0, strikesBeforeFlag: 1 },
  watchdog: { enabled: true, intervalMs: 2000, missedBeats: 3 },
  integrity: { antiDebug: true, verifyFiles: true, blockInjection: true, intervalMs: 10000 },
  webview: { devTools: 'block', navigation: 'block', newWindows: 'block', autofill: 'block', zoom: 'allow', reload: 'block' },
  clock: { maxSkewMs: 120000, intervalMs: 300000, action: 'flag' },
  network: { allow: [], vpn: 'flag', proxy: 'flag', dnsPin: false, checkMs: 15000 },
  media: { lockDevices: true, blockVirtual: true, requireWebcam: true, requireMic: true, screenStream: true },
  preflight: { minBandwidthKbps: 500, requireAdminOff: false, minOs: { windows: '10.0.17763', macos: '12.0' } },
  telemetry: { heartbeatSec: 10, batchSize: 50, flushMs: 5000, maxBuffered: 20000, maxOfflineMinutes: 15 },
  remote: { enabled: true, pollMs: 5000, wsReconnectMs: 3000 },
  updates: { checkOnLaunch: true, minVersion: '1.0.0' },
};

const ENUMS = {
  mode: ['enforce', 'monitor'],
  'window.level': ['floating', 'screen-saver', 'pop-up-menu', 'status'],
  'displays.action': ['block', 'blackout', 'flag'],
  'clipboard.mode': ['block', 'within_exam', 'allow'],
  'input.contextMenu': ['block', 'allow'],
  'input.dragDrop': ['block', 'allow'],
  'usb.action': ['flag', 'block_launch', 'lock'],
  'usb.storage': ['flag', 'block_launch', 'lock', 'allow'],
  'vm.action': ['block', 'flag', 'allow'],
  'processes.action': ['terminate', 'block', 'flag'],
  'webview.devTools': ['block', 'allow'],
  'webview.navigation': ['block', 'allow'],
  'webview.newWindows': ['block', 'allow'],
  'webview.autofill': ['block', 'allow'],
  'webview.zoom': ['block', 'allow'],
  'webview.reload': ['block', 'allow'],
  'clock.action': ['flag', 'lock'],
  'network.vpn': ['block', 'flag', 'allow'],
  'network.proxy': ['block', 'flag', 'allow'],
};

const NUMERIC = {
  'displays.max': [1, 4], 'displays.recheckMs': [500, 60000], 'focus.graceMs': [0, 5000], 'focus.maxLossesBeforeLock': [0, 100],
  'exit.pinAttempts': [1, 10], 'exit.pinLockMs': [10000, 3600000], 'clipboard.purgeIntervalMs': [250, 60000],
  'usb.hidBurstMsPerKey': [5, 200], 'vm.minScoreToBlock': [10, 100], 'processes.intervalMs': [1000, 60000], 'processes.graceMs': [0, 30000],
  'processes.strikesBeforeFlag': [1, 10], 'watchdog.intervalMs': [500, 30000], 'watchdog.missedBeats': [1, 20],
  'integrity.intervalMs': [2000, 120000], 'clock.maxSkewMs': [5000, 3600000], 'clock.intervalMs': [30000, 3600000], 'network.checkMs': [3000, 120000],
  'preflight.minBandwidthKbps': [0, 100000], 'telemetry.heartbeatSec': [3, 60], 'telemetry.batchSize': [1, 500], 'telemetry.flushMs': [500, 60000],
  'telemetry.maxBuffered': [500, 200000], 'telemetry.maxOfflineMinutes': [1, 240], 'remote.pollMs': [1000, 60000], 'remote.wsReconnectMs': [500, 60000],
};

const getAt = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function setAt(o, p, v) {
  const ks = p.split('.');
  let cur = o;
  for (const k of ks.slice(0, -1)) cur = cur[k] ||= {};
  cur[ks.at(-1)] = v;
}

/** Hostnames from the SEB allowlist entries ("https://lms.example.ac.ke/exam", "lms.example.ac.ke", "*.cdn.example.com"). */
export function hostsFromAllowlist(list = []) {
  const out = new Set();
  for (const e of list) {
    const s = String(e).trim();
    if (!s) continue;
    try {
      out.add((/^[a-z]+:\/\//i.test(s) ? new URL(s).host : s.replace(/\/.*$/, '')).toLowerCase());
    } catch { /* an unparsable entry grants nothing */ }
  }
  return [...out];
}

/** Maps the SEB-era lockdown block onto kiosk settings, then lets `lockdown.kiosk` override. */
export function fromServerPolicy(server = {}) {
  const l = isPlainObject(server.lockdown) ? server.lockdown : {};
  const mapped = {};
  if (l.clipboard) mapped.clipboard = { mode: l.clipboard };
  if (l.virtualMachines) mapped.vm = { action: l.virtualMachines };
  if (l.screenCapture) mapped.capture = { block: l.screenCapture === 'block' };
  if (Array.isArray(l.prohibitedApps)) mapped.processes = { extraBlocked: l.prohibitedApps.map(String) };
  if (Array.isArray(l.urlAllowlist)) mapped.network = { allow: hostsFromAllowlist(l.urlAllowlist) };
  if (l.navigation) {
    mapped.webview = {};
    if (l.navigation.newWindows) mapped.webview.newWindows = l.navigation.newWindows;
    if (l.navigation.reload) mapped.webview.reload = l.navigation.reload;
    if (l.navigation.backForward) mapped.webview.navigation = l.navigation.backForward;
  }
  if (l.printing === 'allow') mapped.input = { ...(mapped.input || {}) };
  return merge(mapped, isPlainObject(l.kiosk) ? l.kiosk : {});
}

/** Returns { policy (frozen), warnings[] }. Never throws on bad input: a bad value becomes the strict default plus a warning. */
export function buildPolicy(server = {}, { examHosts = [], apiHost = '' } = {}) {
  const warnings = [];
  const base = clone(DEFAULT_POLICY);
  const merged = merge(base, fromServerPolicy(server));
  for (const [p, allowed] of Object.entries(ENUMS)) {
    const v = getAt(merged, p);
    if (!allowed.includes(v)) {
      warnings.push(`${p}="${v}" is not one of ${allowed.join('/')}; using ${getAt(DEFAULT_POLICY, p)}`);
      setAt(merged, p, getAt(DEFAULT_POLICY, p));
    }
  }
  for (const [p, [lo, hi]] of Object.entries(NUMERIC)) {
    const v = getAt(merged, p);
    if (!Number.isFinite(v)) {
      warnings.push(`${p} must be a number; using ${getAt(DEFAULT_POLICY, p)}`);
      setAt(merged, p, getAt(DEFAULT_POLICY, p));
    } else if (v < lo || v > hi) {
      warnings.push(`${p}=${v} is outside ${lo}..${hi}; clamped`);
      setAt(merged, p, clamp(v, lo, hi));
    }
  }
  for (const p of ['shortcuts.extraBlocked', 'shortcuts.allowed', 'processes.extraBlocked', 'processes.allow', 'network.allow', 'accessibility.tools']) {
    const v = getAt(merged, p);
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !x || x.length > 300)) {
      warnings.push(`${p} must be a list of short strings; using the default`);
      setAt(merged, p, getAt(DEFAULT_POLICY, p));
    }
  }
  // The exam host and the API host are always reachable; everything else must be listed.
  merged.network.allow = [...new Set([...merged.network.allow, ...examHosts, apiHost].filter(Boolean).map((h) => h.toLowerCase()))];
  // Safety floor: a policy can loosen most things but never remove the ability to leave in an emergency.
  merged.exit.requireToken = true;
  merged.exit.allowPin = merged.exit.allowPin !== false;
  if (merged.mode === 'monitor' && server.profile === 'high_stakes') {
    warnings.push('monitor mode is not permitted for high-stakes exams; enforcing');
    merged.mode = 'enforce';
  }
  return { policy: deepFreeze(merged), warnings };
}

export const isEnforcing = (policy) => policy.mode === 'enforce';

/** True when a hostname is permitted. Entries may be exact hosts, "*.example.com" or "host:port". */
export function hostAllowed(policy, host) {
  const h = String(host).toLowerCase();
  const bare = h.replace(/:\d+$/, '');
  return policy.network.allow.some((rule) => {
    const r = String(rule).toLowerCase();
    if (r === h || r === bare) return true;
    if (r.startsWith('*.')) return bare === r.slice(2) || bare.endsWith(r.slice(1));
    return false;
  });
}
