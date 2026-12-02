import crypto from 'node:crypto';
export * from '../b6/_util.js';
import { iso, j, pj, uuid } from '../../kernel/util.js';
import { badRequest } from '../../kernel/errors.js';

/** Inserts one row into a b7 table; returns the id. Columns are given as an object so a typo is a thrown error, not a silent null. */
export async function put(ctx, table, row) {
  const cols = Object.keys(row); const id = row.id ?? uuid(); const data = { id, ...row };
  const all = Object.keys(data);
  await ctx.db.query(`INSERT INTO ${table} (${all.join(',')}) VALUES (${all.map((_, i) => `$${i + 1}`).join(',')})`, all.map((c) => (data[c] !== null && typeof data[c] === 'object' ? j(data[c]) : data[c])));
  void cols; return id;
}
export const rows = async (ctx, sql, params = []) => (await ctx.db.query(sql, params)).rows;
export const one = async (ctx, sql, params = []) => (await ctx.db.query(sql, params)).rows[0] || null;
export const count = async (ctx, sql, params = []) => Number((await one(ctx, sql, params))?.n ?? 0);
export const nowIso = (ctx) => iso(ctx.clock.now());
export const hex = (n = 16) => crypto.randomBytes(n).toString('hex');
export const parse = (v, d = null) => (v === null || v === undefined ? d : pj(v));
export const round = (n, d = 1) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
export const pct = (a, b) => (b ? round((100 * a) / b) : 0);
export const asArray = (v) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]);
export const oneOf = (v, list, label) => { if (!list.includes(v)) { throw badRequest(`${label} must be one of ${list.join(', ')}`); } return v; };
