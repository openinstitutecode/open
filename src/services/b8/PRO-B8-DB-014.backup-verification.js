import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import fs from 'node:fs';
import path from 'node:path';

export default defineService(
  { code: 'PRO-B8-DB-014', key: 'b8BackupVerify', name: "Backup Verification", status: 'blackbox', limitations: "Verification of encrypted backups written by this system is tested with real backups, including a tampered file and a missing table. Verification of a PostgreSQL pg_dump backup is not done here." },
  (ctx) => ({

    /** Checks a backup directory end to end: the manifest's own digest, every file's ciphertext hash, that every file decrypts, that every table in the live schema has a file, and how old it is. The outcome is recorded. */
    async verify(p, dir, { maxAgeHours = 26 } = {}) {
      need(ctx, p, 'backup.access', 'recovery.manage'); if (!dir || typeof dir !== 'string' || dir.includes('\0')) throw badRequest('dir required'); const base = process.env.PROCTOR_BACKUP_DIR; const abs = path.resolve(dir); if (base && !abs.startsWith(path.resolve(base) + path.sep) && abs !== path.resolve(base)) throw forbidden('Only directories under PROCTOR_BACKUP_DIR can be verified', 'outside_backup_dir');
      if (!fs.existsSync(path.join(abs, 'manifest.json'))) throw notFound('No manifest.json in that directory'); const r = ctx.svc.b7EncryptedBackup.verify(abs); const m = JSON.parse(fs.readFileSync(path.join(abs, 'manifest.json'), 'utf8')); const tables = await ctx.svc.b7EncryptedBackup.tables(); const inBackup = new Set((m.files || []).map((f) => f.table)); const missingTables = tables.filter((t) => !inBackup.has(t)); const ageH = (ctx.clock.now() - ms(m.createdAt)) / HOUR;
      const problems = [...(r.problems || []).map((q) => (typeof q === 'string' ? q : `${q.file}: ${q.problem}`)), ...missingTables.map((t) => `table ${t} has no file`), ...(ageH > maxAgeHours ? [`backup is ${Math.round(ageH)} hours old (limit ${maxAgeHours})`] : [])]; const ok = r.ok !== false && problems.length === 0; await put(ctx, 'b8_restore_verifications', { backup_ref: path.basename(abs), kind: 'backup', ok: ok ? 1 : 0, detail: { problems, files: (m.files || []).length, ageHours: round(ageH, 1) }, actor: p.userRef, at: nowIso(ctx) }); return { ok, backup: path.basename(abs), files: (m.files || []).length, ageHours: round(ageH, 1), problems };
    },
  }),
);
