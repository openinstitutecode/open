import net from 'node:net';
import { defineService } from '../../kernel/define.js';
import { tooMany } from '../../kernel/errors.js';
import { put, count, rows, nowIso } from './_util.js';
import { iso } from '../../kernel/util.js';

export const MAX_FAILURES = 5, WINDOW_MS = 10 * 60 * 1000, MIN_ENTROPY_BITS = 96;

/** Shannon-free estimate: a base64url/hex token's strength is its alphabet size to the power of its length (repeated characters and short tokens score low). */
export function entropyBits(token) {
  const t = String(token || ''); if (!t) return 0; const alphabet = (/[a-z]/.test(t) ? 26 : 0) + (/[A-Z]/.test(t) ? 26 : 0) + (/[0-9]/.test(t) ? 10 : 0) + (/[-_]/.test(t) ? 2 : 0); const uniqueRatio = new Set(t).size / t.length;
  return Math.round(t.length * Math.log2(Math.max(2, alphabet)) * Math.min(1, uniqueRatio + 0.4));
}

export default defineService(
  { code: 'PRO-B7-MED-022', key: 'b7PairingSecurity', name: 'Secondary-Camera Pairing Security', status: 'built' },
  (ctx) => ({
    assessToken(token) { const bits = entropyBits(token); return { bits, ok: bits >= MIN_ENTROPY_BITS, minimumBits: MIN_ENTROPY_BITS }; },
    async failures(ip) { return count(ctx, "SELECT COUNT(*) AS n FROM b7_pairing_attempts WHERE ip=$1 AND outcome<>'ok' AND at >= $2", [ip, iso(ctx.clock.now() - WINDOW_MS)]); },
    /** Throws 429 when this address has failed too often; otherwise records the attempt's outcome. A successful pairing does not erase earlier failures. */
    async guard(ip, fn) {
      const key = net.isIP(ip) ? ip : 'unknown'; const f = await this.failures(key);
      if (f >= MAX_FAILURES) { await put(ctx, 'b7_pairing_attempts', { ip: key, outcome: 'blocked', at: nowIso(ctx) }); throw tooMany('Too many failed pairing attempts from this network; wait ten minutes or ask staff for help', Math.ceil(WINDOW_MS / 1000)); }
      try { const out = await fn(); await put(ctx, 'b7_pairing_attempts', { ip: key, outcome: 'ok', at: nowIso(ctx) }); return out; } catch (e) { await put(ctx, 'b7_pairing_attempts', { ip: key, outcome: 'failed', at: nowIso(ctx) }); throw e; }
    },
    /** Pairings for a session with who redeemed them; flags more than one redemption attempt and tokens that were created but never used. */
    async audit(sessionId) {
      const r = await rows(ctx, 'SELECT id,role,expires_at,consumed_at,device_id,created_at FROM proctoring_device_pairings WHERE session_id=$1 ORDER BY created_at', [sessionId]);
      return { pairings: r.map((p) => ({ id: p.id, role: p.role, created: p.created_at, consumed: !!p.consumed_at, deviceId: p.device_id, expired: !p.consumed_at && Date.parse(p.expires_at) < ctx.clock.now() })), flags: [...(r.filter((p) => p.consumed_at).length > 2 ? ['repeated_pairing'] : []), ...(r.filter((p) => !p.consumed_at).length > 4 ? ['many_unused_tokens'] : [])] };
    },
  }),
);
