import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';
import { iso, sha256, j, uuid } from '../../kernel/util.js';
import { classifySql, tablesIn, need } from './_util.js';

/** Accounts and the statement classes each may run. An operational account never gets DDL; reporting never gets writes. */
export const ACCOUNTS = { reporting: ['read'], operator: ['read', 'write'], migrator: ['read', 'write', 'ddl'] };
const DENY_TABLES = new Set(['mfa_enrolments', 'proctoring_candidate_responses', 'b6_service_credentials', 'b6_revocations', 'b6_break_glass', 'b6_download_tickets', 'proctoring_devices', 'proctoring_device_pairings', 'stepup_challenges']);

export default defineService(
  { code: 'PRO-B6-DB-021', key: 'b6ReadWriteSeparation', name: 'Read/Write Access Separation', status: 'built' },
  (ctx) => ({
    accounts() { return ACCOUNTS; },
    /** Throws unless the named database account may run this statement class. Used by scripts and tools that connect with a given role. */
    assertAllowed(account, sql) {
      const allowed = ACCOUNTS[account]; if (!allowed) throw badRequest(`unknown database account ${account}`);
      const c = classifySql(sql); if (c.kind === 'multi' || c.kind === 'unknown') throw forbidden(`statement refused: ${c.kind}`, 'sql_refused');
      if (!allowed.includes(c.kind)) throw forbidden(`account ${account} may not run ${c.kind} statements`, 'sql_class_denied'); return c.kind;
    },
    /** Support/operations read access: one SELECT, no sensitive tables, bounded rows and time, every query audited with its hash (not its parameters). */
    async readOnly(principal, sql, params = [], { limit = 200 } = {}) {
      need(ctx, principal, 'ops.manage'); const text = String(sql).trim().replace(/;+\s*$/, ''); if (text.length > 4000) throw badRequest('statement too long');
      this.assertAllowed('reporting', text); const tables = tablesIn(text); if (!tables.length) throw badRequest('query must read from a table');
      const denied = tables.filter((t) => DENY_TABLES.has(t)); if (denied.length) throw forbidden(`table not available through read-only access: ${denied.join(', ')}`, 'table_denied');
      const cap = Math.min(Math.max(1, Number(limit) || 200), 1000); const t0 = Date.now();
      const rows = (await ctx.svc.b6QueryTimeout.run('readonly', () => ctx.db.query(`SELECT * FROM (${text}) AS q LIMIT ${cap}`, params))).rows;
      await ctx.db.query('INSERT INTO b6_readonly_queries (id,actor,sql_hash,tables,row_count,elapsed_ms,at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [uuid(), principal.userRef, sha256(text), j(tables), rows.length, Date.now() - t0, iso(ctx.clock.now())]);
      return { rows, truncated: rows.length === cap, tables };
    },
  }),
);
