import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import fs from 'node:fs';
import path from 'node:path';
import { createSqliteDb } from '../../kernel/db.js';

export default defineService(
  { code: 'PRO-B8-DB-015', key: 'b8RestoreVerify', name: "Restore Verification", status: 'blackbox', limitations: "The drill restores a real encrypted backup into a scratch SQLite database and counts every table. Restoring into PostgreSQL (types, sequences, constraints, extensions) is not exercised here and is the part still needing a staging run." },
  (ctx) => ({

    /** A real restore drill into a scratch database that is thrown away: every table's rows are read back out of the encrypted backup, inserted into a fresh schema, and counted against the manifest. The live database is never written. */
    async drill(p, dir) {
      need(ctx, p, 'backup.access', 'recovery.manage'); const abs = path.resolve(String(dir || '')); if (!fs.existsSync(path.join(abs, 'manifest.json'))) throw notFound('No manifest.json in that directory'); const ver = ctx.svc.b7EncryptedBackup.verify(abs); if (ver.ok === false) throw conflict('The backup does not verify; fix that first', 'backup_invalid', { problems: ver.problems });
      const scratch = await createSqliteDb(); const m = JSON.parse(fs.readFileSync(path.join(abs, 'manifest.json'), 'utf8')); const report = []; let failed = 0;
      try { for (const f of m.files || []) { const table = String(f.table || ''); if (!/^[a-z0-9_]+$/.test(table) || table === 'schema_migrations') continue; let rowsIn = []; try { rowsIn = ctx.svc.b7EncryptedBackup.read(abs, table); } catch (e) { failed++; report.push({ table, ok: false, error: `read: ${String(e.message).slice(0, 80)}` }); continue; } let inserted = 0; let err = null; scratch.raw?.exec?.('PRAGMA foreign_keys = OFF'); for (const r of rowsIn) { const cols = Object.keys(r); try { await scratch.query(`INSERT OR REPLACE INTO ${table} (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})`, cols.map((c) => (r[c] !== null && typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c]))); inserted++; } catch (e) { err = String(e.message).slice(0, 100); break; } } const back = (await scratch.query(`SELECT COUNT(*) AS n FROM ${table}`)).rows[0].n; const ok = !err && Number(back) === rowsIn.length; if (!ok) failed++; report.push({ table, backupRows: rowsIn.length, restoredRows: Number(back), ok, error: err }); } } finally { try { scratch.raw?.close?.(); } catch { /* scratch discarded */ } }
      const ok = failed === 0; await put(ctx, 'b8_restore_verifications', { backup_ref: path.basename(abs), kind: 'restore', ok: ok ? 1 : 0, detail: { tables: report.length, failed, rows: report.reduce((a, r) => a + (r.restoredRows || 0), 0) }, actor: p.userRef, at: nowIso(ctx) }); await audit(ctx, p, 'backup.restore_drill', 'backup', path.basename(abs), { ok, tables: report.length }); return { ok, tables: report.length, failed, rows: report.reduce((a, r) => a + (r.restoredRows || 0), 0), report: report.filter((r) => !r.ok).concat(report.filter((r) => r.ok).slice(0, 5)), scratch: 'in-memory SQLite, discarded' };
    },
  }),
);
