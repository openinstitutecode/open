import { defineService } from '../../kernel/define.js';
import { tooMany } from '../../kernel/errors.js';

export const CLASSES = {
  auth: { capacity: 10, perSec: 10 / 60 },
  session: { capacity: 120, perSec: 2 },
  signalling: { capacity: 60, perSec: 6 },
  evidence: { capacity: 600, perSec: 10 },
  default: { capacity: 240, perSec: 4 },
  // The web app is served as about 130 small files and a campus network puts many people behind one address, so this class is far wider
  // than 'signalling' (which the app files used before and which allowed only 60 files in a burst, so a page load could be refused).
  static: { capacity: 900, perSec: 60 },
};

export default defineService(
  {
    code: 'PRO-SEC-007', key: 'rateLimit', name: 'Rate Limiting', status: 'built',
  },
  (ctx) => {
    const buckets = new Map();
    return {
      /** Token bucket per (class, key). Throws 429 with Retry-After when exhausted. */
      consume(cls, key, cost = 1) {
        const cfg = CLASSES[cls] || CLASSES.default;
        const now = ctx.clock.now();
        const id = `${cls}:${key}`;
        let b = buckets.get(id);
        if (!b) b = { tokens: cfg.capacity, at: now };
        b.tokens = Math.min(cfg.capacity, b.tokens + ((now - b.at) / 1000) * cfg.perSec);
        b.at = now;
        if (b.tokens < cost) {
          buckets.set(id, b);
          throw tooMany('Too many requests', Math.ceil((cost - b.tokens) / cfg.perSec));
        }
        b.tokens -= cost;
        buckets.set(id, b);
        if (buckets.size > 20000) this.prune();
        return { remaining: Math.floor(b.tokens) };
      },
      prune() {
        const now = ctx.clock.now();
        for (const [id, b] of buckets) if (now - b.at > 600000) buckets.delete(id);
      },
      size: () => buckets.size,
      /**
       * Shared token bucket in the database for several API nodes (PROCTOR_SHARED_RATE_LIMITS=1). Compare-and-swap on updated_ms AND tokens (two spends in the same millisecond still differ in tokens), so concurrent
       * nodes never double-spend a token; on contention it retries and finally fails closed with a 429.
       */
      async consumeShared(cls, key, cost = 1) {
        const cfg = CLASSES[cls] || CLASSES.default; const id = `${cls}:${key}`;
        for (let attempt = 0; attempt < 6; attempt++) {
          const now = ctx.clock.now();
          const row = (await ctx.db.query('SELECT tokens, updated_ms FROM rate_limit_buckets WHERE bucket=$1', [id])).rows[0];
          const tokens = row ? Math.min(cfg.capacity, Number(row.tokens) + ((now - Number(row.updated_ms)) / 1000) * cfg.perSec) : cfg.capacity;
          if (tokens < cost) throw tooMany('Too many requests', Math.ceil((cost - tokens) / cfg.perSec));
          if (!row) { try { await ctx.db.query('INSERT INTO rate_limit_buckets (bucket, tokens, updated_ms) VALUES ($1,$2,$3)', [id, tokens - cost, now]); return { remaining: Math.floor(tokens - cost) }; } catch (e) { if (!ctx.db.isUniqueViolation(e)) throw e; continue; } }
          const u = await ctx.db.query('UPDATE rate_limit_buckets SET tokens=$1, updated_ms=$2 WHERE bucket=$3 AND updated_ms=$4 AND tokens=$5', [tokens - cost, now, id, row.updated_ms, row.tokens]);
          if (u.rowCount) return { remaining: Math.floor(tokens - cost) };
        }
        throw tooMany('Rate limiter busy; retry shortly', 1);
      },
      async pruneShared() { return (await ctx.db.query('DELETE FROM rate_limit_buckets WHERE updated_ms < $1', [ctx.clock.now() - 3600000])).rowCount; },
    };
  },
);
