import { defineService } from '../../kernel/define.js';
import { need, one, rows } from './_util.js';
import { iso, ms } from '../../kernel/util.js';
import { registerHandler } from '../b5/_util.js';

export const RETAIN_MS = 24 * 3600 * 1000;

export default defineService(
  { code: 'PRO-B7-MED-023', key: 'b7PairingExpiry', name: 'Secondary-Camera Pairing Expiry', status: 'built' },
  (ctx) => {
    const svc = {
      /** Seconds left on the newest unused token (0 once expired or used): the page shows this so a candidate knows when to request a new QR code. */
      async remaining(sessionId) { const p = await one(ctx, 'SELECT expires_at,consumed_at FROM proctoring_device_pairings WHERE session_id=$1 ORDER BY created_at DESC LIMIT 1', [sessionId]); if (!p || p.consumed_at) return { active: false, seconds: 0 }; const s = Math.max(0, Math.round((ms(p.expires_at) - ctx.clock.now()) / 1000)); return { active: s > 0, seconds: s }; },
      /** Marks open tokens of finished sessions as expired and deletes token rows a day after they expired: a hash of a dead credential has no value, and keeping it only widens exposure. */
      async sweep() {
        const nowI = iso(ctx.clock.now()); const closed = await ctx.db.query("UPDATE proctoring_device_pairings SET expires_at=$1 WHERE consumed_at IS NULL AND expires_at > $1 AND session_id IN (SELECT id FROM proctoring_sessions WHERE state IN ('submitted','closed','terminated','abandoned'))", [nowI]);
        const purged = await ctx.db.query('DELETE FROM proctoring_device_pairings WHERE expires_at < $1', [iso(ctx.clock.now() - RETAIN_MS)]); return { expiredForFinishedSessions: closed.rowCount, purged: purged.rowCount };
      },
      async stats(principal) { need(ctx, principal, 'ops.manage'); const r = await rows(ctx, 'SELECT consumed_at,expires_at FROM proctoring_device_pairings'); const now = ctx.clock.now(); return { total: r.length, used: r.filter((x) => x.consumed_at).length, expiredUnused: r.filter((x) => !x.consumed_at && ms(x.expires_at) < now).length, open: r.filter((x) => !x.consumed_at && ms(x.expires_at) >= now).length }; },
    };
    registerHandler(ctx, { type: 'pairing.expire', handler: async () => svc.sweep(), timeoutMs: 30000, maxAttempts: 2 });
    return svc;
  },
);
