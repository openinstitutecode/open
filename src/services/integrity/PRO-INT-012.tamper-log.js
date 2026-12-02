import { defineService } from '../../kernel/define.js';
import { iso, j, pj, ms, sha256, stable } from '../../kernel/util.js';

const GENESIS = '0'.repeat(64);

const hashOf = (prev, e) =>
  sha256([prev, e.seq, e.session_id, e.type, e.category, e.severity, e.occurred_at, stable(e.payload)].join('|'));

export function rowToEvent(r) {
  return {
    id: r.id, sessionId: r.session_id, seq: Number(r.seq), type: r.type, category: r.category, severity: r.severity,
    source: r.source, payload: pj(r.payload, {}), confidence: r.confidence ?? null, modelRef: pj(r.model_ref),
    occurredAt: ms(r.occurred_at), clientTs: ms(r.client_ts), hash: r.hash, clientKey: r.client_key ?? null,
  };
}

export default defineService(
  { code: 'PRO-INT-012', key: 'tamperLog', name: 'Tamper-Evident Event Logging', status: 'built' },
  (ctx) => ({
    /** Appends to the per-session hash chain. Idempotent on clientKey (offline replays never duplicate). */
    async append(session, ev) {
      if (ev.clientKey) {
        const dup = (await ctx.db.query('SELECT * FROM proctoring_events WHERE session_id = $1 AND client_key = $2', [session.id, ev.clientKey])).rows[0];
        if (dup) return { ...rowToEvent(dup), duplicate: true };
      }
      for (let attempt = 0; attempt < 8; attempt++) {
        const last = (await ctx.db.query('SELECT seq, hash FROM proctoring_events WHERE session_id = $1 ORDER BY seq DESC LIMIT 1', [session.id])).rows[0];
        const seq = (last ? Number(last.seq) : 0) + 1;
        const prev = last ? last.hash : GENESIS;
        const rec = {
          seq, session_id: session.id, type: ev.type, category: ev.category, severity: ev.severity,
          occurred_at: iso(ev.occurredAt), payload: ev.payload,
        };
        const hash = hashOf(prev, rec);
        try {
          await ctx.db.query(
            `INSERT INTO proctoring_events (id, session_id, seq, client_key, type, category, severity, source, payload, confidence, model_ref, occurred_at, client_ts, policy_hash, prev_hash, hash)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
            [ev.id, session.id, seq, ev.clientKey, ev.type, ev.category, ev.severity, ev.source, j(ev.payload), ev.confidence,
              ev.modelRef ? j(ev.modelRef) : null, rec.occurred_at, ev.clientTs ? iso(ev.clientTs) : null, session.policy_hash, prev, hash],
          );
          return { id: ev.id, sessionId: session.id, seq, type: ev.type, category: ev.category, severity: ev.severity, source: ev.source,
            payload: ev.payload, confidence: ev.confidence, modelRef: ev.modelRef, occurredAt: ev.occurredAt, hash, clientKey: ev.clientKey, duplicate: false };
        } catch (e) {
          if (!ctx.db.isUniqueViolation(e)) throw e;
          if (ev.clientKey) {
            const dup = (await ctx.db.query('SELECT * FROM proctoring_events WHERE session_id = $1 AND client_key = $2', [session.id, ev.clientKey])).rows[0];
            if (dup) return { ...rowToEvent(dup), duplicate: true };
          }
        }
      }
      throw new Error('event log contention: could not append');
    },

    async verify(sessionId) {
      const rows = (await ctx.db.query('SELECT * FROM proctoring_events WHERE session_id = $1 ORDER BY seq', [sessionId])).rows;
      let prev = GENESIS;
      for (const r of rows) {
        const rec = { seq: Number(r.seq), session_id: r.session_id, type: r.type, category: r.category, severity: r.severity, occurred_at: iso(ms(r.occurred_at)), payload: pj(r.payload, {}) };
        if (r.prev_hash !== prev || hashOf(prev, rec) !== r.hash) return { ok: false, brokenAtSeq: Number(r.seq), checked: rows.length };
        prev = r.hash;
      }
      return { ok: true, checked: rows.length };
    },

    async list(sessionId, { sinceSeq = 0, limit = 500, types } = {}) {
      const rows = (await ctx.db.query('SELECT * FROM proctoring_events WHERE session_id = $1 AND seq > $2 ORDER BY seq LIMIT $3', [sessionId, sinceSeq, limit])).rows.map(rowToEvent);
      return types ? rows.filter((r) => types.includes(r.type)) : rows;
    },
  }),
);
