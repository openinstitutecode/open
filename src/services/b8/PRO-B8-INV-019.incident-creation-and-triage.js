import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, one, put, nowIso, SEV_RANK, badRequest, marks } from './_b8.js';
import { j } from '../../kernel/util.js';

export const BANDS = [[70, 'urgent'], [40, 'high'], [15, 'routine']];
export default defineService(
  { code: 'PRO-B8-INV-019', key: 'b8InvTriage', name: 'Incident Creation and Triage', status: 'ui_untested', limitations: 'Triage scoring, linked-item checks and creation through the case service are tested through the API; the form was NOT used in a browser.' },
  (ctx) => ({
    /** Priority from what is linked: the worst severity, how many independent kinds of material support it, and whether evidence is sealed. A technical case is never urgent. */
    async score(sessionId, { eventIds = [], alertIds = [], evidenceIds = [] }, classification = 'integrity_concern') {
      const factors = []; let pts = 0; const sev = []; if (eventIds.length) for (const e of await rows(ctx, `SELECT severity FROM proctoring_events WHERE session_id=$1 AND id IN (${marks(eventIds, 2)})`, [sessionId, ...eventIds])) sev.push(e.severity); if (alertIds.length) for (const a of await rows(ctx, `SELECT severity FROM proctoring_alerts WHERE session_id=$1 AND id IN (${marks(alertIds, 2)})`, [sessionId, ...alertIds])) sev.push(a.severity);
      const worst = sev.sort((a, b) => SEV_RANK[b] - SEV_RANK[a])[0]; if (worst) { const v = { info: 0, low: 8, medium: 20, high: 35, critical: 50 }[worst]; pts += v; factors.push({ factor: 'worst_severity', value: worst, points: v }); }
      const kinds = [eventIds.length, alertIds.length, evidenceIds.length].filter((n) => n > 0).length; pts += kinds * 10; factors.push({ factor: 'independent_kinds_of_material', value: kinds, points: kinds * 10 });
      let sealed = 0; if (evidenceIds.length) sealed = (await rows(ctx, `SELECT id FROM proctoring_evidence WHERE session_id=$1 AND state='sealed' AND id IN (${marks(evidenceIds, 2)})`, [sessionId, ...evidenceIds])).length; pts += Math.min(20, sealed * 10); factors.push({ factor: 'sealed_evidence', value: sealed, points: Math.min(20, sealed * 10) });
      if (classification === 'technical') { pts = Math.min(pts, 39); factors.push({ factor: 'technical_cap', value: true, points: 0 }); } const band = (BANDS.find(([t]) => pts >= t) || [0, 'low'])[1]; return { priority: pts, band, factors };
    },
    async create(p, sessionId, { summary, eventIds = [], alertIds = [], evidenceIds = [] }) {
      need(ctx, p, 'incident.open', 'incident.open.assigned'); await oneScoped(ctx, p, sessionId); if (!eventIds.length && !alertIds.length && !evidenceIds.length) throw badRequest('Link at least one event, alert or evidence item', null, 'nothing_linked'); if (String(summary || '').trim().length < 20) throw badRequest('Describe what you observed (at least 20 characters)', null, 'summary_too_short');
      const made = await ctx.svc.caseCreation.create(p, { sessionId, summary, eventIds, alertIds, evidenceIds }); const inc = await one(ctx, 'SELECT classification FROM proctoring_incidents WHERE id=$1', [made.id || made.incidentId]); const t = await this.score(sessionId, { eventIds, alertIds, evidenceIds }, inc?.classification);
      const iid = made.id || made.incidentId; await ctx.db.query('DELETE FROM b8_triage WHERE incident_id=$1', [iid]); await ctx.db.query('INSERT INTO b8_triage (incident_id,priority,band,factors,computed_by,at) VALUES ($1,$2,$3,$4,$5,$6)', [iid, t.priority, t.band, j(t.factors), p.userRef, nowIso(ctx)]); return { ...made, triage: t };
    },
    async get(p, incidentId) { need(ctx, p, 'incident.open', 'incident.manage', 'review.workspace'); const r = await one(ctx, 'SELECT * FROM b8_triage WHERE incident_id=$1', [incidentId]); return r ? { incidentId, priority: Number(r.priority), band: r.band, factors: typeof r.factors === 'string' ? JSON.parse(r.factors) : r.factors } : null; },
  }),
);
