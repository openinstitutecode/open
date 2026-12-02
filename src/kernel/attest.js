import { j, ms, pj, uuid } from './util.js';

/** Append-only session attestations (latest per kind+subject wins). Never updated or deleted by application code. */
export async function attest(ctx, sessionId, kind, actor, payload = {}, subject = '') {
  const id = uuid();
  await ctx.db.query('INSERT INTO session_attestations (id, session_id, kind, subject, actor, payload, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, sessionId, kind, subject, actor, j(payload), ctx.nowIso()]);
  return id;
}
export async function latest(ctx, sessionId, kind, subject = '') {
  const r = (await ctx.db.query('SELECT * FROM session_attestations WHERE session_id=$1 AND kind=$2 AND subject=$3 ORDER BY created_at DESC, id DESC LIMIT 1', [sessionId, kind, subject])).rows[0];
  return r ? { id: r.id, actor: r.actor, payload: pj(r.payload, {}), at: ms(r.created_at) } : null;
}
export async function all(ctx, sessionId, kind) {
  return (await ctx.db.query('SELECT * FROM session_attestations WHERE session_id=$1 AND kind=$2 ORDER BY created_at, id', [sessionId, kind])).rows.map((r) => ({ id: r.id, subject: r.subject, actor: r.actor, payload: pj(r.payload, {}), at: ms(r.created_at) }));
}
