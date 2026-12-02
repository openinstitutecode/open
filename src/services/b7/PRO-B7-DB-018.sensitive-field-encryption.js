import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

const PREFIX = 'enc1';

export default defineService(
  { code: 'PRO-B7-DB-018', key: 'b7FieldEncryption', name: 'Sensitive-Field Encryption', status: 'built' },
  (ctx) => {
    const key = (keyId, context) => Buffer.from(crypto.hkdfSync('sha256', ctx.config.keys[keyId], Buffer.alloc(0), Buffer.from(`field:${context}`), 32));
    return {
      /** AES-256-GCM with a per-field key derived (HKDF) from the managed key and the table.column context, so a value copied into another column does not decrypt. Format: enc1.<keyId>.<iv>.<tag>.<ciphertext> (base64url). */
      encrypt(context, plaintext) {
        if (plaintext === null || plaintext === undefined) return null; const keyId = ctx.config.activeKey; const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key(keyId, context), iv); c.setAAD(Buffer.from(context)); const ct = Buffer.concat([c.update(String(plaintext), 'utf8'), c.final()]);
        return [PREFIX, keyId, iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
      },
      isEncrypted(v) { return typeof v === 'string' && v.startsWith(`${PREFIX}.`); },
      decrypt(context, value) {
        if (value === null || value === undefined) return null; if (!this.isEncrypted(value)) throw badRequest('value is not an encrypted field', null, 'not_encrypted'); const [, keyId, iv, tag, ct] = value.split('.'); if (!ctx.config.keys[keyId]) throw badRequest(`encryption key ${keyId} is not available`, null, 'key_missing');
        try { const d = crypto.createDecipheriv('aes-256-gcm', key(keyId, context), Buffer.from(iv, 'base64url')); d.setAAD(Buffer.from(context)); d.setAuthTag(Buffer.from(tag, 'base64url')); return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8'); } catch { throw badRequest('field cannot be decrypted (wrong context, key or tampering)', null, 'decrypt_failed'); }
      },
      /** Re-encrypts under the active key: used after a key rotation. */
      rewrap(context, value) { return this.isEncrypted(value) && value.split('.')[1] === ctx.config.activeKey ? value : this.encrypt(context, this.decrypt(context, value)); },
      /** Deterministic keyed hash for equality lookups on an encrypted column (find a candidate by e-mail) without storing the value in clear. */
      blindIndex(context, value) { return crypto.createHmac('sha256', key(ctx.config.activeKey, `index:${context}`)).update(String(value).trim().toLowerCase()).digest('hex'); },
    };
  },
);
