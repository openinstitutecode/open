import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { need, projectRoot } from './_util.js';
import { createSqliteDb } from '../../kernel/db.js';

const tables = async (db) => new Set((await db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")).rows.map((r) => r.name));

export default defineService(
  { code: 'PRO-B7-QA-025', key: 'b7MigrationTests', name: 'Migration Testing', status: 'built' },
  (ctx) => ({
    /** On a throw-away SQLite database: apply every migration, run the newest migration's rollback, check exactly that migration's tables disappeared and nothing else, apply it again, and check the table set is the same as before. A rollback that leaves tables behind, drops too much, or an up-down-up cycle that differs is reported. (PostgreSQL behaviour is not exercised.) */
    async run(principal, { dir = path.join(projectRoot(), 'migrations'), last = 1 } = {}) {
      need(ctx, principal, 'qa.verify'); const files = fs.readdirSync(dir).filter((f) => /^\d{3}_.+\.sql$/.test(f) && !f.endsWith('.down.sql')).sort(); const problems = []; const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'));
      try {
        for (const f of files) fs.copyFileSync(path.join(dir, f), path.join(tmp, f)); const db = await createSqliteDb({ migrationsDir: tmp }); const full = await tables(db); const target = files.slice(-last); const created = new Set(); const { tablesCreated } = await import('./PRO-B7-DB-003.migration-recovery-procedures.js');
        for (const f of target) for (const t of tablesCreated(fs.readFileSync(path.join(dir, f), 'utf8'))) created.add(t);
        for (const f of [...target].reverse()) { const down = path.join(dir, f.replace(/\.sql$/, '.down.sql')); if (!fs.existsSync(down)) { problems.push({ kind: 'no_rollback', file: f }); continue; } for (const stmt of fs.readFileSync(down, 'utf8').replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean)) await db.query(stmt); }
        const after = await tables(db); const removed = [...full].filter((t) => !after.has(t)); const wrong = removed.filter((t) => !created.has(t)); const left = [...created].filter((t) => after.has(t)); if (wrong.length) problems.push({ kind: 'rollback_dropped_other_tables', tables: wrong }); if (left.length) problems.push({ kind: 'rollback_left_tables', tables: left });
        const { translateForSqlite } = await import('../../kernel/db.js'); for (const f of target) { const sql = translateForSqlite ? translateForSqlite(fs.readFileSync(path.join(dir, f), 'utf8')) : null; if (!sql) { problems.push({ kind: 'cannot_reapply', note: 'translateForSqlite not exported' }); break; } for (const stmt of sql.split(';').map((s) => s.trim()).filter(Boolean)) await db.query(stmt); }
        const again = await tables(db); const diff = [...full].filter((t) => !again.has(t)).concat([...again].filter((t) => !full.has(t))); if (diff.length) problems.push({ kind: 'up_down_up_differs', tables: diff });
        return { migrations: files.length, tested: target, tablesCreated: created.size, problems, ok: problems.length === 0 };
      } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    },
  }),
);
