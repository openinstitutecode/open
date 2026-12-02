import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Database adapter. Services call db.query(sql, params) with PostgreSQL-style $1 placeholders.
 * Inside db.tx(fn) every db.query() call transparently joins the transaction (AsyncLocalStorage),
 * so services never pass transaction handles around.
 */

const als = new AsyncLocalStorage();

export async function createPgDb(connectionString, { pgModule = null, max = 10, connectionTimeoutMillis = 5000, idleTimeoutMillis = 30000, statementTimeoutMs = 0, onPoolError = (e) => console.error('database pool error (idle connection dropped):', String(e && e.message).slice(0, 200)) } = {}) {
  const pg = pgModule ? (pgModule.default || pgModule) : (await import('pg')).default; // declared dependency; loaded only when PostgreSQL is used
  const pool = new pg.Pool({ connectionString, max, connectionTimeoutMillis, idleTimeoutMillis, keepAlive: true, ...(statementTimeoutMs ? { statement_timeout: statementTimeoutMs } : {}) });
  // PRO-B9-DB-020: an idle connection that the server drops (restart, failover, network) emits 'error' on the pool. Without a listener Node treats it as
  // an uncaught exception and the whole process exits. pg discards the broken client itself, so logging is all that is needed; the next query gets a new one.
  pool.on('error', (e) => { try { onPoolError(e); } catch { /* a failing logger must not become the crash */ } });
  return {
    kind: 'postgres',
    async query(sql, params = []) {
      const ctx = als.getStore();
      const r = await (ctx ? ctx.client : pool).query(sql, params);
      return { rows: r.rows, rowCount: r.rowCount };
    },
    async tx(fn) {
      if (als.getStore()) return fn(); // already in a transaction
      const client = await pool.connect(); let broken = null; const onErr = (e) => { broken = e; };
      client.on?.('error', onErr); // a connection that drops between two statements of a transaction emits 'error' on the client
      try {
        await client.query('BEGIN');
        const out = await als.run({ client }, fn);
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch((re) => { broken = broken || re; });
        throw e;
      } finally {
        client.removeListener?.('error', onErr);
        client.release(broken || undefined); // releasing with an error destroys the connection instead of putting a broken one back in the pool
      }
    },
    isUniqueViolation: (e) => e && e.code === '23505',
    /** Pool statistics for PRO-B5-DB-004 / OBS-006. */
    poolStats() { return { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount, max }; },
    async close() { await pool.end(); },
  };
}

/** Translate the PostgreSQL migration to SQLite for the automated test-suite only. */
export function translateForSqlite(pgSql) {
  return pgSql
    .replace(/CREATE OR REPLACE FUNCTION[\s\S]*?\$\$ LANGUAGE plpgsql;/g, '')
    .replace(/CREATE TRIGGER[\s\S]*?EXECUTE FUNCTION \w+\(\);/g, '')
    .replace(/^--@sqlite /gm, '')
    .replace(/\bJSONB\b/g, 'TEXT')
    .replace(/\bTIMESTAMPTZ\b/g, 'TEXT')
    .replace(/\bDOUBLE PRECISION\b/g, 'REAL')
    .replace(/\bBIGINT\b/g, 'INTEGER');
}

export async function createSqliteDb({ migrationsDir } = {}) {
  const { DatabaseSync } = await import('node:sqlite');
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  const dir = migrationsDir || path.resolve(new URL('../../migrations', import.meta.url).pathname);
  const files = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f) && !f.endsWith('.down.sql')).sort();
  raw.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  for (const f of files) { raw.exec(translateForSqlite(fs.readFileSync(path.join(dir, f), 'utf8'))); raw.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(f, new Date().toISOString()); }

  const run = (sql, params = []) => {
    const stmt = raw.prepare(sql.replace(/\$(\d+)/g, '?$1'));
    const p = params.map((x) => (x === undefined ? null : typeof x === 'boolean' ? (x ? 1 : 0) : x));
    if (/^\s*(select|with)\b/i.test(sql) || /\breturning\b/i.test(sql)) {
      return { rows: stmt.all(...p).map((r) => ({ ...r })) };
    }
    const r = stmt.run(...p);
    return { rows: [], rowCount: Number(r.changes) };
  };

  let chain = Promise.resolve(); // serialise top-level work: one connection
  const enqueue = (fn) => {
    const p = chain.then(fn, fn);
    chain = p.catch(() => {});
    return p;
  };

  return {
    kind: 'sqlite',
    raw,
    async query(sql, params) {
      if (als.getStore()) return run(sql, params);
      return enqueue(() => run(sql, params));
    },
    async tx(fn) {
      if (als.getStore()) return fn();
      return enqueue(async () => {
        raw.exec('BEGIN');
        try {
          const out = await als.run({ sqlite: true }, fn);
          raw.exec('COMMIT');
          return out;
        } catch (e) {
          raw.exec('ROLLBACK');
          throw e;
        }
      });
    },
    isUniqueViolation: (e) => !!e && /UNIQUE constraint failed/i.test(String(e.message)),
    poolStats() { return { total: 1, idle: 1, waiting: 0, max: 1 }; },
    async close() { raw.close(); },
  };
}

export async function runMigrations(db, dir) {
  await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const done = new Set((await db.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  const files = fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f) && !f.endsWith('.down.sql')).sort();
  const applied = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(dir, f), 'utf8');
    await db.tx(async () => {
      await db.query(sql);
      await db.query('INSERT INTO schema_migrations (name, applied_at) VALUES ($1, $2)', [f, new Date().toISOString()]);
    });
    applied.push(f);
  }
  return applied;
}
