// PR011 USB & Peripheral Port Monitoring.
// A baseline of connected devices is taken when the exam is armed. Anything attached afterwards is classified: storage drives,
// keyboard-like devices (possible keystroke injectors, "rubber duckies"), microcontroller boards, and unexpected extra input devices.
// A KeystrokeTimer fed by the exam window adds a behavioural check: sustained typing faster than a person can type is flagged
// even when the injector presents itself as an ordinary keyboard.
import { listUsbDevices } from './probes.js';
import { clamp } from './util.js';

const MCU_NAMES = /teensy|arduino|digispark|attiny|rubber ?ducky|bash ?bunny|omg cable|o\.mg|flipper|raspberry pi pico|rp2040|leonardo|pro micro|badusb|malduino|cactus ?whisper|ch55\d|stm32|esp32/i;
const STORAGE = /mass storage|flash|disk|usb drive|thumb|card reader|sd card|storage|portable|external/i;
const HID = /keyboard|mouse|hid|input device|pointing|trackpad|touchpad|gamepad|controller/i;
const CAMERA_AUDIO = /camera|webcam|video|microphone|audio|headset|speaker|uvc/i;

export function classifyUsb(d) {
  const name = `${d.name || ''} ${d.class || ''}`;
  const cls = String(d.class || '').toLowerCase();
  if (MCU_NAMES.test(name)) return { kind: 'microcontroller', severity: 'critical' };
  if (cls === 'storage' || cls === 'diskdrive' || STORAGE.test(name)) return { kind: 'storage', severity: 'high' };
  if (cls === 'hid' || cls === 'hidclass' || cls === 'keyboard' || cls === 'mouse' || HID.test(name)) return { kind: 'hid', severity: 'high' };
  if (CAMERA_AUDIO.test(name) || ['camera', 'image', 'media', 'audioendpoint'].includes(cls)) return { kind: 'media', severity: 'medium' };
  return { kind: 'other', severity: 'medium' };
}

const idOf = (d) => d.id || `${d.vendorId}:${d.productId}:${d.serial || d.name}`;

export function diffDevices(before, now) {
  const b = new Map(before.map((d) => [idOf(d), d]));
  const n = new Map(now.map((d) => [idOf(d), d]));
  return { added: [...n.entries()].filter(([k]) => !b.has(k)).map(([, d]) => d), removed: [...b.entries()].filter(([k]) => !n.has(k)).map(([, d]) => d) };
}

/** Tracks inter-key intervals. Human typing rarely holds below ~35 ms per key for more than a few keys; injectors sustain 1-15 ms. */
export class KeystrokeTimer {
  constructor({ msPerKey = 25, window = 12, now = () => performance.now() } = {}) {
    this.msPerKey = msPerKey;
    this.windowSize = window;
    this.now = now;
    this.stamps = [];
    this.flagged = false;
  }
  /** Returns { suspicious, avgMs } after each key. */
  key() {
    const t = this.now();
    this.stamps.push(t);
    if (this.stamps.length > this.windowSize) this.stamps.shift();
    if (this.stamps.length < this.windowSize) return { suspicious: false, avgMs: null };
    const avg = (this.stamps.at(-1) - this.stamps[0]) / (this.stamps.length - 1);
    const suspicious = avg < this.msPerKey;
    if (!suspicious) this.flagged = false;
    return { suspicious, avgMs: Math.round(avg * 10) / 10 };
  }
  reset() {
    this.stamps = [];
    this.flagged = false;
  }
}

export class UsbMonitor {
  constructor({ info, policy, bus, logger, native = null, lister = listUsbDevices, pollMs = 2000, timer = null }) {
    this.info = info;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.native = native;
    this.lister = lister;
    this.pollMs = clamp(pollMs, 500, 30000);
    this.baseline = [];
    this.current = [];
    this.timer = null;
    this.keys = new KeystrokeTimer({ msPerKey: policy.usb.hidBurstMsPerKey });
    this.unwatch = null;
    this.incidents = [];
    this.blocking = false;
  }

  async start() {
    this.stop();
    this.baseline = await this.lister(this.info, { native: this.native }).catch(() => []);
    this.current = this.baseline;
    if (this.native?.watchUsb) {
      // Event-driven path: the native addon calls back on device arrival and removal (RegisterDeviceNotification / IOKit matching).
      // The native side throws when it cannot register for notifications; polling below still runs, so a missing event source only costs latency.
      try { this.unwatch = this.native.watchUsb(() => this.poll().catch(() => {})); } catch (e) { this.unwatch = null; this.bus?.emit?.('usb.watch_unavailable', { why: String(e.message).slice(0, 120) }); }
    }
    this.timer = setInterval(() => this.poll().catch(() => {}), this.pollMs);
    this.timer.unref?.();
    return { baseline: this.baseline.length };
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    try { this.unwatch?.(); } catch { /* ignore */ }
    this.unwatch = null;
  }

  async poll() {
    const now = await this.lister(this.info, { native: this.native });
    const { added, removed } = diffDevices(this.current, now);
    this.current = now;
    const out = [];
    for (const d of added) {
      if (diffDevices(this.baseline, [d]).added.length === 0) continue; // was present at the start and just reconnected
      const c = classifyUsb(d);
      if (c.kind === 'hid' && !this.policy.usb.allowHid) c.severity = 'critical';
      if (c.kind === 'storage' && this.policy.usb.storage === 'allow') continue;
      const inc = { id: idOf(d), name: d.name, vendorId: d.vendorId ?? null, productId: d.productId ?? null, kind: c.kind };
      this.incidents.push(inc);
      this.logger.append('kiosk_usb_attached', inc, { severity: c.severity });
      const lockAction = c.kind === 'storage' ? this.policy.usb.storage : this.policy.usb.action;
      if (lockAction === 'lock' || (lockAction === 'block_launch' && c.kind !== 'media')) this.blocking = true;
      this.bus.emit('usb.attached', { ...inc, severity: c.severity, action: lockAction });
      out.push(inc);
    }
    for (const d of removed) {
      this.logger.append('kiosk_usb_removed', { id: idOf(d), name: d.name });
      this.bus.emit('usb.removed', { id: idOf(d), name: d.name });
    }
    if (this.blocking && !this.current.some((d) => this.incidents.some((i) => i.id === idOf(d)))) {
      this.blocking = false;
      this.bus.emit('usb.cleared', {});
    }
    return { added: out, removed: removed.length };
  }

  /** Called for every key the exam window receives (renderer timestamps are forwarded through IPC). */
  noteKey() {
    const r = this.keys.key();
    if (r.suspicious && !this.keys.flagged) {
      this.keys.flagged = true;
      this.logger.append('kiosk_hid_suspicious', { avgMsPerKey: r.avgMs, thresholdMs: this.policy.usb.hidBurstMsPerKey, window: this.keys.windowSize }, { throttleKey: 'hid-burst' });
      this.bus.emit('usb.hid_burst', r);
    }
    return r;
  }

  status() {
    return { baseline: this.baseline.length, current: this.current.length, incidents: this.incidents.length, blocking: this.blocking };
  }
}
