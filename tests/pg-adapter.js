/**
 * TEST-ONLY PostgreSQL adapter that talks to a real PostgreSQL server through one long-lived `psql` process, because the `pg` npm package
 * cannot be installed in this sandbox. It lets the same test-suite run against real PostgreSQL (npm run test:pg) to catch SQL that only
 * SQLite accepts. It is NOT used in production (src/kernel/db.js createPgDb uses the `pg` driver).
 * Differences from node-pg: rows come back via json_agg (timestamps as ISO strings, bigint as numbers), and parameters are inlined as
 * quoted literals, so "could not determine data type of parameter" errors cannot be reproduced here.
 */
import { spawn } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';

const als = new AsyncLocalStorage();
const lit = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
};
const inline = (sql, params) => sql.replace(/\$(\d+)/g, (_, n) => lit(params[Number(n) - 1]));
const SEP = '@@END@@';

export async function createPgTestDb({ host = '/tmp', port = 5433, db = 'measur', migrationsDir } = {}) {
  const child = spawn('psql', ['-h', host, '-p', String(port), '-U', 'postgres', '-d', db, '-At', '-q', '-X'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = ''; let waiter = null;
  child.stdout.on('data', (d) => { buf += d.toString(); if (waiter && buf.includes(SEP)) { const w = waiter; waiter = null; w(); } });
  child.stderr.on('data', (d) => { buf += '\n[stderr] ' + d.toString(); });
  const exec = (stmt) => new Promise((resolve) => {
    waiter = () => {
      const [body] = buf.split(SEP); buf = buf.slice(buf.indexOf(SEP) + SEP.length).replace(/^\n/, '');
      resolve(body);
    };
    // the sentinel line reports the error state of the statement that preceded it
    child.stdin.write(stmt.trim().replace(/;?\s*$/, ';') + `\n\\echo :ERROR :LAST_ERROR_SQLSTATE :LAST_ERROR_MESSAGE\n\\echo ${SEP}\n`);
  });
  const run = async (sql, params = []) => {
    const text = inline(sql, params);
    const isRead = /^\s*(select|with)\b/i.test(text) || /\breturning\b/i.test(text);
    let stmt = text;
    if (isRead) stmt = /^\s*(select|with)\b/i.test(text) && !/\b(insert|update|delete)\b/i.test(text.replace(/'(?:[^']|'')*'/g, ''))
      ? `SELECT COALESCE(jsonb_agg(to_jsonb(t)), '[]'::jsonb) FROM (${text.replace(/;\s*$/, '')}) t`
      : `WITH x AS (${text.replace(/;\s*$/, '')}) SELECT COALESCE(jsonb_agg(to_jsonb(x)), '[]'::jsonb) FROM x`;
    const out = await exec(stmt);
    const lines = out.split('\n').filter((l) => l.length);
    const status = lines.findLast((l) => /^(true|false) /.test(l));
    if (status && status.startsWith('true')) {
      const m = /^true (\S*) (.*)$/.exec(status);
      const e = new Error(m ? m[2] : status); e.code = m && m[1]; e.sql = text.slice(0, 300); throw e;
    }
    if (isRead) { const j = lines.find((l) => l.startsWith('[') && !l.startsWith('[stderr]')); if (!j && lines.some((l) => l.startsWith('[stderr]'))) { const e = new Error(lines.join(' ').slice(0, 400)); e.sql = text.slice(0, 300); throw e; } return { rows: j ? JSON.parse(j) : [], rowCount: 0 }; }
    return { rows: [], rowCount: Number((lines.find((l) => /^\d+$/.test(l)) ?? 0)) };
  };
  // INSERT/UPDATE/DELETE row counts: ask psql for them via GET DIAGNOSTICS-less trick: wrap in CTE count
  const runDml = async (sql, params = []) => {
    const text = inline(sql, params).replace(/;\s*$/, '');
    if (/^\s*(insert|update|delete)\b/i.test(text) && !/\breturning\b/i.test(text)) {
      const out = await exec(`WITH x AS (${text} RETURNING 1) SELECT COUNT(*) FROM x`);
      const lines = out.split('\n').filter((l) => l.length);
      const status = lines.findLast((l) => /^(true|false) /.test(l));
      if (status && status.startsWith('true')) { const m = /^true (\S*) (.*)$/.exec(status); const e = new Error(m ? m[2] : status); e.code = m && m[1]; throw e; }
      return { rows: [], rowCount: Number(lines.find((l) => /^\d+$/.test(l)) ?? 0) };
    }
    return run(sql, params);
  };
  let chain = Promise.resolve();
  const enqueue = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

  await exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  const dir = migrationsDir || path.resolve(new URL('../migrations', import.meta.url).pathname);
  for (const f of fs.readdirSync(dir).filter((n) => /^\d+_.*\.sql$/.test(n) && !n.endsWith('.down.sql')).sort()) {
    const out = await exec(fs.readFileSync(path.join(dir, f), 'utf8').replace(/\\/g, '\\\\'));
    if (/true \S+ /.test(out)) throw new Error(`migration ${f} failed: ${out}`);
  }
  await exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  for (const f of fs.readdirSync(dir).filter((n) => /^\d+_.*\.sql$/.test(n) && !n.endsWith('.down.sql')).sort()) await exec(`INSERT INTO schema_migrations VALUES ('${f}', '${new Date().toISOString()}')`);
  return {
    kind: 'postgres-psql',
    query: (sql, params) => (als.getStore() ? runDml(sql, params) : enqueue(() => runDml(sql, params))),
    async tx(fn) {
      if (als.getStore()) return fn();
      return enqueue(async () => {
        await exec('BEGIN');
        try { const out = await als.run({ pg: true }, fn); await exec('COMMIT'); return out; }
        catch (e) { await exec('ROLLBACK'); throw e; }
      });
    },
    isUniqueViolation: (e) => !!e && (e.code === '23505' || /duplicate key value/i.test(String(e.message))),
    disableTrigger: (table, trigger) => exec(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`),
    async close() { child.stdin.end(); child.kill(); },
  };
}
