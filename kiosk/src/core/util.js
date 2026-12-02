// Small dependency-free helpers shared by every kiosk module.
import crypto from 'node:crypto';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const uuid = () => crypto.randomUUID();
export const sha256Hex = (d) => crypto.createHash('sha256').update(d).digest('hex');
export const nowIso = (ms = Date.now()) => new Date(ms).toISOString();

/** Deterministic JSON: object keys sorted, undefined dropped. Both ends of every signature use this exact form. */
export function canonical(v) {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const keys = Object.keys(v)
    .filter((k) => v[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
}

export function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

export const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** Deep merge where the right side wins; arrays are replaced, never concatenated. */
export function merge(base, over) {
  if (!isPlainObject(base) || !isPlainObject(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isPlainObject(v) && isPlainObject(base[k]) ? merge(base[k], v) : v;
  return out;
}

/** "1.12.3" vs "1.9": returns -1, 0 or 1. Non-numeric parts compare as zero. */
export function cmpVersion(a, b) {
  const pa = String(a).split(/[.\-+]/).map((x) => Number.parseInt(x, 10) || 0);
  const pb = String(b).split(/[.\-+]/).map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** Glob with * and ? only (no path semantics). Case-insensitive. */
export function globToRegExp(glob) {
  const esc = String(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${esc}$`, 'i');
}

/** Exponential backoff with full jitter. attempt starts at 0. */
export function backoffMs(attempt, { baseMs = 500, capMs = 60000, rand = Math.random } = {}) {
  return Math.floor(rand() * Math.min(capMs, baseMs * 2 ** Math.min(attempt, 20)));
}

/** Runs fn at most once at a time; calls that arrive meanwhile share the running promise. */
export function singleFlight(fn) {
  let running = null;
  return (...args) => {
    if (!running) running = Promise.resolve(fn(...args)).finally(() => { running = null; });
    return running;
  };
}

/** Counts events inside a sliding window; used to rate-limit noisy violation logs. */
export class SlidingCounter {
  constructor(windowMs, now = Date.now) {
    this.windowMs = windowMs;
    this.now = now;
    this.stamps = [];
  }
  hit() {
    const t = this.now();
    this.stamps.push(t);
    while (this.stamps.length && this.stamps[0] < t - this.windowMs) this.stamps.shift();
    return this.stamps.length;
  }
  count() {
    const t = this.now();
    while (this.stamps.length && this.stamps[0] < t - this.windowMs) this.stamps.shift();
    return this.stamps.length;
  }
}

/** Per-key throttle: returns true at most once per intervalMs for each key. */
export class Throttle {
  constructor(intervalMs, now = Date.now) {
    this.intervalMs = intervalMs;
    this.now = now;
    this.last = new Map();
  }
  allow(key) {
    const t = this.now();
    const prev = this.last.get(key);
    if (prev !== undefined && t - prev < this.intervalMs) return false;
    this.last.set(key, t);
    return true;
  }
}

export class KioskError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'KioskError';
    this.code = code;
    this.details = details;
  }
}

/** Resolves with fn() or rejects after ms. The timer never keeps the process alive. */
export function withTimeout(promise, ms, what = 'operation') {
  let t;
  const timer = new Promise((_, rej) => {
    t = setTimeout(() => rej(new KioskError('timeout', `${what} timed out after ${ms} ms`)), ms);
    t.unref?.();
  });
  return Promise.race([promise, timer]).finally(() => clearTimeout(t));
}
