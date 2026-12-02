// Shared helpers for Batch 9 services: everything the Batch 8 helpers offer, plus the few things the new services all need.
export * from '../b8/_b8.js';
import { loadSession } from '../../kernel/loaders.js';
import { conflict } from '../../kernel/errors.js';
export { loadSession };
export { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export const FINISHED = ['submitted', 'closed', 'terminated', 'abandoned'];
export const LIVE_OR_WAITING = ['waiting', 'admitted', 'active', 'paused', 'locked', 'disconnected'];

/** Throws 409 when the session has ended: nothing on a candidate page can change a finished session. */
export function assertNotFinished(session, what = 'This') {
  if (FINISHED.includes(session.state)) throw conflict(`${what} is not available: your session is ${session.state}.`, 'session_finished');
  return session;
}
/** Counts rows newer than a window; used for small per-session rate limits. */
export async function recentCount(ctx, table, sessionId, sinceMs, extraSql = '', extraParams = []) {
  const r = await ctx.db.query(`SELECT COUNT(*) AS n FROM ${table} WHERE session_id=$1 AND at>=$2 ${extraSql}`, [sessionId, new Date(ctx.clock.now() - sinceMs).toISOString(), ...extraParams]);
  return Number(r.rows[0].n);
}
