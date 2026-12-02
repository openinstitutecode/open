import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';

/** Deterministic JSON, byte-identical to the kiosk's canonical(): sorted keys, undefined dropped. */
export function canonical(v) {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
}

export default defineService(
  {
    code: 'PRO-KSK-001', key: 'kioskSigning', name: 'Kiosk Document Signing', status: 'built',
    limitations: 'Ed25519 signing is tested against the kiosk\'s own verifier code. Production must set PROCTOR_KIOSK_SIGNING_KEY (base64 PKCS8 DER) and pin the matching public key in the kiosk build; outside production a key derived from the token secret is used so tests are repeatable.',
  },
  (ctx) => {
    let pair = null;
    const load = () => {
      if (pair) return pair;
      const env = process.env.PROCTOR_KIOSK_SIGNING_KEY;
      let privateKey;
      if (env) privateKey = crypto.createPrivateKey({ key: Buffer.from(env, 'base64'), format: 'der', type: 'pkcs8' });
      else {
        if (process.env.NODE_ENV === 'production') throw new Error('PROCTOR_KIOSK_SIGNING_KEY is required in production');
        const seed = crypto.createHmac('sha256', ctx.config.tokenSecret).update('kiosk-ed25519-dev').digest();
        privateKey = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' });
      }
      const publicKey = crypto.createPublicKey(privateKey);
      const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64url');
      const kid = process.env.PROCTOR_KIOSK_KID || `k-${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 8)}`;
      pair = { privateKey, publicKey, raw, kid };
      return pair;
    };
    return {
      kid: () => load().kid,
      /** The pin the kiosk build must carry: { kid, publicKey } with a base64url raw key. */
      publicKeys: () => { const p = load(); return [{ kid: p.kid, publicKey: p.raw }]; },
      /** Returns { payload, kid, sig }. `typ` is mandatory so a document can never be replayed as another kind. */
      sign(typ, body, { ttlMs = null } = {}) {
        if (!typ) throw new Error('typ required');
        const p = load();
        const now = ctx.clock.now();
        const payload = { ...body, typ, iat: now, ...(ttlMs ? { exp: now + ttlMs } : {}) };
        return { payload, kid: p.kid, sig: crypto.sign(null, Buffer.from(canonical(payload)), p.privateKey).toString('base64url') };
      },
      verify(doc) {
        try { return crypto.verify(null, Buffer.from(canonical(doc.payload)), load().publicKey, Buffer.from(doc.sig, 'base64url')); } catch { return false; }
      },
    };
  },
);
