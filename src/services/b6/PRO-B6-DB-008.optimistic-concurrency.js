import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';
import { auditAs } from './_util.js';

export const ENTITIES = ['service_ownership', 'job_schedule', 'policy_template', 'risk', 'feature_flag'];

export default defineService(
  { code: 'PRO-B6-DB-008', key: 'b6Occ', name: 'Optimistic Concurrency Controls', status: 'built' },
  (ctx) => ({
    etag(entity, id, version) { return `W/"${entity}:${id}:${version}"`; },
    /** Returns {entity,id,version} from an If-Match header, or null when the caller sent none (unconditional write: allowed only where the route says so). */
    parseIfMatch(header) {
      if (!header) return null; const m = /^W\/"([a-z_]+):([^:"]+):(\d+)"$/.exec(String(header).trim());
      if (!m) throw badRequest('If-Match must be an ETag previously returned by this API', undefined, 'bad_if_match'); return { entity: m[1], id: m[2], version: Number(m[3]) };
    },
    async version(entity, id) { const r = (await ctx.db.query('SELECT version FROM b6_row_versions WHERE entity=$1 AND id=$2', [entity, id])).rows[0]; return r ? Number(r.version) : 0; },
    /** Compare-and-swap on the entity's version inside the same transaction as `mutate`: a stale writer gets 409 and its change is rolled back with the version bump. */
    async guard(principal, entity, id, expected, mutate) {
      if (!ENTITIES.includes(entity)) throw badRequest(`unknown entity ${entity}`);
      if (!Number.isInteger(expected) || expected < 0) throw badRequest('expected version must be a non-negative integer');
      return ctx.db.tx(async () => {
        const now = iso(ctx.clock.now());
        if (expected === 0) {
          try { await ctx.db.query('INSERT INTO b6_row_versions (entity,id,version,updated_by,updated_at) VALUES ($1,$2,1,$3,$4)', [entity, id, principal.userRef, now]); }
          catch (e) { if (ctx.db.isUniqueViolation(e)) throw conflict('resource changed since you read it', 'stale_version', { current: await this.version(entity, id) }); throw e; }
        } else {
          const r = await ctx.db.query('UPDATE b6_row_versions SET version=version+1, updated_by=$1, updated_at=$2 WHERE entity=$3 AND id=$4 AND version=$5', [principal.userRef, now, entity, id, expected]);
          if (!r.rowCount) throw conflict('resource changed since you read it', 'stale_version', { current: await this.version(entity, id) });
        }
        const out = await mutate(); const version = await this.version(entity, id);
        await auditAs(ctx, principal, 'occ.write', entity, id, { from: expected, to: version }); return { ...(out && typeof out === 'object' ? out : { result: out }), version, etag: this.etag(entity, id, version) };
      });
    },
  }),
);
