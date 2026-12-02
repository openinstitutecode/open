import crypto from 'node:crypto';

export const uuid = () => crypto.randomUUID();
export const sha256 = (d) => crypto.createHash('sha256').update(d).digest('hex');
export const hmacHex = (key, d) => crypto.createHmac('sha256', key).update(d).digest('hex');
export const hmacB64u = (key, d) => crypto.createHmac('sha256', key).update(d).digest('base64url');
export const b64u = (buf) => Buffer.from(buf).toString('base64url');
export const fromB64u = (s) => Buffer.from(s, 'base64url');
export const randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

export function safeEq(a, b) {
  const A = Buffer.from(String(a)), B = Buffer.from(String(b));
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

/** Deterministic JSON (sorted keys) so hashes survive a JSONB round trip. */
export function stable(v) {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
}

export const j = (v) => JSON.stringify(v === undefined ? null : v);
export const pj = (v, fallback = null) => (v === null || v === undefined ? fallback : typeof v === 'string' ? JSON.parse(v) : v);
export const iso = (ms) => new Date(ms).toISOString();
/** Normalise a DB timestamp (Date | ISO string | null) to epoch ms. */
export const ms = (v) => (v === null || v === undefined ? null : typeof v === 'number' ? v : v instanceof Date ? v.getTime() : Date.parse(v));

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const sum = (a) => a.reduce((x, y) => x + y, 0);

export function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Flatten nested settings to dotted leaf paths. Arrays are leaves. */
export function leafPaths(obj, prefix = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj || {})) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (isPlainObject(v) && Object.keys(v).length) out.push(...leafPaths(v, p));
    else out.push([p, v]);
  }
  return out;
}

export function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!isPlainObject(o[keys[i]])) o[keys[i]] = {};
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = value;
}

export const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** Compare dotted numeric versions ("3.5.1" vs "3.10"). Returns -1,0,1. */
export function cmpVersion(a, b) {
  const pa = String(a).split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}
