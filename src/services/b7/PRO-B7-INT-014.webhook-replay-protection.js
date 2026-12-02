import { defineService } from '../../kernel/define.js';
import { unauthorized } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';
import { nowIso } from './_util.js';

export const NONCE_TTL_MS = 10 * 60 * 1000;

export default defineService(
  { code: 'PRO-B7-INT-014', key: 'b7WebhookReplay', name: 'Webhook Replay Protection', status: 'built' },
  (ctx) => ({
    /** Verifies the signature and timestamp (existing rules), then records the signature itself as a one-time nonce. A byte-identical webhook seen again inside the window is not processed twice: the caller gets { fresh:false } (and the route answers 200 duplicate, so a portal retry is not mistaken for failure). PROCTOR_WEBHOOK_REPLAY_STRICT=1 refuses it with 401 instead. */
    async check(sigHeader, rawBody) {
      ctx.svc.webhooks.verifyInbound(sigHeader, rawBody); const nonce = /v1=([0-9a-f]{64})/.exec(sigHeader)[1]; await ctx.db.query('DELETE FROM b7_webhook_nonces WHERE expires_at < $1', [nowIso(ctx)]);
      try { await ctx.db.query('INSERT INTO b7_webhook_nonces (nonce,received_at,expires_at) VALUES ($1,$2,$3)', [nonce, nowIso(ctx), iso(ctx.clock.now() + NONCE_TTL_MS)]); } catch (e) { if (!ctx.db.isUniqueViolation(e)) throw e; if (process.env.PROCTOR_WEBHOOK_REPLAY_STRICT === '1') throw unauthorized('Webhook already received (replay)', 'webhook_replayed'); return { fresh: false, duplicate: true }; } return { fresh: true };
    },
    async stats() { const n = (await ctx.db.query('SELECT COUNT(*) AS n FROM b7_webhook_nonces')).rows[0]; return { storedNonces: Number(n.n), ttlSeconds: NONCE_TTL_MS / 1000 }; },
  }),
);
