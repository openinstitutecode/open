import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
export * from '../b5/_util.js';

export const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); });
export const percentile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))] : null);
export function stats(values) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return { count: 0, min: null, max: null, mean: null, p50: null, p95: null, p99: null };
  return { count: v.length, min: v[0], max: v[v.length - 1], mean: v.reduce((a, b) => a + b, 0) / v.length, p50: percentile(v, 50), p95: percentile(v, 95), p99: percentile(v, 99) };
}
export const rnd = (n = 40) => crypto.randomBytes(n).toString('base64url').slice(0, n);
export const fingerprint = (secret) => crypto.createHash('sha256').update(String(secret)).digest('hex').slice(0, 16);

/** An entirely separate context (own in-memory database, own evidence directory, own secrets) so test and drill services never touch production rows. */
export async function isolatedContext({ db: shared = null, clock = null } = {}) {
  const [{ createSqliteDb }, { createContext }, { loadConfig }] = await Promise.all([import('../../kernel/db.js'), import('../../kernel/context.js'), import('../security/PRO-SEC-009.secrets.js')]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b6-iso-'));
  const env = { PROCTOR_JWT_SECRET: rnd(40), PROCTOR_TOKEN_SECRET: rnd(40), PROCTOR_WEBHOOK_SECRET: rnd(40), PROCTOR_KEYS: JSON.stringify({ k1: crypto.randomBytes(32).toString('base64') }), PROCTOR_ACTIVE_KEY: 'k1', PROCTOR_EVIDENCE_DIR: dir, PROCTOR_INSTITUTION_ID: 'measur', PROCTOR_PUBLIC_BASE_URL: 'http://localhost' };
  const db = shared || (await createSqliteDb());
  const ctx = await createContext({ db, config: loadConfig(env), clock: clock || { now: () => Date.now() }, log: { error() {}, warn() {}, log() {} } });
  return { ctx, db, dir, close: async () => { fs.rmSync(dir, { recursive: true, force: true }); if (!shared) await db.close?.(); } };
}

/** Classifies one SQL statement; anything that is not a plain SELECT/WITH is treated as a write (or schema change). */
export function classifySql(sql) {
  const s = String(sql).replace(/--.*$/gm, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').trim().replace(/;+\s*$/, '');
  if (s.includes(';')) return { kind: 'multi', statements: s.split(';').length };
  const head = /^\s*(\w+)/.exec(s)?.[1]?.toLowerCase() || '';
  if (['create', 'alter', 'drop', 'truncate', 'attach', 'detach', 'vacuum', 'reindex', 'pragma', 'grant', 'revoke', 'copy'].includes(head)) return { kind: 'ddl', head };
  if (['insert', 'update', 'delete', 'replace', 'merge', 'call', 'do'].includes(head)) return { kind: 'write', head };
  if (['select', 'with', 'explain', 'values'].includes(head)) return /\b(insert|update|delete|drop|alter|create|attach|pragma)\b/i.test(s) ? { kind: 'write', head } : { kind: 'read', head };
  return { kind: 'unknown', head };
}
export const tablesIn = (sql) => [...new Set([...String(sql).matchAll(/\b(?:from|join)\s+([a-z_][a-z0-9_]*)/gi)].map((m) => m[1].toLowerCase()))];
export const semverCmp = (a, b) => { const A = String(a).replace(/^[v^~=]/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0), B = String(b).replace(/^[v^~=]/, '').split(/[.-]/).map((x) => parseInt(x, 10) || 0); for (let i = 0; i < 3; i++) { if ((A[i] || 0) !== (B[i] || 0)) return (A[i] || 0) < (B[i] || 0) ? -1 : 1; } return 0; };
export const rangeHit = (version, range) => String(range).split('||').some((part) => part.trim().split(/\s+/).filter(Boolean).every((c) => { const m = /^(<=|>=|<|>|=)?(.+)$/.exec(c); const op = m[1] || '='; const r = semverCmp(version, m[2]); return op === '<' ? r < 0 : op === '<=' ? r <= 0 : op === '>' ? r > 0 : op === '>=' ? r >= 0 : r === 0; }));
export const projectRoot = () => path.resolve(new URL('../../../', import.meta.url).pathname);
