// PR027 Auto-Updater with Signature Pinning.
// Update trust is layered: the manifest is signed by a pinned server key (Ed25519), the downloaded file must match the manifest's
// SHA-256 and size, and (when the native addon is present) the installer's own code signature must match the pinned publisher.
// A manifest older than one already seen is refused (no rollback to a vulnerable build), and the download host must be allowed.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { cmpVersion, KioskError } from './util.js';

export class Updater {
  constructor({ api, keyRing, info, currentVersion, dir, bus, logger = null, native = null, store = null, allowedHosts = [], signerPin = null, fetchImpl = globalThis.fetch, maxBytes = 400 * 1024 * 1024, now = Date.now }) {
    this.api = api;
    this.keyRing = keyRing;
    this.info = info;
    this.current = currentVersion;
    this.dir = dir;
    this.bus = bus;
    this.logger = logger;
    this.native = native;
    this.store = store;
    this.allowedHosts = allowedHosts;
    this.signerPin = signerPin;
    this.fetch = fetchImpl;
    this.maxBytes = maxBytes;
    this.now = now;
    fs.mkdirSync(dir, { recursive: true });
  }

  /** Returns { upToDate, mandatory, manifest? } or throws KioskError when the answer cannot be trusted. */
  async check() {
    const doc = await this.api.updateManifest({ platform: this.info.id, arch: this.info.arch, version: this.current });
    if (doc.upToDate && !doc.payload) return { upToDate: true, mandatory: false };
    const m = this.keyRing.open(doc, { type: 'update' });
    if (m.platform !== this.info.id || m.arch !== this.info.arch) throw new KioskError('wrong_target', 'Update is for another platform');
    const lastIat = Number(this.store?.meta('update.maxIat') || 0);
    if (m.iat < lastIat) throw new KioskError('manifest_rollback', 'Update manifest is older than one already seen');
    this.store?.meta('update.maxIat', Math.max(lastIat, m.iat));
    const newer = cmpVersion(m.version, this.current) > 0;
    const mandatory = !!m.mandatory || cmpVersion(this.current, m.minVersion || '0') < 0;
    this.logger?.append('kiosk_update_checked', { current: this.current, available: m.version, mandatory });
    this.bus?.emit('update.checked', { current: this.current, available: m.version, mandatory, newer });
    return newer ? { upToDate: false, mandatory, manifest: m } : { upToDate: true, mandatory: false };
  }

  #assertUrl(u) {
    const url = new URL(u);
    if (url.protocol !== 'https:') throw new KioskError('insecure_url', 'Update must be downloaded over https');
    if (this.allowedHosts.length && !this.allowedHosts.includes(url.host)) throw new KioskError('host_not_allowed', `Update host ${url.host} is not allowed`);
    return url;
  }

  /** Streams to disk while hashing; deletes the file when anything about it is wrong. */
  async download(manifest, { onProgress = () => {} } = {}) {
    const url = this.#assertUrl(manifest.url);
    if (!Number.isInteger(manifest.size) || manifest.size <= 0 || manifest.size > this.maxBytes) throw new KioskError('bad_size', 'Update size is not acceptable');
    const file = path.join(this.dir, `update-${manifest.version}${path.extname(url.pathname) || ''}`);
    const res = await this.fetch(url, { redirect: 'error' });
    if (!res.ok) throw new KioskError('download_failed', `Download failed with status ${res.status}`);
    const hash = crypto.createHash('sha256');
    let got = 0;
    const src = Readable.fromWeb(res.body);
    src.on('data', (c) => {
      got += c.length;
      hash.update(c);
      if (got > manifest.size) src.destroy(new KioskError('too_large', 'Download is larger than announced'));
      else onProgress({ got, total: manifest.size });
    });
    try {
      await pipeline(src, fs.createWriteStream(file, { mode: 0o600 }));
    } catch (e) {
      fs.rmSync(file, { force: true });
      throw e;
    }
    const digest = hash.digest('hex');
    if (got !== manifest.size || digest !== String(manifest.sha256).toLowerCase()) {
      fs.rmSync(file, { force: true });
      throw new KioskError('hash_mismatch', 'Downloaded update does not match the signed manifest');
    }
    if (this.signerPin && this.native?.verifyCodeSignature) {
      const s = this.native.verifyCodeSignature(file);
      if (!s.valid || s.signer !== this.signerPin) {
        fs.rmSync(file, { force: true });
        throw new KioskError('signer_mismatch', `Installer is not signed by the pinned publisher (${s.signer || 'unsigned'})`);
      }
    }
    return { file, version: manifest.version };
  }

  /** Command line that installs the update after the kiosk exits. The caller spawns it detached and quits. */
  installCommand(file) {
    if (this.info.id === 'windows') return { file, args: ['/S', '/update'] };
    if (this.info.id === 'macos') return { file: '/usr/bin/open', args: ['-W', file] };
    return { file: 'chmod', args: ['+x', file] };
  }

  /** check + download in one step. Never installs during an exam; the controller decides when to call install. */
  async prepare(onProgress) {
    const c = await this.check();
    if (c.upToDate) return { ...c, ready: false };
    const d = await this.download(c.manifest, { onProgress });
    this.bus?.emit('update.ready', { version: d.version, mandatory: c.mandatory });
    return { ...c, ready: true, file: d.file, version: d.version };
  }
}
