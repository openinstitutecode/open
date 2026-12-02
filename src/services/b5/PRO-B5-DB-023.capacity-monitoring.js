import fs from 'node:fs';
import { defineService } from '../../kernel/define.js';
import { iso, j, ms, pj, uuid } from '../../kernel/util.js';

const TABLES = ['proctoring_sessions', 'proctoring_evidence', 'proctoring_audit_logs', 'proctoring_events', 'b5_events', 'b5_jobs', 'b5_notifications', 'b5_session_transitions'];

export default defineService(
  { code: 'PRO-B5-DB-023', key: 'b5Capacity', name: 'Database Capacity Monitoring', status: 'built' },
  (ctx) => ({
    /** Row counts for the growth-prone tables, total evidence bytes, database size (where the engine reports it) and pool saturation. */
    async sample() {
      const tables = {};
      for (const t of TABLES) { try { tables[t] = Number((await ctx.db.query(`SELECT COUNT(*) AS n FROM ${t}`)).rows[0].n); } catch { tables[t] = null; } }
      try { tables._dbBytes = ctx.config.databaseUrl ? Number((await ctx.db.query('SELECT pg_database_size(current_database()) AS n')).rows[0].n) : Number((await ctx.db.query('SELECT page_count * page_size AS n FROM pragma_page_count(), pragma_page_size()')).rows[0].n); } catch { tables._dbBytes = null; }
      const evBytes = Number((await ctx.db.query("SELECT COALESCE(SUM(size_bytes),0) AS n FROM proctoring_evidence WHERE state='sealed'")).rows[0].n);
      const pool = ctx.db.poolStats?.() || {}; const id = uuid();
      await ctx.db.query('INSERT INTO b5_capacity_samples (id,at,tables,evidence_bytes,pool) VALUES ($1,$2,$3,$4,$5)', [id, iso(ctx.clock.now()), j(tables), evBytes, j(pool)]);
      let diskFreeBytes = null; try { const s = fs.statfsSync(ctx.config.evidenceDir); diskFreeBytes = Number(s.bavail) * Number(s.bsize); } catch { /* not supported on this platform */ }
      return { id, tables, evidenceBytes: evBytes, pool, poolUtilisation: pool.max ? Math.round(((pool.total - pool.idle) / pool.max) * 100) : null, diskFreeBytes };
    },
    /** Growth between the oldest and newest sample in the window, and (if disk space is known) the projected days until the evidence volume is full. */
    async growth({ days = 7 } = {}) {
      const rows = (await ctx.db.query('SELECT at, tables, evidence_bytes FROM b5_capacity_samples WHERE at >= $1 ORDER BY at', [iso(ctx.clock.now() - days * 86400000)])).rows;
      if (rows.length < 2) return { samples: rows.length, enough: false };
      const a = rows[0]; const b = rows[rows.length - 1]; const spanDays = Math.max(1 / 24, (ms(b.at) - ms(a.at)) / 86400000); const ta = pj(a.tables); const tb = pj(b.tables);
      const perDay = Object.fromEntries(Object.keys(tb).filter((k) => !k.startsWith('_') && ta[k] != null && tb[k] != null).map((k) => [k, Math.round(((tb[k] - ta[k]) / spanDays) * 10) / 10]));
      const evPerDay = (Number(b.evidence_bytes) - Number(a.evidence_bytes)) / spanDays; const cur = await this.sample().catch(() => null);
      return { samples: rows.length, enough: true, rowsPerDay: perDay, evidenceBytesPerDay: Math.round(evPerDay), daysUntilVolumeFull: cur?.diskFreeBytes && evPerDay > 0 ? Math.round(cur.diskFreeBytes / evPerDay) : null };
    },
  }),
);
