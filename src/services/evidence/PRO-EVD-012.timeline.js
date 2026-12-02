import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-EVD-012', key: 'timeline', name: 'Evidence Timeline', status: 'built' },
  (ctx) => ({
    /**
     * One chronological view of what the caller may see: events, alerts, interruptions, warnings, bookmarks and
     * evidence metadata (never the bytes). Private invigilator notes are included only for their author/oversight roles.
     */
    async build(principal, sessionId, { includeNotes = true } = {}) {
      await ctx.svc.rbac.authorize(principal, 'session.view', { sessionId }); // unrestricted roles, or invigilators on assigned sessions
      const items = [];
      for (const e of await ctx.svc.tamperLog.list(sessionId, { limit: 5000 })) items.push({ at: e.occurredAt, type: 'event', subtype: e.type, severity: e.severity, category: e.category, id: e.id, summary: e.type.replace(/_/g, ' '), payload: e.payload, confidence: e.confidence });
      for (const a of (await ctx.db.query('SELECT * FROM proctoring_alerts WHERE session_id=$1', [sessionId])).rows) items.push({ at: ms(a.created_at), type: 'alert', subtype: a.kind, severity: a.severity, id: a.id, summary: a.title, status: a.status });
      for (const i of await ctx.svc.interruptions.list(sessionId)) items.push({ at: i.startedAt, type: 'interruption', subtype: i.kind, id: i.id, summary: `${i.kind} ${i.endedAt ? `(${Math.round(i.durationMs / 1000)}s)` : '(ongoing)'}`, endedAt: i.endedAt });
      for (const w of await ctx.svc.warnings.history(sessionId)) items.push({ at: w.createdAt, type: 'warning', id: w.id, summary: w.message, acknowledged: !!w.acknowledgedAt });
      for (const b of await ctx.svc.bookmarks.list(sessionId)) items.push({ at: b.createdAt, type: 'bookmark', id: b.id, summary: b.label, author: b.author });
      for (const ev of await ctx.svc.evidenceRegistry.list(sessionId)) items.push({ at: ev.capturedAt, type: 'evidence', subtype: ev.kind, id: ev.id, summary: `${ev.kind} ${ev.state}`, sizeBytes: ev.sizeBytes, legalHold: ev.legalHold });
      if (includeNotes) {
        const supervisory = ctx.svc.rbac.hasPermission(principal, 'oversight.view');
        for (const n of (await ctx.db.query('SELECT * FROM invigilator_notes WHERE session_id=$1', [sessionId])).rows) {
          if (n.visibility === 'private' && n.author !== principal.userRef && !supervisory) continue;
          items.push({ at: ms(n.created_at), type: 'note', id: n.id, summary: n.body, author: n.author, visibility: n.visibility });
        }
      }
      return items.sort((a, b) => a.at - b.at || String(a.id).localeCompare(String(b.id)));
    },
  }),
);
