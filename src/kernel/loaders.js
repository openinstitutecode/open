import { notFound } from './errors.js';

export async function loadIncident(ctx, id, institutionId) {
  const r = (await ctx.db.query('SELECT i.*, s.student_ref, s.exam_id FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id = i.session_id WHERE i.id = $1', [id])).rows[0];
  if (!r || (institutionId && r.institution_id !== institutionId)) throw notFound('incident not found');
  return r;
}

export async function loadSession(ctx, id) {
  const r = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id = $1', [id])).rows[0];
  if (!r) throw notFound('session not found');
  return r;
}

export async function setIncident(ctx, id, fields) {
  const keys = Object.keys(fields);
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
  await ctx.db.query(`UPDATE proctoring_incidents SET ${sets}, updated_at = $${keys.length + 2} WHERE id = $1`, [id, ...Object.values(fields), ctx.nowIso()]);
}
