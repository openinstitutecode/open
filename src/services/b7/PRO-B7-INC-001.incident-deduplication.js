import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, rows, one } from './_util.js';

export default defineService(
  { code: 'PRO-B7-INC-001', key: 'b7IncidentDedup', name: 'Incident Deduplication', status: 'built' },
  (ctx) => ({
    /** A stable fingerprint for "the same concern in the same session": session, classification and the sorted set of linked event ids. */
    fingerprint({ sessionId, classification, eventIds = [] }) { return crypto.createHash('sha256').update([sessionId, classification, ...[...new Set(eventIds)].sort()].join('|')).digest('hex').slice(0, 24); },
    /** Open cases on the same session that overlap the proposed one: same classification, or sharing any linked event, alert or evidence item. The score is the share of the new case's links already covered. */
    async candidates(sessionId, { classification = null, eventIds = [], alertIds = [], evidenceIds = [] } = {}) {
      if (!sessionId) throw badRequest('sessionId required'); const open = await rows(ctx, "SELECT id,case_no,classification,status,summary,created_at FROM proctoring_incidents WHERE session_id=$1 AND status <> 'closed' ORDER BY created_at", [sessionId]); const links = [...eventIds.map((x) => ['event', x]), ...alertIds.map((x) => ['alert', x]), ...evidenceIds.map((x) => ['evidence', x])]; const out = [];
      for (const i of open) { const have = new Set((await rows(ctx, 'SELECT ref_type,ref_id FROM incident_links WHERE incident_id=$1', [i.id])).map((l) => `${l.ref_type}:${l.ref_id}`)); const shared = links.filter(([t, id]) => have.has(`${t}:${id}`)).length; const sameClass = classification && i.classification === classification; if (!shared && !sameClass) continue; out.push({ incidentId: i.id, caseNo: i.case_no, status: i.status, classification: i.classification, sharedLinks: shared, overlap: links.length ? Math.round((100 * shared) / links.length) : 0, sameClassification: !!sameClass }); }
      return out.sort((a, b) => b.overlap - a.overlap);
    },
    /** Adds the new links to an existing case instead of opening a second one. Returns how many were new. */
    async merge(principal, incidentId, { eventIds = [], alertIds = [], evidenceIds = [] }) {
      need(ctx, principal, 'incident.manage'); const inc = await one(ctx, 'SELECT id,institution_id FROM proctoring_incidents WHERE id=$1', [incidentId]); if (!inc || inc.institution_id !== principal.inst) throw badRequest('no such incident'); let added = 0;
      for (const [t, ids] of [['event', eventIds], ['alert', alertIds], ['evidence', evidenceIds]]) for (const id of ids) { const r = await ctx.db.query('INSERT INTO incident_links (incident_id,ref_type,ref_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [incidentId, t, id]); added += r.rowCount || 0; }
      await ctx.svc.caseAudit.add(incidentId, { kind: 'status', actor: principal.userRef, role: principal.roles[0], outcome: 'links_merged', rationale: `${added} link(s) merged from a duplicate request` }); return { incidentId, added };
    },
  }),
);
