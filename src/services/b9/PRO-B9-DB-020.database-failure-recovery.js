import { EventEmitter } from 'node:events';
import { defineService } from '../../kernel/define.js';
import { need, rows, audit } from './_b9.js';
import { createResilientDb, classify } from '../../lib/resilient-db.js';
import { createPgDb } from '../../kernel/db.js';
import { isolatedContext } from '../b6/_util.js';

/** A stand-in for the `pg` module: a Pool that can be taken down and brought back, emits 'error' for a dropped idle connection, and records how clients are released. */
export function fakePg() {
  const state = { down: false, released: [], queries: [] };
  class Client extends EventEmitter { async query(sql) { state.queries.push(sql); if (state.down) { const e = new Error('connect ECONNREFUSED 127.0.0.1:5432'); e.code = 'ECONNREFUSED'; throw e; } return { rows: [{ n: 1 }], rowCount: 1 }; } release(err) { state.released.push(err ? 'destroyed' : 'returned'); } }
  class Pool extends EventEmitter { constructor(o) { super(); this.options = o; state.pool = this; this.totalCount = 0; this.idleCount = 0; this.waitingCount = 0; } async query(sql) { return new Client().query(sql); } async connect() { if (state.down) { const e = new Error('timeout exceeded when trying to connect'); throw e; } const c = new Client(); state.lastClient = c; return c; } async end() {} }
  return { default: { Pool }, state };
}

export default defineService(
  { code: 'PRO-B9-DB-020', key: 'b9DbRecovery', name: 'Database Failure Recovery', status: 'blackbox',
    limitations: 'The recovery logic is tested end to end: failures are classified, reads and refused connections are retried, a write whose connection broke mid-flight is never repeated, transactions are retried only on request, a circuit breaker fails fast and probes, every outage is recorded, and the PostgreSQL adapter survives a dropped idle connection and destroys a broken one. All of it ran against a flaky SQLite adapter and a FAKE pg module. It has NOT been run against a real PostgreSQL server that is stopped and started, a failover, or a network partition, so the error codes and timings of the real pg driver are as documented, not observed. scripts/db-outage-drill.js does that drill against a real server.' },
  (ctx) => ({
    classify,
    /** Is this process running with the recovery layer, what state is the circuit in, and does the database answer right now? */
    async status(p) {
      need(ctx, p, 'ops.manage', 'admin.console'); const r = ctx.db.recovery; if (!r) return { wrapped: false, note: 'The recovery layer is not installed on this database connection (PROCTOR_DB_RETRY=0, or a test connection).' };
      return { wrapped: true, ...r.stats(), probe: await r.probe() };
    },
    async history(p, { limit = 20 } = {}) { need(ctx, p, 'ops.manage', 'admin.console'); const l = Math.min(100, Math.max(1, Number(limit) || 20)); return { stored: (await rows(ctx, 'SELECT id,started_at,ended_at,failures,retries,shed,last_error FROM b9_db_outages ORDER BY started_at DESC LIMIT $1', [l])), sinceStart: ctx.db.recovery?.recent() ?? [] }; },
    /** Runs the whole recovery behaviour against an isolated database that is made to fail on command. Nothing real is touched. */
    async drill(p) {
      need(ctx, p, 'qa.run', 'ops.manage'); const steps = []; const iso = await isolatedContext(); const real = iso.db; const T = { now: 1_000_000 }; const events = [];
      let fail = null; let calls = 0; const err = (code, msg) => { const e = new Error(msg); e.code = code; return e; };
      const flaky = { kind: 'sqlite', query: async (sql, prm) => { calls++; if (fail && fail.n > 0) { fail.n--; throw fail.make(); } return real.query(sql, prm); }, tx: (fn) => real.tx(fn), isUniqueViolation: real.isUniqueViolation, close: async () => {} };
      const mk = (extra = {}) => createResilientDb(flaky, { now: () => T.now, sleep: async (ms) => { T.now += ms; }, random: () => 1, retries: 3, baseMs: 10, breakerThreshold: 4, breakerCooldownMs: 1000, onEvent: (e) => events.push(e.kind), ...extra });
      const step = (name, ok, detail) => steps.push({ name, ok: !!ok, ...(detail ? { detail } : {}) });
      try {
        await real.query('CREATE TABLE b9_drill_probe (k TEXT PRIMARY KEY, n INTEGER NOT NULL)'); await real.query("INSERT INTO b9_drill_probe (k,n) VALUES ('before',1)");
        let W = mk(); fail = { n: 2, make: () => err('ECONNREFUSED', 'connect ECONNREFUSED') }; let r = await W.query('SELECT n FROM b9_drill_probe WHERE k=$1', ['before']); step('a read survives two refused connections', Number(r.rows[0].n) === 1);
        W = mk(); fail = { n: 2, make: () => err('ECONNREFUSED', 'connect ECONNREFUSED') }; await W.query("INSERT INTO b9_drill_probe (k,n) VALUES ('w1',1)"); step('a write refused at connect is retried and applied exactly once', Number((await real.query("SELECT COUNT(*) AS c FROM b9_drill_probe WHERE k='w1'")).rows[0].c) === 1);
        W = mk(); fail = { n: 1, make: () => err('ECONNRESET', 'read ECONNRESET') }; let e1 = null; try { await W.query("INSERT INTO b9_drill_probe (k,n) VALUES ('w2',1)"); } catch (e) { e1 = e; } step('a write cut off mid-flight is not repeated and says its outcome is unknown', e1 && e1.status === 503 && e1.code === 'database_outcome_unknown' && Number((await real.query("SELECT COUNT(*) AS c FROM b9_drill_probe WHERE k='w2'")).rows[0].c) === 0);
        W = mk(); fail = { n: 1, make: () => err('ECONNRESET', 'read ECONNRESET') }; let e2 = null; try { await W.tx(async () => { await W.query('SELECT 1 AS x'); }); } catch (e) { e2 = e; } step('a transaction is not retried by default', e2 && e2.status === 503);
        W = mk(); fail = { n: 2, make: () => err('40001', 'could not serialize access') }; let ran = 0; await W.tx(async () => { ran++; await W.query('SELECT 1 AS x'); }, { retry: true }).catch(() => {}); step('a transaction that asked for it is retried after a serialization failure', ran >= 1 && !fail.n);
        W = mk(); fail = { n: 99, make: () => err('ECONNREFUSED', 'connect ECONNREFUSED') }; for (let i = 0; i < 3; i++) await W.query('SELECT 1 AS x').catch(() => {}); const before = calls; let shed = null; try { await W.query('SELECT 1 AS x'); } catch (e) { shed = e; } step('after repeated failures the circuit opens and requests fail fast without touching the database', W.recovery.stats().state === 'open' && shed && shed.status === 503 && shed.details.retryAfterSec >= 1 && calls === before);
        fail = null; T.now += 1500; r = await W.query('SELECT n FROM b9_drill_probe WHERE k=$1', ['before']); step('after the cool-down one probe request closes the circuit when the database is back', W.recovery.stats().state === 'closed' && Number(r.rows[0].n) === 1);
        const rec = await real.query('SELECT failures,shed,recovered FROM b9_db_outages ORDER BY started_at DESC'); step('each outage is recorded with its failures and the requests turned away', rec.rows.length >= 1 && rec.rows.some((x) => Number(x.failures) >= 4 && Number(x.recovered) === 1));
        W = mk(); fail = { n: 3, make: () => err('ECONNREFUSED', 'connect ECONNREFUSED') }; const w = await W.recovery.waitUntilReady({ timeoutMs: 5000, intervalMs: 50 }); step('start-up waits for a database that is not up yet', w.ready === true && w.attempts >= 2);
        const fp = fakePg(); const logged = []; const db = await createPgDb('postgres://u:p@h/db', { pgModule: fp, onPoolError: (e) => logged.push(e.message) }); let crashed = false; try { fp.state.pool.emit('error', new Error('terminating connection due to administrator command')); } catch { crashed = true; } step('a dropped idle connection is logged and does not crash the process', !crashed && logged.length === 1);
        fp.state.down = false; await db.tx(async () => { await db.query('SELECT 1'); }); const clean = fp.state.released.at(-1); await db.tx(async () => { fp.state.lastClient.emit('error', new Error('Connection terminated')); await db.query('SELECT 1'); }); step('a connection that broke inside a transaction is destroyed, not returned to the pool', clean === 'returned' && fp.state.released.at(-1) === 'destroyed');
      } catch (e) { step('the drill itself ran', false, String(e.message).slice(0, 160)); } finally { await iso.close(); }
      await audit(ctx, p, 'db.recovery_drill', 'database', 'drill', { ok: steps.every((s) => s.ok), steps: steps.length });
      return { ok: steps.every((s) => s.ok), steps, events: [...new Set(events)] };
    },
  }),
);
