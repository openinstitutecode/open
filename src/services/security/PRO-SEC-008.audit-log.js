import { defineService } from '../../kernel/define.js';
import { iso, j, pj, ms, sha256, stable, uuid } from '../../kernel/util.js';

const GENESIS = '0'.repeat(64);

const hashOf = (prev, r) =>
  sha256([prev, r.seq, r.actor, r.actor_role, r.action, r.target_type, r.target_id, stable(r.details), r.at].join('|'));

export default defineService(
  { code: 'PRO-SEC-008', key: 'auditLog', name: 'Audit Log Protection', status: 'built' },
  (ctx) => ({
    /** Append-only, hash-chained audit record. DB triggers additionally block UPDATE/DELETE. */
    async record({ actor, role, action, targetType, targetId, details = {} }) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const last = (await ctx.db.query('SELECT seq, hash FROM proctoring_audit_logs ORDER BY seq DESC LIMIT 1')).rows[0];
        const seq = (last ? Number(last.seq) : 0) + 1;
        const row = {
          seq, actor, actor_role: role, action, target_type: targetType, target_id: String(targetId), details,
          at: iso(ctx.clock.now()),
        };
        const hash = hashOf(last ? last.hash : GENESIS, row);
        try {
          await ctx.db.query(
            `INSERT INTO proctoring_audit_logs (id, seq, actor, actor_role, action, target_type, target_id, details, at, prev_hash, hash)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [uuid(), seq, actor, role, action, row.target_type, row.target_id, j(details), row.at, last ? last.hash : GENESIS, hash],
          );
          return { seq, hash };
        } catch (e) {
          if (!ctx.db.isUniqueViolation(e)) throw e; // another writer took this seq: retry
        }
      }
      throw new Error('audit log contention: could not append');
    },

    /** Recompute the whole chain; reports the first broken link. */
    async verify() {
      const rows = (await ctx.db.query('SELECT * FROM proctoring_audit_logs ORDER BY seq')).rows;
      let prev = GENESIS;
      for (const r of rows) {
        const rec = { ...r, details: pj(r.details), at: iso(ms(r.at)) };
        if (r.prev_hash !== prev || hashOf(prev, rec) !== r.hash) return { ok: false, brokenAtSeq: Number(r.seq), checked: rows.length };
        prev = r.hash;
      }
      return { ok: true, checked: rows.length };
    },

    async query({ targetType, targetId, limit = 200 }) {
      const rows = (await ctx.db.query(
        'SELECT seq, actor, actor_role, action, target_type, target_id, details, at FROM proctoring_audit_logs WHERE target_type = $1 AND target_id = $2 ORDER BY seq DESC LIMIT $3',
        [targetType, String(targetId), limit],
      )).rows;
      return rows.map((r) => ({ ...r, details: pj(r.details) }));
    },
  }),
);
