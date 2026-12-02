import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, notFound } from '../../kernel/errors.js';
import { need, one, rows, put, nowIso } from './_util.js';
import { ms, pj, j } from '../../kernel/util.js';

export const WINDOW_MS = 5 * 60000, THRESHOLD = 8;
const WEIGHT = { info: 0, low: 1, medium: 3, high: 6 };

export default defineService(
  { code: 'PRO-B7-INC-002', key: 'b7IncidentCorrelation', name: 'Event-to-Incident Correlation', status: 'built' },
  (ctx) => ({
    /** Groups a session's integrity-relevant events that occur close together (each within five minutes of the previous) and scores each group: severity weight times confidence, with a bonus for several different kinds of signal. A group at or above the threshold becomes a suggestion for a human; it is never a finding and never opens a case by itself. */
    cluster(events, { windowMs = WINDOW_MS, threshold = THRESHOLD } = {}) {
      const ev = [...events].sort((a, b) => ms(a.occurred_at) - ms(b.occurred_at)); const groups = []; let cur = null;
      for (const e of ev) { if (cur && ms(e.occurred_at) - ms(cur.last) <= windowMs) { cur.events.push(e); cur.last = e.occurred_at; } else { cur = { events: [e], last: e.occurred_at }; groups.push(cur); } }
      return groups.map((g) => { const kinds = new Set(g.events.map((e) => e.type)); const base = g.events.reduce((a, e) => a + (WEIGHT[e.severity] ?? 1) * (e.confidence === null || e.confidence === undefined ? 1 : Number(e.confidence)), 0); const score = Math.round((base + Math.max(0, kinds.size - 1) * 2) * 10) / 10; return { eventIds: g.events.map((e) => e.id), kinds: [...kinds], from: g.events[0].occurred_at, to: g.last, score, qualifies: score >= threshold }; }).filter((g) => g.qualifies);
    },
    async suggest(principal, sessionId) {
      need(ctx, principal, 'incident.open'); const s = await one(ctx, 'SELECT id FROM proctoring_sessions WHERE id=$1 AND institution_id=$2', [sessionId, principal.inst]); if (!s) throw notFound('No such session'); const ev = await rows(ctx, "SELECT id,type,severity,confidence,occurred_at FROM proctoring_events WHERE session_id=$1 AND category IN ('integrity','ai','focus','device','media') AND severity IN ('low','medium','high') ORDER BY occurred_at", [sessionId]);
      const taken = new Set((await rows(ctx, "SELECT event_ids FROM b7_incident_suggestions WHERE session_id=$1 AND status IN ('open','accepted')", [sessionId])).flatMap((r) => pj(r.event_ids, []))); const out = [];
      for (const g of this.cluster(ev)) { if (g.eventIds.every((id) => taken.has(id))) continue; const id = await put(ctx, 'b7_incident_suggestions', { session_id: sessionId, event_ids: g.eventIds, score: g.score, reason: `${g.eventIds.length} events (${g.kinds.slice(0, 4).join(', ')}) within a short period`, status: 'open', created_at: nowIso(ctx) }); out.push({ id, ...g }); } return { suggestions: out };
    },
    /** A person accepts a suggestion: duplicates are checked first, then a case is opened from exactly those events. */
    async accept(principal, suggestionId, summary) {
      need(ctx, principal, 'incident.open'); const s = await one(ctx, 'SELECT * FROM b7_incident_suggestions WHERE id=$1', [suggestionId]); if (!s) throw notFound('No such suggestion'); if (s.status !== 'open') throw conflict(`suggestion is ${s.status}`, 'not_open'); if (String(summary || '').trim().length < 10) throw badRequest('summary of at least 10 characters required'); const eventIds = pj(s.event_ids, []);
      const dup = await ctx.svc.b7IncidentDedup.candidates(s.session_id, { eventIds }); if (dup.some((d) => d.sharedLinks > 0)) throw conflict('an open case already covers some of these events', 'duplicate_case', { candidates: dup }); const c = await ctx.svc.caseCreation.create(principal, { sessionId: s.session_id, summary, eventIds });
      await ctx.db.query("UPDATE b7_incident_suggestions SET status='accepted', decided_by=$1, incident_id=$2 WHERE id=$3", [principal.userRef, c.id || c.incidentId || null, suggestionId]); return { accepted: true, incident: c };
    },
    async reject(principal, suggestionId) { need(ctx, principal, 'incident.open'); const r = await ctx.db.query("UPDATE b7_incident_suggestions SET status='rejected', decided_by=$1 WHERE id=$2 AND status='open'", [principal.userRef, suggestionId]); if (!r.rowCount) throw conflict('suggestion is not open'); return { rejected: true }; },
    _j: j,
  }),
);
