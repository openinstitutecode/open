// Cryptographic primitives: signed-document verification against pinned Ed25519 keys, HMAC, AES-256-GCM for the local log store.
import crypto from 'node:crypto';
import { canonical, KioskError } from './util.js';

const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export const hmacHex = (key, data) => crypto.createHmac('sha256', key).update(data).digest('hex');
export const hmacB64u = (key, data) => crypto.createHmac('sha256', key).update(data).digest('base64url');

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Accepts a PEM string, a base64/base64url 32-byte raw key, or a KeyObject. */
export function publicKeyFrom(input) {
  if (typeof input === 'object' && input?.type === 'public') return input;
  const s = String(input).trim();
  if (s.startsWith('-----BEGIN')) return crypto.createPublicKey(s);
  const raw = Buffer.from(s, /[-_]/.test(s) ? 'base64url' : 'base64');
  if (raw.length !== 32) throw new KioskError('bad_key', 'Ed25519 public key must be 32 bytes');
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519_PREFIX, raw]), format: 'der', type: 'spki' });
}

export function rawPublicKey(keyObject) {
  return (keyObject?.type === 'public' ? keyObject : crypto.createPublicKey(keyObject)).export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url');
}

export function verifyEd25519(publicKey, message, sigB64u) {
  try {
    return crypto.verify(null, Buffer.from(message), publicKeyFrom(publicKey), Buffer.from(String(sigB64u), 'base64url'));
  } catch {
    return false;
  }
}

export function signEd25519(privateKey, message) {
  return crypto.sign(null, Buffer.from(message), privateKey).toString('base64url');
}

export function generateSigningKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { publicKey, privateKey, publicRaw: rawPublicKey(publicKey) };
}

/**
 * The set of server keys this build trusts. Every server-issued document (policy, blocklist, exit token, update manifest)
 * arrives as { payload, kid, sig } and is checked against these pins; nothing else is trusted, not even over TLS.
 * Several keys may be pinned so the server can rotate without breaking installed kiosks.
 */
export class KeyRing {
  constructor(pins = [], { now = Date.now } = {}) {
    this.now = now;
    this.keys = new Map();
    for (const p of pins) this.add(p);
  }
  add({ kid, publicKey, notAfter = null }) {
    if (!kid) throw new KioskError('bad_key', 'Pinned key needs a kid');
    this.keys.set(kid, { kid, key: publicKeyFrom(publicKey), notAfter: notAfter ? Date.parse(notAfter) : null });
  }
  get size() {
    return this.keys.size;
  }
  /** Returns payload when the signature, the key id, the key lifetime, the document type and its expiry all check out. */
  open(doc, { type, maxAgeMs = null } = {}) {
    if (!doc || typeof doc !== 'object' || !doc.payload || !doc.sig || !doc.kid) throw new KioskError('bad_document', 'Not a signed document');
    const k = this.keys.get(doc.kid);
    if (!k) throw new KioskError('unknown_key', `Document signed by unpinned key ${doc.kid}`);
    if (k.notAfter && this.now() > k.notAfter) throw new KioskError('key_expired', `Pinned key ${doc.kid} has expired`);
    if (!verifyEd25519(k.key, canonical(doc.payload), doc.sig)) throw new KioskError('bad_signature', 'Document signature does not verify');
    const p = doc.payload;
    if (type && p.typ !== type) throw new KioskError('wrong_type', `Expected ${type} document, got ${p.typ}`);
    if (p.exp !== undefined && this.now() > Number(p.exp)) throw new KioskError('document_expired', 'Signed document has expired');
    if (maxAgeMs !== null && p.iat !== undefined && this.now() - Number(p.iat) > maxAgeMs) throw new KioskError('document_stale', 'Signed document is too old');
    return p;
  }
}

/** AES-256-GCM sealed box: nonce(12) | tag(16) | ciphertext. `aad` binds a record to its row so rows cannot be swapped. */
export function seal(key32, plaintext, aad = '') {
  const nonce = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key32, nonce);
  if (aad) c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(typeof plaintext === 'string' ? Buffer.from(plaintext) : plaintext), c.final()]);
  return Buffer.concat([nonce, c.getAuthTag(), ct]);
}

export function open(key32, box, aad = '') {
  if (box instanceof Uint8Array && !Buffer.isBuffer(box)) box = Buffer.from(box.buffer, box.byteOffset, box.byteLength); // node:sqlite returns BLOBs as Uint8Array
  if (!Buffer.isBuffer(box) || box.length < 29) throw new KioskError('bad_box', 'Sealed box too short');
  const d = crypto.createDecipheriv('aes-256-gcm', key32, box.subarray(0, 12));
  d.setAuthTag(box.subarray(12, 28));
  if (aad) d.setAAD(Buffer.from(aad));
  return Buffer.concat([d.update(box.subarray(28)), d.final()]);
}

export const randomKey = () => crypto.randomBytes(32);
export const hkdf = (secret, info, len = 32) => Buffer.from(crypto.hkdfSync('sha256', secret, Buffer.alloc(0), info, len));

/** Constant-time check of a hex digest of a file or buffer. */
export const digestMatches = (data, hex) => safeEqual(crypto.createHash('sha256').update(data).digest('hex'), String(hex).toLowerCase());
