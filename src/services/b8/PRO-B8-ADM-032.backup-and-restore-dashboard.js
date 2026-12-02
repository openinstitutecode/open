import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import fs from 'node:fs';
import path from 'node:path';

export default defineService(
  { code: 'PRO-B8-ADM-032', key: 'b8AdmBackups', name: "Backup and Restore Dashboard", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async dashboard(p) {
      need(ctx, p, 'backup.access', 'admin.console', 'recovery.manage'); const dir = process.env.PROCTOR_BACKUP_DIR || ''; let files = []; if (dir && fs.existsSync(dir)) files = fs.readdirSync(dir).map((n) => { const st = fs.statSync(path.join(dir, n)); return { name: n, bytes: st.size, at: st.mtimeMs }; }).filter((f) => !f.name.startsWith('.')).sort((a, b) => b.at - a.at);
      const rpo = await one(ctx, "SELECT minutes FROM b6_objectives WHERE kind='rpo' ORDER BY version DESC LIMIT 1"); const rto = await one(ctx, "SELECT minutes FROM b6_objectives WHERE kind='rto' ORDER BY version DESC LIMIT 1"); const newest = files[0]; const wall = Date.now(); const ageMin = newest ? Math.round((wall - newest.at) / 60000) : null; const ver = await rows(ctx, 'SELECT backup_ref,kind,ok,at FROM b8_restore_verifications ORDER BY at DESC LIMIT 10'); const lastRestore = ver.find((v) => v.kind === 'restore');
      return { directoryConfigured: !!dir, files: files.slice(0, 15).map((f) => ({ name: f.name, bytes: f.bytes, ageMin: Math.round((wall - f.at) / 60000) })), newestAgeMin: ageMin, objectives: { rpoMin: rpo ? Number(rpo.minutes) : null, rtoMin: rto ? Number(rto.minutes) : null }, rpoMet: rpo && ageMin !== null ? ageMin <= Number(rpo.minutes) : null, verifications: ver, lastRestoreVerified: lastRestore ? { ok: !!Number(lastRestore.ok), at: lastRestore.at } : null, warnings: [!dir && 'PROCTOR_BACKUP_DIR is not set: no backup can be listed', dir && !files.length && 'The backup directory is empty', rpo && ageMin !== null && ageMin > Number(rpo.minutes) && `Newest backup is ${ageMin} min old; the recovery-point objective is ${rpo.minutes} min`, !lastRestore && 'No restore has ever been verified'].filter(Boolean) };
    },
  }),
);
