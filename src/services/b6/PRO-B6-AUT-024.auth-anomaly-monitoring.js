import { defineService } from '../../kernel/define.js';
import { fromB64u, iso, j, sha256, uuid } from '../../kernel/util.js';

/** Classifies a failed bearer authentication into an anomaly kind from the shape of the token (never its contents) and counts it per source. */
export function classifyToken(header) {
  const m = /^Bearer\s+([\w-]+)\.([\w-]+)\.([\w-]*)$/.exec(header || ''); if (!m) return 'malformed_header';
  let h; try { h = JSON.parse(fromB64u(m[1]).toString()); } catch { return 'malformed_token'; }
  if (String(h.alg).toLowerCase() === 'none' || !m[3]) return 'alg_none_attempt'; if (!['HS256', 'RS256', 'ES256'].includes(h.alg)) return 'unsupported_algorithm'; return 'token_rejected';
}

export default defineService(
  { code: 'PRO-B6-AUT-024', key: 'b6AuthAnomalies', name: 'Authentication Anomaly Monitoring', status: 'built' },
  (ctx) => {
    const win = new Map(); // `${kind}|${source}` -> { n, at }
    return {
      classify(status, code, header) {
        if (code === 'token_revoked') return 'revoked_token_reuse'; if (code === 'token_expired') return 'expired_token'; if (status === 401) return classifyToken(header); if (status === 403) return 'forbidden_after_auth'; return null;
      },
      /** Called for every failed authentication. A kind seen `threshold` times from one source in the window becomes a stored anomaly (and, for forged-token kinds, an operations alert). */
      async observe({ ip, status, code, header, route }, { threshold = 5, windowMs = 300000 } = {}) {
        const kind = this.classify(status, code, header); if (!kind) return null;
        const now = ctx.clock.now(); const key = `${kind}|${ip}`; let w = win.get(key); if (!w || now - w.at > windowMs) { w = { n: 0, at: now }; win.set(key, w); }
        w.n += 1; if (win.size > 5000) for (const [k, v] of win) if (now - v.at > windowMs) win.delete(k);
        const forged = kind === 'alg_none_attempt' || kind === 'unsupported_algorithm'; if (w.n !== threshold && !(forged && w.n === 1)) return { kind, count: w.n, recorded: false };
        const source = sha256(String(ip)).slice(0, 16); await ctx.db.query('INSERT INTO b6_auth_anomalies (id,subject,kind,detail,at) VALUES ($1,$2,$3,$4,$5)', [uuid(), source, kind, j({ count: w.n, windowMs, route: route || null }), iso(now)]);
        if (forged) await ctx.svc.opsAlerts?.raise('auth_forged_token', source, { kind, route }).catch(() => {}); return { kind, count: w.n, recorded: true };
      },
      async recent({ kind, limit = 100 } = {}) { return (await ctx.db.query(kind ? 'SELECT subject, kind, detail, at FROM b6_auth_anomalies WHERE kind=$1 ORDER BY at DESC LIMIT $2' : 'SELECT subject, kind, detail, at FROM b6_auth_anomalies ORDER BY at DESC LIMIT $1', kind ? [kind, limit] : [limit])).rows; },
      async summary(sinceMs = 86400000) { return (await ctx.db.query('SELECT kind, COUNT(*) AS n FROM b6_auth_anomalies WHERE at >= $1 GROUP BY kind ORDER BY n DESC', [iso(ctx.clock.now() - sinceMs)])).rows.map((r) => ({ kind: r.kind, count: Number(r.n) })); },
    };
  },
);
