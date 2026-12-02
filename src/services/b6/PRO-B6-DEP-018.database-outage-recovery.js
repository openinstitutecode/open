import { defineService } from '../../kernel/define.js';
import { isolatedContext, sleep } from './_util.js';

const CONN = /(ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPIPE|connection terminated|Connection terminated|server closed the connection|57P01|57P03|08006|08001|08004|too many clients|the database system is (starting up|shutting down))/i;
export const isConnectionError = (e) => !!e && (CONN.test(String(e.code || '')) || CONN.test(String(e.message || '')));
const READ = /^\s*(select|with|explain|values)\b/i;

/**
 * Wraps a database adapter. Reads are retried with backoff when the connection fails (the pool will have been replaced by then). Writes are never retried blindly:
 * a write that failed on a dropped connection may or may not have been applied, so the caller (which holds an idempotency key) decides. Inside a transaction nothing is retried.
 */
export function wrapDb(db, { retries = 4, baseMs = 100, onEvent = () => {} } = {}) {
  let inTx = 0;
  const wrapped = Object.create(db);
  wrapped.query = async (sql, params) => {
    for (let attempt = 0; ; attempt++) {
      try { const r = await db.query(sql, params); if (attempt) onEvent({ kind: 'recovered', attempt }); return r; }
      catch (e) { if (!isConnectionError(e) || inTx || !READ.test(sql) || attempt >= retries) { if (isConnectionError(e)) onEvent({ kind: 'outage', error: String(e.message).slice(0, 80) }); throw e; } onEvent({ kind: 'retry', attempt: attempt + 1 }); await sleep(Math.min(5000, baseMs * 2 ** attempt)); }
    }
  };
  wrapped.tx = (fn) => db.tx(async () => { inTx++; try { return await fn(); } finally { inTx--; } });
  return wrapped;
}

export default defineService(
  { code: 'PRO-B6-DEP-018', key: 'b6DbOutageRecovery', name: 'Database Outage Recovery', status: 'built' },
  (ctx) => ({
    wrapDb, isConnectionError,
    /** Verifies the behaviour, in an isolated database: reads survive a short outage, writes are not duplicated, a transaction is not retried, and data written before the outage is intact after it. */
    async drill() {
      const steps = []; const iso = await isolatedContext(); const real = iso.db; let down = 0; const flaky = { ...real, kind: 'sqlite', query: async (sql, p) => { if (down > 0) { down--; const e = new Error('connect ECONNREFUSED 127.0.0.1:5432'); e.code = 'ECONNREFUSED'; throw e; } return real.query(sql, p); }, tx: (fn) => real.tx(fn), isUniqueViolation: real.isUniqueViolation };
      try {
        const W = wrapDb(flaky, { retries: 3, baseMs: 5 }); await real.query("CREATE TABLE b6_drill_probe (k TEXT PRIMARY KEY, n INTEGER NOT NULL)"); await real.query("INSERT INTO b6_drill_probe (k,n) VALUES ('before',1)");
        down = 2; const r = await W.query('SELECT n FROM b6_drill_probe WHERE k=$1', ['before']); steps.push({ name: 'read survives a two-failure outage', ok: Number(r.rows[0].n) === 1 });
        down = 1; let writeFailed = false; try { await W.query("INSERT INTO b6_drill_probe (k,n) VALUES ('w',1)"); } catch (e) { writeFailed = isConnectionError(e); } const wrote = (await real.query("SELECT COUNT(*) AS c FROM b6_drill_probe WHERE k='w'")).rows[0].c; steps.push({ name: 'write is surfaced, not silently retried (no duplicate)', ok: writeFailed && Number(wrote) === 0 });
        down = 1; let txFailed = false; try { await W.tx(async () => { await W.query('SELECT 1 AS x'); }); } catch (e) { txFailed = isConnectionError(e); } steps.push({ name: 'a query inside a transaction is not retried', ok: txFailed });
        down = 9; let gaveUp = false; try { await W.query('SELECT 1 AS x'); } catch { gaveUp = true; } down = 0; const back = await W.query('SELECT n FROM b6_drill_probe WHERE k=$1', ['before']); steps.push({ name: 'gives up after the retry limit, then recovers when the database returns', ok: gaveUp && Number(back.rows[0].n) === 1 });
      } finally { await iso.close(); }
      return { ok: steps.every((s) => s.ok), steps };
    },
  }),
);
