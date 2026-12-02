import crypto from 'node:crypto';
export * from '../b7/_util.js';
import { forbidden, notFound, badRequest, conflict, tooMany } from '../../kernel/errors.js';
export { forbidden, notFound, badRequest, conflict };
import { rows, one } from '../b7/_util.js';
import { ms, sha256 } from '../../kernel/util.js';
import { loadIncident, loadSession } from '../../kernel/loaders.js';

export const can = (ctx, p, perm) => ctx.svc.rbac.hasPermission(p, perm);
/** Throws 403 unless the principal holds at least one of the permissions. */
export function need(ctx, p, ...perms) { if (!perms.some((x) => can(ctx, p, x))) throw forbidden(`${perms.join(' or ')} required`); }
export const LIVE_STATES = ['waiting', 'admitted', 'active', 'paused', 'locked', 'disconnected'];
export const marks = (arr, start = 1) => arr.map((_, i) => `$${start + i}`).join(',');
export const age = (ctx, at) => (at ? ctx.clock.now() - ms(at) : null);
export const HOUR = 3600000;
export const DAY = 86400000;
export { tooMany };
export const sum = (a) => a.reduce((x, y) => x + y, 0);

/** Strict paging: a bad or oversized value is refused, never silently clamped (so a caller never believes it saw everything). */
export function pageOf(q = {}, { def = 25, max = 200 } = {}) {
  const num = (k, d, lo, hi) => { if (q[k] === undefined || q[k] === '' || q[k] === null) return d; if (!/^\d{1,9}$/.test(String(q[k]))) throw badRequest(`${k} must be a non-negative integer`, null, 'invalid_pagination'); const n = Number(q[k]); if (n < lo || n > hi) throw badRequest(`${k} must be between ${lo} and ${hi}`, null, 'invalid_pagination'); return n; };
  return { limit: num('limit', def, 1, max), offset: num('offset', 0, 0, 10000000) };
}
export const paged = (list, { limit, offset }) => ({ items: list.slice(offset, offset + limit), page: { limit, offset, total: list.length, hasMore: offset + limit < list.length } });

/** Sessions this principal may see: everything in the institution with session.view, otherwise only current assignments (session.view.assigned). */
export async function scopedSessions(ctx, p, { examId = null, states = null, sessionId = null } = {}) {
  const all = can(ctx, p, 'session.view'); if (!all && !can(ctx, p, 'session.view.assigned')) throw forbidden('session.view or session.view.assigned required');
  const prm = [p.inst]; let sql = 'SELECT s.* FROM proctoring_sessions s WHERE s.institution_id=$1';
  if (!all) { prm.push(p.userRef); sql += ` AND EXISTS (SELECT 1 FROM invigilator_assignments a WHERE a.session_id=s.id AND a.invigilator=$${prm.length} AND a.ended_at IS NULL)`; }
  if (examId) { prm.push(examId); sql += ` AND s.exam_id=$${prm.length}`; }
  if (sessionId) { prm.push(sessionId); sql += ` AND s.id=$${prm.length}`; }
  if (states?.length) { sql += ` AND s.state IN (${marks(states, prm.length + 1)})`; prm.push(...states); }
  return rows(ctx, sql + ' ORDER BY s.admitted_at, s.id', prm);
}
export async function oneScoped(ctx, p, sessionId) { const r = await scopedSessions(ctx, p, { sessionId }); if (!r[0]) throw notFound('No such session in your scope'); return r[0]; }
export const incidentFor = (ctx, p, id) => loadIncident(ctx, id, p.inst);
export const audit = (ctx, p, action, targetType, targetId, details = {}) => ctx.svc.auditLog.record({ actor: p.userRef, role: p.roles[0], action, targetType, targetId: String(targetId), details });
/** Stable pseudonym for a student reference (reviewers decide on the facts, not the person). */
export const pseudo = (ctx, ref) => `C-${sha256(`${ctx.config.institutionId}|b8|${ref}`).slice(0, 8)}`;
export const unionSize = (a, b) => new Set([...a, ...b]).size;
export const jaccard = (a, b) => { const A = new Set(a), B = new Set(b); if (!A.size && !B.size) return 1; let i = 0; for (const x of A) if (B.has(x)) i++; return i / (A.size + B.size - i); };
export const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const percentile = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]; };
/** Hour of day in the institution's time zone (default Africa/Nairobi). */
export const localHour = (at) => Number(new Date(at).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: process.env.PROCTOR_TZ || 'Africa/Nairobi' })) % 24;
export const newId = () => crypto.randomUUID();
export { one };
export const SEV_RANK = { info: 0, low: 1, medium: 2, high: 3, critical: 4 };
export const linksOf = (ctx, incidentId) => rows(ctx, 'SELECT ref_type, ref_id FROM incident_links WHERE incident_id=$1', [incidentId]);

/** The policy a session is running under, whether the row came back with the snapshot as text or already parsed. */
export const policyOf = (s) => { const v = s?.policy_snapshot; if (!v) return {}; if (typeof v === 'string') { try { return JSON.parse(v) || {}; } catch { return {}; } } return v; };

/** The full session row for a candidate who owns it (the access service returns only the identifying columns). */
export async function candSession(ctx, p, sessionId) { await ctx.svc.rbac.authorizeCandidate(p, sessionId); return loadSession(ctx, sessionId); }
