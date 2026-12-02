// Database failure recovery (PRO-B9-DB-020): classification of connection failures, safe retries, a circuit breaker that fails fast with 503,
// and a record of each outage. Works on any adapter with query(sql, params) and tx(fn); tested against a flaky SQLite adapter and a fake pg pool.
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { AppError } from '../kernel/errors.js';
import { currentRequest } from '../kernel/reqctx.js';

/** The statement never reached the server (refused, unresolved host, connect timeout, server starting up, too many connections): safe to retry even for a write. */
const CONNECT = /(ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|timeout exceeded when trying to connect|connection timeout|\b57P03\b|\b53300\b|\b08001\b|\b08004\b|starting up|too many clients)/i;
/** The connection broke while a statement may have been running: a read can be repeated, a write's outcome is unknown. */
const MIDFLIGHT = /(ECONNRESET|EPIPE|ETIMEDOUT|Connection terminated|server closed the connection|terminating connection|\b57P01\b|\b57P02\b|\b08006\b|\b08003\b|\b08000\b|shutting down)/i;
const SERIALIZATION = /^(40001|40P01)$/;
const READ = /^\s*(select|with|explain|values|show)\b/i;
const text = (e) => `${e?.code ?? ''} ${e?.message ?? ''}`;

/** 'connect' | 'midflight' | 'serialization' | 'none' (an ordinary SQL error: the database is up). */
export function classify(e) {
  if (!e) return { kind: 'none' };
  if (SERIALIZATION.test(String(e.code || ''))) return { kind: 'serialization' };
  const t = text(e); if (CONNECT.test(t)) return { kind: 'connect' }; if (MIDFLIGHT.test(t)) return { kind: 'midflight' };
  return { kind: 'none' };
}
export const isTransient = (e) => classify(e).kind !== 'none' && classify(e).kind !== 'serialization';
const realSleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); });
const short = (e) => String(e?.message || e).replace(/postgres(ql)?:\/\/\S+/gi, '[url]').slice(0, 120);

export function createResilientDb(db, opts = {}) {
  const o = { now: () => Date.now(), sleep: realSleep, random: Math.random, retries: 4, baseMs: 100, capMs: 2000, maxTotalMs: 8000, breakerThreshold: 5, breakerCooldownMs: 5000, onEvent: () => {}, ...opts };
  const txScope = new AsyncLocalStorage();
  const st = { state: 'closed', consecutive: 0, openedAt: 0, probing: false, outage: null, history: [], totals: { queries: 0, retried: 0, shed: 0, outages: 0, outcomeUnknown: 0 } };
  const unavailable = (code, why, extra = {}) => new AppError(503, code, 'The database is temporarily unavailable. Nothing was lost; try again in a few seconds.', { retryAfterSec: Math.max(1, Math.ceil(o.breakerCooldownMs / 1000)), reason: why, ...extra });

  const beginOutage = (e) => { st.outage = { id: crypto.randomUUID(), startedAt: o.now(), failures: 0, retries: 0, shed: 0, lastError: null }; st.totals.outages++; o.onEvent({ kind: 'outage_started', error: short(e) }); };
  const onFailure = (e) => {
    if (!st.outage) beginOutage(e); st.outage.failures++; st.outage.lastError = short(e); st.consecutive++;
    if (st.state === 'half_open' || st.consecutive >= o.breakerThreshold) { if (st.state !== 'open') o.onEvent({ kind: 'circuit_open', after: st.consecutive }); st.state = 'open'; st.openedAt = o.now(); st.probing = false; }
  };
  const onSuccess = async () => {
    if (st.state !== 'closed') { st.state = 'closed'; st.probing = false; o.onEvent({ kind: 'circuit_closed' }); }
    st.consecutive = 0; if (!st.outage) return; const out = st.outage; st.outage = null; const rec = { ...out, endedAt: o.now(), durationMs: o.now() - out.startedAt }; st.history.unshift(rec); st.history.length = Math.min(st.history.length, 20); o.onEvent({ kind: 'recovered', durationMs: rec.durationMs, failures: out.failures });
    try { await db.query('INSERT INTO b9_db_outages (id,started_at,ended_at,failures,retries,shed,last_error,recovered) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [out.id, new Date(out.startedAt).toISOString(), new Date(rec.endedAt).toISOString(), out.failures, out.retries, out.shed, out.lastError, 1]); } catch { /* the outage record is best effort and must never fail the request that proved recovery */ }
  };
  /** Fails fast while the circuit is open; after the cool-down exactly one request is let through as the probe. */
  const gate = () => {
    if (st.state === 'closed') return;
    if (st.state === 'open' && o.now() - st.openedAt >= o.breakerCooldownMs) { st.state = 'half_open'; st.probing = true; return; }
    st.totals.shed++; if (st.outage) st.outage.shed++; throw unavailable('database_unavailable', st.state === 'open' ? 'circuit_open' : 'probe_in_progress');
  };
  const backoff = (attempt) => Math.round(Math.min(o.capMs, o.baseMs * 2 ** attempt) * (0.5 + o.random() / 2));
  const withinBudget = (started, wait) => { const dl = currentRequest()?.deadlineAt; return o.now() - started + wait <= o.maxTotalMs && (!dl || o.now() + wait < dl - 200); };

  const wrapped = Object.create(db);
  wrapped.query = async (sql, params) => {
    st.totals.queries++; const inTx = txScope.getStore() === true; const isRead = READ.test(sql); const started = o.now();
    for (let attempt = 0; ; attempt++) {
      gate();
      try { const r = await db.query(sql, params); if (st.outage || st.state !== 'closed') await onSuccess(); else st.consecutive = 0; return r; }
      catch (e) {
        const c = classify(e); if (c.kind === 'none' || c.kind === 'serialization') { if (st.outage || st.state !== 'closed') await onSuccess(); throw e; }
        onFailure(e); const wait = backoff(attempt); const safe = !inTx && (c.kind === 'connect' || isRead);
        if (!safe || attempt >= o.retries || !withinBudget(started, wait) || st.state === 'open') {
          if (c.kind === 'midflight' && !isRead) { st.totals.outcomeUnknown++; throw unavailable('database_outcome_unknown', 'connection_lost_during_write', { outcomeUnknown: true }); }
          throw unavailable('database_unavailable', c.kind);
        }
        st.totals.retried++; if (st.outage) st.outage.retries++; o.onEvent({ kind: 'retry', attempt: attempt + 1, waitMs: wait }); await o.sleep(wait);
      }
    }
  };
  /** Transactions are not retried, except on request (retry:true) for serialization failures, deadlocks and a refused connection at BEGIN, where nothing ran. */
  wrapped.tx = async (fn, { retry = false } = {}) => {
    if (txScope.getStore() === true) return db.tx(fn); const started = o.now();
    for (let attempt = 0; ; attempt++) {
      gate();
      try { const out = await db.tx(() => txScope.run(true, fn)); if (st.outage || st.state !== 'closed') await onSuccess(); return out; }
      catch (e) {
        const c = classify(e); if (c.kind === 'none') { if (st.outage || st.state !== 'closed') await onSuccess(); throw e; }
        if (c.kind !== 'serialization') onFailure(e); const wait = backoff(attempt); const again = retry && attempt < o.retries && (c.kind === 'serialization' || c.kind === 'connect') && withinBudget(started, wait) && st.state !== 'open';
        if (!again) { if (c.kind === 'serialization') throw e; if (c.kind === 'midflight') st.totals.outcomeUnknown++; throw unavailable(c.kind === 'midflight' ? 'database_outcome_unknown' : 'database_unavailable', c.kind, c.kind === 'midflight' ? { outcomeUnknown: true } : {}); }
        st.totals.retried++; await o.sleep(wait);
      }
    }
  };
  const probe = async (timeoutMs = 2000) => { const t0 = o.now(); try { await Promise.race([db.query('SELECT 1 AS ok'), new Promise((_, rej) => { const t = setTimeout(() => rej(new Error('probe timed out')), timeoutMs); t.unref?.(); })]); return { ok: true, ms: o.now() - t0 }; } catch (e) { return { ok: false, ms: o.now() - t0, error: short(e) }; } };
  wrapped.recovery = {
    classify, probe,
    stats: () => ({ state: st.state, consecutiveFailures: st.consecutive, openedAt: st.openedAt ? new Date(st.openedAt).toISOString() : null, currentOutage: st.outage ? { startedAt: new Date(st.outage.startedAt).toISOString(), failures: st.outage.failures, retries: st.outage.retries, shed: st.outage.shed, lastError: st.outage.lastError } : null, totals: { ...st.totals }, settings: { retries: o.retries, breakerThreshold: o.breakerThreshold, breakerCooldownMs: o.breakerCooldownMs, maxTotalMs: o.maxTotalMs } }),
    recent: () => st.history.map((h) => ({ startedAt: new Date(h.startedAt).toISOString(), endedAt: new Date(h.endedAt).toISOString(), durationMs: h.durationMs, failures: h.failures, retries: h.retries, shed: h.shed, lastError: h.lastError })),
    /** Start-up: the process waits for the database instead of crashing when it boots a moment before it. */
    async waitUntilReady({ timeoutMs = 60000, intervalMs = 1000, onWait = () => {} } = {}) { const t0 = o.now(); for (let n = 1; ; n++) { const p = await probe(); if (p.ok) return { ready: true, attempts: n, waitedMs: o.now() - t0 }; if (o.now() - t0 + intervalMs > timeoutMs) return { ready: false, attempts: n, waitedMs: o.now() - t0, error: p.error }; onWait({ attempt: n, error: p.error }); await o.sleep(intervalMs); } },
  };
  return wrapped;
}
