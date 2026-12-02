import { defineService } from '../../kernel/define.js';
import { iso, j, uuid } from '../../kernel/util.js';

const KIND = (s) => (s === 401 || s === 403 ? 'unauthorized' : s === 404 ? 'probing' : s === 429 ? 'throttled' : s === 400 || s === 413 || s === 422 ? 'malformed' : null);

export default defineService(
  { code: 'PRO-B5-API-020', key: 'b5AbuseDetection', name: 'API Abuse Detection', status: 'built' },
  (ctx) => {
    const win = new Map(); const WINDOW = 60000; const THRESHOLD = 20;
    return {
      /** Counts failing requests per subject (authenticated user, else address) in a sliding minute; one persisted signal per subject+kind per window. Detection only: it never blocks (that is the rate limiter's job). */
      async observe({ ip, userRef, status, route }) {
        const kind = KIND(status); if (!kind) return null;
        const subject = userRef ? `user:${userRef}` : `ip:${ip}`; const k = `${subject}|${kind}`; const now = ctx.clock.now();
        const w = win.get(k) || { hits: [], signalled: 0, routes: new Set() };
        w.hits = w.hits.filter((t) => now - t < WINDOW); w.hits.push(now); w.routes.add(route || '-'); win.set(k, w);
        if (w.hits.length >= THRESHOLD && now - w.signalled >= WINDOW) {
          w.signalled = now;
          await ctx.db.query('INSERT INTO b5_api_abuse_signals (id,subject,kind,count,detail,created_at) VALUES ($1,$2,$3,$4,$5,$6)', [uuid(), subject, kind, w.hits.length, j({ distinctRoutes: w.routes.size, windowSec: WINDOW / 1000 }), iso(now)]);
          return { signalled: true, subject, kind };
        }
        return { signalled: false };
      },
      async signals(limit = 100) { return (await ctx.db.query('SELECT subject, kind, count, detail, created_at FROM b5_api_abuse_signals ORDER BY created_at DESC LIMIT $1', [limit])).rows; },
    };
  },
);
