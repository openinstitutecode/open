#!/usr/bin/env node
// Real PostgreSQL outage drill (PRO-B9-DB-020). Needs a reachable PostgreSQL and the `pg` package (npm ci).
//   DATABASE_URL=postgres://user:pass@127.0.0.1:5432/proctor node scripts/db-outage-drill.js
// It puts a TCP proxy between this script and the database, then does what a real outage does: cuts every open connection, refuses new ones for a while,
// and lets them through again. It checks that the process survives, requests fail with 503 during the outage, reads recover by themselves,
// and the outage is recorded. Run it against a disposable database. It writes only to the b9_db_outages table.
import net from 'node:net';
import { createPgDb } from '../src/kernel/db.js';
import { createResilientDb } from '../src/lib/resilient-db.js';

const url = process.env.DATABASE_URL; if (!url) { console.error('Set DATABASE_URL'); process.exit(2); }
const target = new URL(url); const host = target.hostname; const port = Number(target.port || 5432);
let accepting = true; const sockets = new Set();
const proxy = net.createServer((client) => { if (!accepting) { client.destroy(); return; } const up = net.connect(port, host); sockets.add(client); sockets.add(up); const drop = () => { client.destroy(); up.destroy(); sockets.delete(client); sockets.delete(up); }; client.on('error', drop); up.on('error', drop); client.on('close', drop); up.on('close', drop); client.pipe(up); up.pipe(client); });
await new Promise((r) => proxy.listen(0, '127.0.0.1', r)); const via = new URL(url); via.hostname = '127.0.0.1'; via.port = String(proxy.address().port);
const results = []; const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`); };
process.on('uncaughtException', (e) => { check('the process survived (no uncaught exception)', false, e.message); process.exit(1); });

const raw = await createPgDb(via.toString(), { max: 4, connectionTimeoutMillis: 1500, onPoolError: (e) => console.log('  pool error handled:', e.message.slice(0, 80)) });
const events = []; const db = createResilientDb(raw, { retries: 4, baseMs: 100, capMs: 800, maxTotalMs: 6000, breakerThreshold: 4, breakerCooldownMs: 2000, onEvent: (e) => events.push(e.kind) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await db.query('CREATE TABLE IF NOT EXISTS b9_db_outages (id TEXT PRIMARY KEY, started_at TIMESTAMPTZ NOT NULL, ended_at TIMESTAMPTZ, failures INTEGER NOT NULL, retries INTEGER NOT NULL, shed INTEGER NOT NULL, last_error TEXT, recovered INTEGER NOT NULL)');
  check('a query works before the outage', (await db.query('SELECT 1 AS n')).rows[0].n === 1);
  // 1. cut every open connection while the pool holds idle ones
  await db.query('SELECT pg_sleep(0.1)'); for (const s of sockets) s.destroy(); await sleep(300);
  const r1 = await db.query('SELECT 2 AS n').then((r) => r.rows[0].n, (e) => `error ${e.code}`); check('after every connection was cut, the next read succeeds on a new connection', r1 === 2, String(r1));
  // 2. refuse new connections for 4 seconds
  accepting = false; for (const s of sockets) s.destroy(); let code = null; const t0 = Date.now(); try { await db.query('SELECT 3'); } catch (e) { code = e.code; } check('during the outage a read fails with database_unavailable (503), not a hang or a crash', code === 'database_unavailable' && Date.now() - t0 < 9000, `${code} after ${Date.now() - t0} ms`);
  let shed = null; try { await db.query('SELECT 4'); } catch (e) { shed = e.details?.reason; } check('the circuit is open and requests are turned away at once', db.recovery.stats().state === 'open' && shed === 'circuit_open', shed);
  let writeCode = null; try { await db.query('INSERT INTO b9_db_outages (id,started_at,failures,retries,shed,recovered) VALUES ($1, now(), 0, 0, 0, 0)', ['drill-write']); } catch (e) { writeCode = e.code; } check('a write during the outage is refused cleanly', ['database_unavailable', 'database_outcome_unknown'].includes(writeCode), writeCode);
  // 3. let connections through again
  accepting = true; await sleep(2300); const r3 = await db.query('SELECT 5 AS n').then((r) => r.rows[0].n, (e) => `error ${e.code}`); check('after the database is reachable and the cool-down passed, one request closes the circuit', r3 === 5 && db.recovery.stats().state === 'closed', String(r3));
  const rec = (await db.query('SELECT failures, shed, recovered FROM b9_db_outages WHERE recovered=1 ORDER BY started_at DESC LIMIT 1')).rows[0]; check('the outage was recorded with its failures', rec && Number(rec.failures) >= 1, JSON.stringify(rec));
  const tx = await db.tx(async () => (await db.query('SELECT 6 AS n')).rows[0].n); check('transactions work again', tx === 6);
} catch (e) { check('the drill ran to the end', false, e.message); } finally { await raw.close().catch(() => {}); proxy.close(); }
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed; events seen: ${[...new Set(events)].join(', ')}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
