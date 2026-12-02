import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { EVENTS } from './events.js';
import { badRequest } from './errors.js';
import { iso, uuid } from './util.js';

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out.sort();
}

export async function createContext({ db, config, clock, log = console, servicesDir }) {
  const ctx = {
    db,
    config,
    clock: clock || { now: () => Date.now() },
    log,
    svc: {},
    registry: [],
    nowIso() { return iso(this.clock.now()); },
  };
  const dir = servicesDir || path.resolve(new URL('../services', import.meta.url).pathname);
  const seen = new Set();
  for (const file of walk(dir)) {
    const mod = await import(pathToFileURL(file).href);
    const def = mod.default;
    if (!def || !def.meta) continue;
    if (seen.has(def.meta.code) || ctx.svc[def.meta.key]) throw new Error(`duplicate service ${def.meta.code}/${def.meta.key}`);
    seen.add(def.meta.code);
    ctx.registry.push({ ...def.meta, file: path.relative(path.resolve(dir, '..', '..'), file) });
    ctx.svc[def.meta.key] = def.factory(ctx);
  }

  /**
   * The single path by which any event enters the system:
   * validate → severity (RUL-002) → tamper-evident append (INT-012) → rule evaluation (RUL-001).
   */
  ctx.record = async (sessionId, ev) => {
    const def = EVENTS[ev.type];
    if (!def) throw badRequest(`unknown event type ${ev.type}`);
    const sres = await ctx.db.query('SELECT id, policy_hash, policy_snapshot FROM proctoring_sessions WHERE id = $1', [sessionId]);
    const session = sres.rows[0];
    if (!session) throw badRequest('unknown session');
    const sev = ctx.svc.severity ? ctx.svc.severity.resolve(session, ev.type, def.severity) : def.severity;
    const row = await ctx.svc.tamperLog.append(session, {
      id: uuid(),
      type: ev.type,
      category: ev.category || def.category,
      severity: ev.severity || sev,
      source: ev.source || 'server',
      payload: ev.payload || {},
      confidence: ev.confidence ?? null,
      modelRef: ev.modelRef ?? null,
      occurredAt: ev.occurredAt ?? ctx.clock.now(),
      clientTs: ev.clientTs ?? null,
      clientKey: ev.clientKey ?? null,
    });
    if (!row.duplicate && ctx.svc.eventRules) await ctx.svc.eventRules.evaluate(session, row);
    return row;
  };
  return ctx;
}
