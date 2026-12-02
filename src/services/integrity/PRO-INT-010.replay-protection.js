import { defineService } from '../../kernel/define.js';
import { hmacHex, safeEq, sha256 } from '../../kernel/util.js';
import { AppError } from '../../kernel/errors.js';

const SKEW_MS = 120000;

export default defineService(
  { code: 'PRO-INT-010', key: 'replayProtection', name: 'Request Replay Protection', status: 'built' },
  (ctx) => ({
    /**
     * Every state-changing candidate request carries:
     *   X-Proctor-Counter  strictly increasing per session
     *   X-Proctor-Time     client epoch ms (must be within ±120 s of server time)
     *   X-Proctor-Sig      HMAC-SHA256(signingKey, METHOD \n path \n counter \n time \n sha256(body))
     * A captured request cannot be replayed (per-device counter) or modified (signature), and is useless after the skew window.
     * The counter is advanced with a compare-and-swap UPDATE so concurrent duplicates cannot both pass.
     */
    async check({ method, path, headers, rawBody, claims }) {
      const counter = Number(headers['x-proctor-counter']);
      const time = Number(headers['x-proctor-time']);
      const sig = headers['x-proctor-sig'];
      const reject = (code, msg) => { throw new AppError(401, code, msg); };
      if (!Number.isInteger(counter) || counter < 1 || !Number.isFinite(time) || typeof sig !== 'string') reject('replay_headers_missing', 'Signed request headers required');
      if (Math.abs(ctx.clock.now() - time) > SKEW_MS) reject('replay_time_skew', 'Request time outside the allowed window');
      const expect = hmacHex(ctx.svc.sessionToken.signingKey(claims.jti), [method.toUpperCase(), path, counter, time, sha256(rawBody || '')].join('\n'));
      if (!safeEq(expect, sig)) reject('bad_signature', 'Request signature invalid');
      // counter is per DEVICE (laptop and phone sign independently), advanced by compare-and-swap
      const r = await ctx.db.query('UPDATE proctoring_devices SET last_request_counter = $1 WHERE id = $2 AND session_id = $3 AND last_request_counter < $1', [counter, claims.did, claims.sid]);
      if (!r.rowCount) reject('replayed_request', 'Counter already used (replayed or out-of-order request)');
      return { counter };
    },
    /** Client-side reference implementation used by tests . */
    sign(signingKey, { method, path, counter, time, rawBody }) {
      return hmacHex(signingKey, [method.toUpperCase(), path, counter, time, sha256(rawBody || '')].join('\n'));
    },
  }),
);
