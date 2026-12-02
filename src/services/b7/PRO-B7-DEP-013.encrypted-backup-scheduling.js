import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, nowIso } from './_util.js';
import { registerHandler } from '../b5/_util.js';

export default defineService(
  { code: 'PRO-B7-DEP-013', key: 'b7EncryptedBackup', name: 'Encrypted Backup Scheduling', status: 'blackbox', limitations: 'Encryption (AES-256-GCM, per-file key derived from a backup key), the manifest, verification, round-trip restore and the schedule registration are tested on SQLite. It is a logical export for small and medium installations; PostgreSQL table enumeration and very large tables were NOT tested, and pg_dump (scripts/backup.sh) remains the primary database backup.' },
  (ctx) => {
    const backupKey = () => { const hex = process.env.PROCTOR_BACKUP_KEY; if (hex) { if (!/^[0-9a-f]{64}$/i.test(hex)) throw badRequest('PROCTOR_BACKUP_KEY must be 64 hex characters'); return Buffer.from(hex, 'hex'); } return Buffer.from(crypto.hkdfSync('sha256', ctx.config.keys[ctx.config.activeKey], Buffer.alloc(0), Buffer.from('backup-v1'), 32)); };
    const fileKey = (name) => Buffer.from(crypto.hkdfSync('sha256', backupKey(), Buffer.alloc(0), Buffer.from(`file:${name}`), 32));
    const seal = (name, buf) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', fileKey(name), iv); c.setAAD(Buffer.from(name)); const ct = Buffer.concat([c.update(buf), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]); };
    const open = (name, buf) => { const d = crypto.createDecipheriv('aes-256-gcm', fileKey(name), buf.subarray(0, 12)); d.setAAD(Buffer.from(name)); d.setAuthTag(buf.subarray(12, 28)); return Buffer.concat([d.update(buf.subarray(28)), d.final()]); };
    const svc = {
      async tables() { const r = ctx.db.kind === 'postgres' ? await ctx.db.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1") : await ctx.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY 1"); return r.rows.map((x) => x.name).filter((n) => /^[a-z0-9_]+$/.test(n)); },
      /** One encrypted NDJSON file per table plus a manifest of ciphertext hashes. The manifest is not secret and lists no row data. */
      async create(principal, outDir, { maxRowsPerTable = 200000 } = {}) {
        if (principal) need(ctx, principal, 'backup.access'); fs.mkdirSync(outDir, { recursive: true, mode: 0o700 }); const files = []; for (const table of await svc.tables()) { const rows = (await ctx.db.query(`SELECT * FROM ${table} LIMIT ${Number(maxRowsPerTable)}`)).rows; const name = `${table}.ndjson.enc`; const enc = seal(name, Buffer.from(rows.map((r) => JSON.stringify(r)).join('\n'))); fs.writeFileSync(path.join(outDir, name), enc, { mode: 0o600 }); files.push({ name, table, rows: rows.length, bytes: enc.length, sha256: crypto.createHash('sha256').update(enc).digest('hex'), truncated: rows.length >= maxRowsPerTable }); }
        const manifest = { version: 1, createdAt: nowIso(ctx), cipher: 'aes-256-gcm', keySource: process.env.PROCTOR_BACKUP_KEY ? 'PROCTOR_BACKUP_KEY' : 'derived-from-active-evidence-key', files }; manifest.manifestSha256 = crypto.createHash('sha256').update(JSON.stringify({ ...manifest, manifestSha256: undefined })).digest('hex'); fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1)); return { tables: files.length, rows: files.reduce((a, f) => a + f.rows, 0), truncatedTables: files.filter((f) => f.truncated).map((f) => f.table), manifestSha256: manifest.manifestSha256 };
      },
      /** Checks every file's ciphertext hash and that each decrypts (the key is correct and nothing was altered). */
      verify(outDir) { const m = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8')); const problems = []; if (crypto.createHash('sha256').update(JSON.stringify({ ...m, manifestSha256: undefined })).digest('hex') !== m.manifestSha256) problems.push({ file: 'manifest.json', problem: 'manifest altered' }); for (const f of m.files) { const p = path.join(outDir, f.name); if (!fs.existsSync(p)) { problems.push({ file: f.name, problem: 'missing' }); continue; } const buf = fs.readFileSync(p); if (crypto.createHash('sha256').update(buf).digest('hex') !== f.sha256) { problems.push({ file: f.name, problem: 'hash differs' }); continue; } try { open(f.name, buf); } catch { problems.push({ file: f.name, problem: 'cannot decrypt (wrong key or tampering)' }); } } return { ok: problems.length === 0, files: m.files.length, problems }; },
      read(outDir, table) { if (!/^[a-z0-9_]+$/.test(table)) throw badRequest('bad table'); const name = `${table}.ndjson.enc`; const text = open(name, fs.readFileSync(path.join(outDir, name))).toString(); return text ? text.split('\n').map((l) => JSON.parse(l)) : []; },
      /** Registers a recurring job (default daily) that writes a dated encrypted backup under PROCTOR_BACKUP_DIR and prunes all but the newest N. */
      async schedule(principal, { everyHours = 24 } = {}) { need(ctx, principal, 'backup.access'); if (!Number.isInteger(everyHours) || everyHours < 1 || everyHours > 168) throw badRequest('everyHours must be 1 to 168'); return ctx.svc.b5JobSchedules.register(principal, { name: 'backup.encrypted', jobType: 'backup.encrypted', everyMs: everyHours * 3600000, payload: {} }); },
      prune(baseDir, keep = 7) { const dirs = fs.existsSync(baseDir) ? fs.readdirSync(baseDir).filter((d) => /^enc-\d{8}T\d{6}Z$/.test(d)).sort() : []; const drop = dirs.slice(0, Math.max(0, dirs.length - keep)); for (const d of drop) fs.rmSync(path.join(baseDir, d), { recursive: true, force: true }); return { removed: drop, kept: dirs.length - drop.length }; },
    };
    registerHandler(ctx, { type: 'backup.encrypted', handler: async () => { const base = process.env.PROCTOR_BACKUP_DIR; if (!base) return { skipped: 'PROCTOR_BACKUP_DIR not set' }; const stamp = new Date(ctx.clock.now()).toISOString().replace(/[-:]|\.\d{3}/g, ''); const dir = path.join(base, `enc-${stamp}`); const r = await svc.create(null, dir); const v = svc.verify(dir); if (!v.ok) throw new Error('backup failed verification'); return { ...r, ...svc.prune(base) }; }, timeoutMs: 600000, maxAttempts: 2, irreversible: false });
    return svc;
  },
);
