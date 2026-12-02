import { createPgDb, createSqliteDb, runMigrations } from './kernel/db.js';
import { createContext } from './kernel/context.js';
import { loadConfig } from './services/security/PRO-SEC-009.secrets.js';
import { startServer } from './api/server.js';
import { attachKioskWs } from './api/kiosk-ws.js';
import { startJobs } from './jobs/scheduler.js';
import path from 'node:path';
import { resolveKeyEnv } from './lib/kms.js';
import { resolveSecretEnv } from './services/b6/PRO-B6-DEP-011.secret-injection.js';
import { createResilientDb } from './lib/resilient-db.js';

const injected = resolveSecretEnv(process.env); if (injected.problems.length) throw new Error(`secret files: ${injected.problems.join('; ')}`);
const config = loadConfig(await resolveKeyEnv(injected.env)); // fails closed with a list of every problem; keys may come from env, a 0600 file or Vault
// SQLite exists for local smoke tests only and is refused in production.
const devSqlite = !config.databaseUrl && process.env.PROCTOR_ALLOW_SQLITE === '1' && process.env.NODE_ENV !== 'production';
if (!config.databaseUrl && !devSqlite) throw new Error('DATABASE_URL is required');
const rawDb = devSqlite ? await createSqliteDb() : await createPgDb(config.databaseUrl, { max: config.db.poolMax, connectionTimeoutMillis: config.db.connectTimeoutMs, statementTimeoutMs: config.db.statementTimeoutMs });
// PRO-B9-DB-020: reads and connection-refused statements are retried with backoff, a circuit breaker fails fast with 503 during an outage, and each outage is recorded.
const db = process.env.PROCTOR_DB_RETRY === '0' ? rawDb : createResilientDb(rawDb, { retries: config.db.retries, baseMs: config.db.retryBaseMs, capMs: config.db.retryCapMs, maxTotalMs: config.db.maxTotalMs, breakerThreshold: config.db.breakerThreshold, breakerCooldownMs: config.db.breakerCooldownMs, onEvent: (e) => { if (e.kind !== 'retry') console.warn('database:', JSON.stringify(e)); } });
if (db.recovery && !devSqlite) { const w = await db.recovery.waitUntilReady({ timeoutMs: config.db.waitAtStartMs, onWait: (x) => console.warn('waiting for the database:', x.error) }); if (!w.ready) throw new Error(`database not reachable after ${w.waitedMs} ms: ${w.error}`); }
if (process.env.PROCTOR_AUTO_MIGRATE === '1') {
  const applied = await runMigrations(db, path.resolve('migrations'));
  console.log('migrations applied:', applied);
}
const ctx = await createContext({ db, config });
await ctx.svc.portalAuth.refreshKeys().catch((e) => console.error('JWKS refresh failed (HS256 still works if enabled):', e.message));
await ctx.svc.b5StartupGate.assertStartable().then((r) => r.warnings.forEach((w) => console.warn('config warning:', w))); // refuses to start on invalid configuration, before anything is written
await ctx.svc.b5Inventory.sync('startup');
await ctx.svc.b5JobSchedules.ensureDefaults(); await ctx.svc.b5NotifTemplates.ensureDefaults();
const order = await ctx.svc.b5StartupOrder.run(); if (!order.ok) throw new Error(`startup ordering failed at ${order.failedAt}: ${order.reason}`);
const server = await startServer(ctx);
const kioskWs = attachKioskWs(server, ctx);
const stopJobs = config.jobs.enabled ? startJobs(ctx) : () => {};
console.log(`measur-proctoring listening on :${config.port} (${ctx.registry.length} services, jobs ${config.jobs.enabled ? 'on' : 'off'})`);
const shutdown = async () => {
  stopJobs(); kioskWs.closeAll(); server.close(); // no new connections; in-flight requests are drained below, then workers release their jobs and cleanup hooks run
  const r = await ctx.svc.b5Shutdown.begin(); console.log('shutdown:', JSON.stringify({ drained: r.drained, remaining: r.remaining, cleanup: r.cleanup.map((c) => `${c.name}:${c.ok ? 'ok' : 'fail'}`) }));
  await db.close(); process.exit(0);
};
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
