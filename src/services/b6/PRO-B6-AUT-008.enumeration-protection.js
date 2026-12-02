import { defineService } from '../../kernel/define.js';
import { iso, j, uuid, sha256 } from '../../kernel/util.js';
import { sleep } from './_util.js';

/** Messages that tell a caller how the deployment is configured (issuer, audience, algorithm, institution) are collapsed to one neutral message; the machine-readable code stays. */
const REVEALING = /issuer|audience|algorithm|institution|shared-secret|missing required claims|carries no role|malformed/i;

export default defineService(
  { code: 'PRO-B6-AUT-008', key: 'b6EnumProtection', name: 'Account Enumeration Protection', status: 'built' },
  (ctx) => {
    const seen = new Map(); // ip -> { subjects:Set, at }
    return {
      /** Same shape and (floor) timing whether or not the account exists. */
      async uniform(fn, { floorMs = 120 } = {}) {
        const t0 = Date.now(); let found = null; try { found = await fn(); } catch { found = null; }
        const left = floorMs - (Date.now() - t0); if (left > 0) await sleep(left);
        return { accepted: true, ...(found ? { result: found } : {}) };
      },
      neutralMessage(err) { return err && err.status === 401 && err.code !== 'token_expired' && REVEALING.test(err.message) ? 'Authentication failed' : err.message; },
      /** Many distinct subjects probed from one address inside the window is an enumeration pattern. */
      async probe(ip, subject, { windowMs = 600000, maxDistinct = 15 } = {}) {
        const now = ctx.clock.now(); let e = seen.get(ip); if (!e || now - e.at > windowMs) { e = { subjects: new Set(), at: now }; seen.set(ip, e); }
        e.subjects.add(sha256(String(subject)).slice(0, 12)); if (seen.size > 5000) for (const [k, v] of seen) if (now - v.at > windowMs) seen.delete(k);
        if (e.subjects.size === maxDistinct + 1) { await ctx.db.query('INSERT INTO b6_enum_signals (id,subject,kind,detail,at) VALUES ($1,$2,$3,$4,$5)', [uuid(), sha256(String(ip)).slice(0, 16), 'distinct_subject_probe', j({ distinct: e.subjects.size, windowMs }), iso(now)]); return { flagged: true, distinct: e.subjects.size }; }
        return { flagged: e.subjects.size > maxDistinct, distinct: e.subjects.size };
      },
      async signals(limit = 100) { return (await ctx.db.query('SELECT kind, subject, detail, at FROM b6_enum_signals ORDER BY at DESC LIMIT $1', [limit])).rows; },
    };
  },
);
