import { forbidden } from '../../kernel/errors.js';

/** Audit-log a privileged operation. `principal` is the authenticated staff member (or { userRef:'system', roles:['service'] }). */
export const auditAs = (ctx, principal, action, targetType, targetId, details = {}) =>
  ctx.svc.auditLog.record({ actor: principal.userRef, role: (principal.roles || ['system'])[0], action, targetType, targetId, details });

export const SYSTEM = { userRef: 'system', roles: ['service'], inst: null };

export function need(ctx, principal, perm) {
  if (!ctx.svc.rbac.hasPermission(principal, perm)) throw forbidden(`Role not permitted: ${perm}`);
}

/** Truncate and strip control characters from free text before it is stored or logged. */
export const clean = (v, max = 500) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max);

export const withTimeout = (p, msLimit, label = 'operation') => {
  let t;
  const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(Object.assign(new Error(`${label} timed out after ${msLimit} ms`), { code: 'timeout' })), msLimit); t.unref?.(); });
  return Promise.race([Promise.resolve(p).finally(() => clearTimeout(t)), timeout]);
};

/** In-memory token buckets keyed by string; uses the injected clock so tests are deterministic. */
export class Buckets {
  constructor(clock, max = 20000) { this.clock = clock; this.b = new Map(); this.max = max; }
  take(key, { capacity, perSec }, cost = 1) {
    const now = this.clock.now(); let b = this.b.get(key) || { tokens: capacity, at: now };
    b.tokens = Math.min(capacity, b.tokens + ((now - b.at) / 1000) * perSec); b.at = now;
    if (b.tokens < cost) { this.b.set(key, b); return { ok: false, retryAfterSec: Math.max(1, Math.ceil((cost - b.tokens) / perSec)) }; }
    b.tokens -= cost; this.b.set(key, b);
    if (this.b.size > this.max) for (const [k, v] of this.b) if (now - v.at > 600000) this.b.delete(k);
    return { ok: true, remaining: Math.floor(b.tokens) };
  }
}

/** Job-handler registry lives on ctx so any feature service can contribute a handler regardless of load order (PRO-B5-JOB-001). */
export function registerHandler(ctx, def) { (ctx.b5Handlers ||= new Map()).set(def.type, { timeoutMs: 60000, maxAttempts: 5, concurrency: 4, expectedMs: 300000, irreversible: false, ...def }); }
export const handlerFor = (ctx, type) => ctx.b5Handlers?.get(type) || null;
export class JobCancelled extends Error {}

/** Event-consumer registry on ctx (PRO-B5-EVT-004); the consumer's database row (types, max sensitivity) is created lazily by the dispatcher. */
export function registerConsumer(ctx, def) { (ctx.b5Consumers ||= new Map()).set(def.name, { maxSensitivity: 'internal', ...def }); }
export const RANK = { public: 0, internal: 1, restricted: 2 };

/** Persists the outcome of a consistency/diagnostic run so operators can see history (b5_check_runs). */
export async function recordRun(ctx, kind, findings, runBy = 'system') {
  const { uuid, iso, j } = await import('../../kernel/util.js');
  const id = uuid(); await ctx.db.query('INSERT INTO b5_check_runs (id,kind,ok,findings,run_by,at) VALUES ($1,$2,$3,$4,$5,$6)', [id, kind, findings.length === 0 ? 1 : 0, j(findings.slice(0, 200)), runBy, iso(ctx.clock.now())]);
  return id;
}

/** Shutdown cleanup hooks live on ctx so a service that loads before the cleanup service can still register (PRO-B5-SVC-014). */
export function registerCleanup(ctx, name, fn) { const h = (ctx.b5Cleanup ||= []); const i = h.findIndex((x) => x.name === name); if (i >= 0) h[i] = { name, fn }; else h.push({ name, fn }); }

let seqCounter = 0;
/** Time-ordered id (millisecond clock + process counter + random suffix): rows created in the same millisecond still sort in creation order. */
export function seqId() { return `${Date.now().toString(36).padStart(9, '0')}${(++seqCounter).toString(36).padStart(6, '0')}-${Math.random().toString(36).slice(2, 10)}`; }
