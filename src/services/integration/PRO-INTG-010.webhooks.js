import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { hmacHex, iso, j, ms, pj, safeEq, uuid } from '../../kernel/util.js';
import { unauthorized } from '../../kernel/errors.js';

const MAX_ATTEMPTS = 8;
const backoffMs = (n) => Math.min(3600000, 5000 * 2 ** n);

export const sign = (secret, ts, body) => `t=${ts},v1=${hmacHex(secret, `${ts}.${body}`)}`;

export default defineService(
  { code: 'PRO-INTG-010', key: 'webhooks', name: 'API and Webhook Contracts', status: 'built' },
  (ctx) => ({
    /** Verify a signed inbound webhook from the portal ("t=<unix ms>,v1=<hmac>") with a 5 min tolerance. */
    verifyInbound(sigHeader, rawBody) {
      const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(sigHeader || '');
      if (!m) throw unauthorized('Missing or malformed webhook signature', 'bad_webhook_signature');
      if (Math.abs(ctx.clock.now() - Number(m[1])) > 300000) throw unauthorized('Webhook timestamp outside tolerance', 'webhook_stale');
      if (![ctx.config.webhook.secret, ...(ctx.svc.b6SecretRotation?.candidates('webhook') || [])].some((sec) => safeEq(hmacHex(sec, `${m[1]}.${rawBody}`), m[2]))) throw unauthorized('Webhook signature invalid', 'bad_webhook_signature');
      return true;
    },

    /** Durable outbox write (transactional with the caller's work when called inside db.tx). Idempotent on key. */
    async enqueue({ kind = 'webhook', target = null, payload, idempotencyKey }) {
      const existing = (await ctx.db.query('SELECT id FROM integration_outbox WHERE idempotency_key=$1', [idempotencyKey])).rows[0];
      if (existing) return { id: existing.id, duplicate: true };
      const id = uuid();
      const body = { id, version: 1, ...payload };
      try {
        await ctx.db.query(
          `INSERT INTO integration_outbox (id, kind, target, payload, status, attempts, next_attempt_at, idempotency_key, created_at)
           VALUES ($1,$2,$3,$4,'pending',0,$5,$6,$5)`,
          [id, kind, target || ctx.config.webhook.url || 'unconfigured', j(body), ctx.nowIso(), idempotencyKey]);
      } catch (e) { if (ctx.db.isUniqueViolation(e)) return { id: null, duplicate: true }; throw e; }
      return { id, duplicate: false };
    },

    /**
     * Delivery worker: signs and POSTs due outbox rows with exponential backoff; after MAX_ATTEMPTS the row is
     * 'dead' and surfaces in health monitoring (PRO-INTG-014). `fetchImpl` is injectable for tests.
     */
    async deliverDue({ fetchImpl = globalThis.fetch, limit = 25 } = {}) {
      const due = (await ctx.db.query("SELECT * FROM integration_outbox WHERE status IN ('pending','failed') AND next_attempt_at <= $1 ORDER BY next_attempt_at LIMIT $2", [ctx.nowIso(), limit])).rows;
      const out = { delivered: 0, failed: 0, dead: 0, skipped: 0 };
      for (const r of due) {
        const channel = String(r.target).startsWith('channel:'); // e-mail / SMS / pager / help desk rows (PRO-INTG-015)
        if (!channel && !/^https?:\/\//.test(r.target)) { out.skipped++; continue; } // no endpoint configured: leave queued
        if (channel) {
          try { await ctx.svc.delivery.deliverRow(r); await ctx.db.query("UPDATE integration_outbox SET status='delivered', attempts=attempts+1, delivered_at=$1, last_error=NULL WHERE id=$2", [ctx.nowIso(), r.id]); out.delivered++; }
          catch (e) { const attempts = Number(r.attempts) + 1; const dead = attempts >= MAX_ATTEMPTS; await ctx.db.query('UPDATE integration_outbox SET status=$1, attempts=$2, next_attempt_at=$3, last_error=$4 WHERE id=$5', [dead ? 'dead' : 'failed', attempts, iso(ctx.clock.now() + backoffMs(attempts)), String(e.message).slice(0, 300), r.id]); dead ? out.dead++ : out.failed++; }
          continue;
        }
        const body = typeof r.payload === 'string' ? r.payload : JSON.stringify(r.payload);
        const ts = ctx.clock.now();
        try {
          const res = await fetchImpl(r.target, {
            method: 'POST',
            headers: { ...(ctx.svc.b5TracePropagation?.outboundHeaders() || {}), 'content-type': 'application/json', 'x-proctor-signature': sign(ctx.config.webhook.secret, ts, body), 'x-proctor-idempotency-key': r.idempotency_key, 'x-proctor-event': pj(r.payload).type || r.kind },
            body,
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          await ctx.db.query("UPDATE integration_outbox SET status='delivered', attempts=attempts+1, delivered_at=$1, last_error=NULL WHERE id=$2", [ctx.nowIso(), r.id]);
          out.delivered++;
        } catch (e) {
          const attempts = Number(r.attempts) + 1;
          const dead = attempts >= MAX_ATTEMPTS;
          await ctx.db.query('UPDATE integration_outbox SET status=$1, attempts=$2, next_attempt_at=$3, last_error=$4 WHERE id=$5',
            [dead ? 'dead' : 'failed', attempts, iso(ctx.clock.now() + backoffMs(attempts)), String(e.message).slice(0, 300), r.id]);
          dead ? out.dead++ : out.failed++;
        }
      }
      return out;
    },
  }),
);
