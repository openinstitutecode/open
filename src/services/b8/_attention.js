import { rows, marks, SEV_RANK } from './_b8.js';
import { ms } from '../../kernel/util.js';

export const HEARTBEAT_LOST_MS = 90000;
const WEIGHT = { critical: 50, high: 25, medium: 8, low: 2, info: 0 };
/** One batch of queries for the signals that decide how much a session needs a person. Returns Map(sessionId -> signals). */
export async function signalsFor(ctx, sessions) {
  const out = new Map(); if (!sessions.length) return out; const ids = sessions.map((s) => s.id); const now = ctx.clock.now();
  for (const s of sessions) out.set(s.id, { alerts: { critical: 0, high: 0, medium: 0, low: 0, info: 0 }, openAlerts: 0, pendingPause: 0, openInterruptions: 0, lostStreams: [], liveStreams: [], heartbeatAgeMs: s.last_heartbeat_at ? now - ms(s.last_heartbeat_at) : null });
  for (const a of await rows(ctx, `SELECT session_id,severity FROM proctoring_alerts WHERE status='open' AND session_id IN (${marks(ids)})`, ids)) { const g = out.get(a.session_id); g.alerts[a.severity] = (g.alerts[a.severity] || 0) + 1; g.openAlerts++; }
  for (const r of await rows(ctx, `SELECT session_id FROM pause_requests WHERE status='pending' AND session_id IN (${marks(ids)})`, ids)) out.get(r.session_id).pendingPause++;
  for (const r of await rows(ctx, `SELECT session_id FROM session_interruptions WHERE ended_at IS NULL AND session_id IN (${marks(ids)})`, ids)) out.get(r.session_id).openInterruptions++;
  for (const r of await rows(ctx, `SELECT session_id,kind,state FROM proctoring_streams WHERE session_id IN (${marks(ids)})`, ids)) { const g = out.get(r.session_id); if (r.state === 'lost') g.lostStreams.push(r.kind); else if (r.state === 'live') g.liveStreams.push(r.kind); }
  for (const s of sessions) { const g = out.get(s.id); const live = ['active', 'admitted', 'paused', 'locked'].includes(s.state); g.heartbeatLost = live && g.heartbeatAgeMs !== null && g.heartbeatAgeMs > HEARTBEAT_LOST_MS; g.score = Object.entries(g.alerts).reduce((a, [k, n]) => a + (WEIGHT[k] || 0) * n, 0) + (g.heartbeatLost ? 30 : 0) + g.lostStreams.length * 15 + g.pendingPause * 10 + g.openInterruptions * 10; g.band = g.score >= 50 ? 'critical' : g.score >= 20 ? 'attention' : 'normal'; g.worstSeverity = Object.keys(g.alerts).filter((k) => g.alerts[k]).sort((a, b) => SEV_RANK[b] - SEV_RANK[a])[0] || null; }
  return out;
}
export const remainingMs = (ctx, s) => { if (!s.deadline_at) return null; const base = s.paused_at ? ms(s.paused_at) : ctx.clock.now(); return Math.max(0, ms(s.deadline_at) - base); };
