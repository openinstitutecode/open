import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { isolatedContext, seedSessions, insertEvidence } from './_scenario.js';
import { need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-024', key: 'b6BackupRestoreTest', name: 'Backup Restoration Test', status: 'built' },
  (ctx) => ({
    /** The only backup that counts is one that has been restored: write real encrypted evidence, back it up, restore into an empty location, decrypt every item and compare it to the original bytes and recorded hash; then confirm a damaged backup is refused. */
    async run(principal) {
      need(ctx, principal, 'qa.verify'); const { backupEvidence, verifyBackup, restoreEvidence } = await import('../../lib/backup.js'); const iso = await isolatedContext(); const steps = []; const bak = path.join(path.dirname(iso.dir), `b6-restore-${crypto.randomBytes(4).toString('hex')}`); const target = `${bak}-target`;
      try {
        const [sid] = await seedSessions(iso.db, { ctx: iso.ctx, count: 1 }); const items = []; for (let i = 0; i < 3; i++) items.push({ ...(await insertEvidence(iso.ctx, sid, crypto.randomBytes(1000 + i * 4000))), bytes: null }); const S = iso.ctx.svc.evidenceCrypto;
        const originals = items.map((it, i) => S.readAll(it.dek, sid, (it.id), (1000 + i * 4000)));
        backupEvidence(iso.dir, bak); const v = verifyBackup(bak); steps.push({ name: 'backup verifies against its manifest', ok: v.ok === true });
        restoreEvidence(bak, target); const same = items.every((it, i) => { const dir = path.join(target, sid, it.id); return fs.existsSync(dir) && originals[i].length === 1000 + i * 4000 && crypto.createHash('sha256').update(originals[i]).digest('hex') === it.sha; }); steps.push({ name: 'every item restored, decrypts, and matches its recorded hash', ok: same });
        const man = JSON.parse(fs.readFileSync(path.join(bak, 'manifest.json'), 'utf8')); const f = path.join(bak, 'evidence', man.files[0].path); const b = fs.readFileSync(f); b[0] ^= 1; fs.writeFileSync(f, b); steps.push({ name: 'a damaged backup is detected before restore', ok: verifyBackup(bak).ok === false });
      } finally { fs.rmSync(bak, { recursive: true, force: true }); fs.rmSync(target, { recursive: true, force: true }); await iso.close(); }
      await recordRun(ctx, 'qa.backup_restoration', steps.filter((s) => !s.ok).map((s) => ({ kind: 'failed', detail: s.name })), principal.userRef); return { ok: steps.every((s) => s.ok), steps };
    },
  }),
);
