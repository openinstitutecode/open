import { defineService } from '../../kernel/define.js';
import { AppError, badRequest } from '../../kernel/errors.js';
import { iso, sha256 } from '../../kernel/util.js';

const KEY = /^[A-Za-z0-9_.:-]{8,128}$/;

export default defineService(
  { code: 'PRO-B5-API-013', key: 'b5Idempotency', name: 'Idempotency Key Handling', status: 'built' },
  (ctx) => ({
    keyFrom(req) { const k = req.headers['idempotency-key']; if (k === undefined) return null; if (typeof k !== 'string' || !KEY.test(k)) throw badRequest('Idempotency-Key must be 8-128 characters of letters, digits and . _ : -', undefined, 'invalid_idempotency_key'); return k; },
    /** Returns { replay } for a finished identical request, { proceed } for a new one; 409 while the first is still running, 422 when the key is reused with a different request. */
    async begin({ scope, key, method, path, raw }) {
      const hash = sha256(`${method}|${path}|${raw.toString('utf8')}`); const now = iso(ctx.clock.now());
      try { await ctx.db.query("INSERT INTO b5_idempotency_keys (scope,key,request_hash,state,created_at) VALUES ($1,$2,$3,'in_progress',$4)", [scope, key, hash, now]); return { proceed: true, hash }; }
      catch (e) { if (!ctx.db.isUniqueViolation(e)) throw e; }
      const row = (await ctx.db.query('SELECT request_hash, state, status, response FROM b5_idempotency_keys WHERE scope=$1 AND key=$2', [scope, key])).rows[0];
      if (!row) return this.begin({ scope, key, method, path, raw });
      if (row.request_hash !== hash) throw new AppError(422, 'idempotency_key_reuse', 'This Idempotency-Key was already used with a different request');
      if (row.state === 'in_progress') throw new AppError(409, 'idempotency_in_progress', 'The original request is still being processed', { retryAfterSec: 1 });
      return { replay: { status: Number(row.status), body: JSON.parse(row.response) } };
    },
    async finish({ scope, key, status, body }) { await ctx.db.query("UPDATE b5_idempotency_keys SET state='done', status=$1, response=$2 WHERE scope=$3 AND key=$4", [status, JSON.stringify(body ?? {}), scope, key]); },
    /** A failed attempt must not block the client's retry with the same key. */
    async abandon({ scope, key }) { await ctx.db.query("DELETE FROM b5_idempotency_keys WHERE scope=$1 AND key=$2 AND state='in_progress'", [scope, key]); },
    async prune(olderThanHours = 48) { const cut = iso(ctx.clock.now() - olderThanHours * 3600000); return (await ctx.db.query('DELETE FROM b5_idempotency_keys WHERE created_at < $1', [cut])).rowCount; },
  }),
);
