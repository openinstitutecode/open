import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { isolatedContext } from './_util.js';

export default defineService(
  { code: 'PRO-B6-DEP-017', key: 'b6StorageRecovery', name: 'Storage-Provider Recovery', status: 'built' },
  (ctx) => ({
    /** Failure scenarios for the evidence volume, run against a throw-away volume: a lost file, a flipped bit, a vanished directory, then restoration from a verified backup. Each step reports what was detected and what was recovered. */
    async drill() {
      const { backupEvidence, verifyBackup, restoreEvidence } = await import('../../lib/backup.js'); const iso = await isolatedContext(); const steps = []; const S = iso.ctx.svc.evidenceCrypto; const bak = path.join(iso.dir, '..', `b6-bak-${crypto.randomBytes(4).toString('hex')}`);
      try {
        const km = S.newKeyMaterial(); const items = ['s1', 's2'].map((s, i) => ({ s, id: `e${i}`, data: crypto.randomBytes(2048) })); for (const it of items) S.writeChunk(km.dek, it.s, it.id, 0, it.data);
        const read = (it) => S.readAll(km.dek, it.s, it.id, it.data.length); steps.push({ name: 'baseline: both items readable', ok: items.every((it) => Buffer.compare(read(it), it.data) === 0) });
        backupEvidence(iso.dir, bak); steps.push({ name: 'backup verifies', ok: verifyBackup(bak).ok });
        const f0 = S.listChunks(items[0].s, items[0].id)[0].file; const orig = fs.readFileSync(f0); const flipped = Buffer.from(orig); flipped[flipped.length - 1] ^= 0xff; fs.writeFileSync(f0, flipped);
        let tamper = false; try { read(items[0]); } catch { tamper = true; } steps.push({ name: 'a flipped bit is detected on read (never served)', ok: tamper });
        fs.rmSync(path.join(iso.dir, items[1].s), { recursive: true, force: true }); let missing = false; try { read(items[1]); } catch { missing = true; } steps.push({ name: 'a lost directory is detected', ok: missing });
        const rec = await iso.ctx.svc.storageReconciliation.check().catch(() => null); steps.push({ name: 'reconciliation runs against the damaged volume', ok: rec !== null });
        fs.rmSync(iso.dir, { recursive: true, force: true }); restoreEvidence(bak, iso.dir); steps.push({ name: 'restore from backup returns both items byte-for-byte', ok: items.every((it) => Buffer.compare(read(it), it.data) === 0) });
        const m = JSON.parse(fs.readFileSync(path.join(bak, 'manifest.json'), 'utf8')); const target = path.join(bak, 'evidence', m.files[0].path); fs.appendFileSync(target, 'x'); let refused = false; try { restoreEvidence(bak, path.join(iso.dir, 'again'), { force: true }); } catch { refused = true; } steps.push({ name: 'a tampered backup is refused for restore', ok: refused });
      } finally { fs.rmSync(bak, { recursive: true, force: true }); await iso.close(); }
      return { ok: steps.every((s) => s.ok), steps };
    },
  }),
);
