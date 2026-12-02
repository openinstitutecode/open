// Where the 32-byte master key for the local log store lives. With Electron's safeStorage it is wrapped by DPAPI (Windows) or the
// Keychain (macOS), so the SQLite file is useless when copied off the machine. Without safeStorage a machine-bound key is derived
// instead; that is weaker (a local administrator can reproduce it) and is reported as such by `strength`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { randomKey, hkdf } from './crypto.js';

export class MemoryKeyProvider {
  constructor(key = randomKey()) {
    this.key = key;
    this.strength = 'memory';
  }
  getKey() {
    return this.key;
  }
}

export class FileKeyProvider {
  constructor({ dir, safeStorage = null, fileName = 'store.key' }) {
    this.file = path.join(dir, fileName);
    this.safe = safeStorage && safeStorage.isEncryptionAvailable?.() ? safeStorage : null;
    this.strength = this.safe ? 'os-keystore' : 'machine-derived';
    this.cached = null;
  }

  #machineKey() {
    const u = os.userInfo();
    const id = [os.hostname(), u.username, u.uid, os.homedir(), os.platform(), os.arch()].join('|');
    return hkdf(crypto.createHash('sha256').update(id).digest(), 'measur-kiosk-store-wrap');
  }

  getKey() {
    if (this.cached) return this.cached;
    fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    if (fs.existsSync(this.file)) {
      const blob = fs.readFileSync(this.file);
      this.cached = this.safe ? Buffer.from(this.safe.decryptString(blob), 'base64') : this.#unwrap(blob);
      return this.cached;
    }
    const key = randomKey();
    const blob = this.safe ? this.safe.encryptString(key.toString('base64')) : this.#wrap(key);
    fs.writeFileSync(this.file, blob, { mode: 0o600 });
    this.cached = key;
    return key;
  }

  #wrap(key) {
    const nonce = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', this.#machineKey(), nonce);
    const ct = Buffer.concat([c.update(key), c.final()]);
    return Buffer.concat([nonce, c.getAuthTag(), ct]);
  }

  #unwrap(blob) {
    const d = crypto.createDecipheriv('aes-256-gcm', this.#machineKey(), blob.subarray(0, 12));
    d.setAuthTag(blob.subarray(12, 28));
    return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
  }
}
