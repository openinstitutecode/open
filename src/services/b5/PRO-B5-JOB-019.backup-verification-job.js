import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { verifyBackup } from '../../lib/backup.js';
import { registerHandler } from './_util.js';

export default defineService(
  { code: 'PRO-B5-JOB-019', key: 'b5JobBackupVerify', name: 'Backup Verification Jobs', status: 'built' },
  (ctx) => {
    /** Verifies the newest backup under PROCTOR_BACKUP_DIR (re-hash of every file) and that it is fresh. An unconfigured directory is reported as a failure to operators, never as a silent pass. */
    registerHandler(ctx, { type: 'backup.verify', priority: 8, timeoutMs: 10 * 60000, expectedMs: 120000, maxAttempts: 2, concurrency: 1,
      fn: async () => {
        const dir = ctx.config.b5.backupDir; let res;
        if (!dir || !fs.existsSync(path.join(dir, 'manifest.json'))) res = { ok: false, reason: dir ? 'no manifest.json in backup directory' : 'PROCTOR_BACKUP_DIR is not configured' };
        else {
          const v = verifyBackup(dir); const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); const ageH = (ctx.clock.now() - Date.parse(m.createdAt)) / 3600000;
          res = { ok: v.ok && ageH <= ctx.config.b5.backupMaxAgeHours, fileCount: v.fileCount, problems: v.problems.slice(0, 20), ageHours: Math.round(ageH * 10) / 10, stale: ageH > ctx.config.b5.backupMaxAgeHours };
        }
        if (!res.ok) await ctx.svc.opsAlerts.raise('backup_verification', 'backup-verify', res).catch(() => {});
        return res;
      } });
    return { type: 'backup.verify' };
  },
);
