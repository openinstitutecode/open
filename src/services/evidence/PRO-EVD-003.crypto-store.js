import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';

const IV = 12, TAG = 16;

export default defineService(
  { code: 'PRO-EVD-003', key: 'evidenceCrypto', name: 'Encrypted Evidence Storage', status: 'built' },
  (ctx) => {
    const wrap = (dek, keyId) => {
      const iv = crypto.randomBytes(IV);
      const c = crypto.createCipheriv('aes-256-gcm', ctx.config.keys[keyId], iv);
      const ct = Buffer.concat([c.update(dek), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
    };
    const unwrap = (b64, keyId) => {
      const buf = Buffer.from(b64, 'base64');
      const key = ctx.config.keys[keyId];
      if (!key) throw new Error(`encryption key "${keyId}" is not available`);
      const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, IV));
      d.setAuthTag(buf.subarray(IV, IV + TAG));
      return Buffer.concat([d.update(buf.subarray(IV + TAG)), d.final()]);
    };
    const dirFor = (sessionId, evidenceId) => path.join(ctx.config.evidenceDir, sessionId, evidenceId);

    return {
      newKeyMaterial() {
        const dek = crypto.randomBytes(32);
        return { dek, keyId: ctx.config.activeKey, wrappedDek: wrap(dek, ctx.config.activeKey) };
      },
      unwrapDek: unwrap,
      wrapDek: wrap,
      dirFor,
      /** Each chunk is its own AES-256-GCM message; AAD binds it to (evidence, offset) so chunks cannot be swapped or reordered. */
      writeChunk(dek, sessionId, evidenceId, offset, plaintext) {
        const dir = dirFor(sessionId, evidenceId);
        fs.mkdirSync(dir, { recursive: true });
        const iv = crypto.randomBytes(IV);
        const c = crypto.createCipheriv('aes-256-gcm', dek, iv);
        c.setAAD(Buffer.from(`${evidenceId}:${offset}`));
        const ct = Buffer.concat([c.update(plaintext), c.final()]);
        const file = path.join(dir, `${String(offset).padStart(14, '0')}.chunk`);
        fs.writeFileSync(file, Buffer.concat([iv, c.getAuthTag(), ct]), { mode: 0o600 });
        return file;
      },
      listChunks(sessionId, evidenceId) {
        const dir = dirFor(sessionId, evidenceId);
        if (!fs.existsSync(dir)) return [];
        return fs.readdirSync(dir).filter((f) => f.endsWith('.chunk')).sort().map((f) => ({ offset: parseInt(f, 10), file: path.join(dir, f) }));
      },
      readChunk(dek, evidenceId, { offset, file }) {
        const buf = fs.readFileSync(file);
        const d = crypto.createDecipheriv('aes-256-gcm', dek, buf.subarray(0, IV));
        d.setAAD(Buffer.from(`${evidenceId}:${offset}`));
        d.setAuthTag(buf.subarray(IV, IV + TAG));
        return Buffer.concat([d.update(buf.subarray(IV + TAG)), d.final()]);
      },
      /** Decrypts all chunks in order. Throws on any tampering (GCM auth failure) or a gap. */
      readAll(dek, sessionId, evidenceId, expectedBytes) {
        const parts = [];
        let pos = 0;
        for (const c of this.listChunks(sessionId, evidenceId)) {
          if (c.offset !== pos) throw new Error(`gap in chunks at offset ${pos}`);
          const p = this.readChunk(dek, evidenceId, c);
          parts.push(p); pos += p.length;
        }
        if (expectedBytes !== undefined && pos !== Number(expectedBytes)) throw new Error('size mismatch');
        return Buffer.concat(parts);
      },
      removeAll(sessionId, evidenceId) {
        const dir = dirFor(sessionId, evidenceId);
        try { for (const f of fs.readdirSync(dir)) { const fp = path.join(dir, f); const n = fs.statSync(fp).size; const fd = fs.openSync(fp, 'r+'); fs.writeSync(fd, Buffer.alloc(n)); fs.fsyncSync(fd); fs.closeSync(fd); } } catch { /* best effort: crypto-shredding below is the guarantee */ }
        fs.rmSync(dir, { recursive: true, force: true });
        return !fs.existsSync(dirFor(sessionId, evidenceId));
      },
    };
  },
);
