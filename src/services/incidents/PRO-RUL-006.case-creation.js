import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { ms, pj, uuid } from '../../kernel/util.js';
import { loadSession } from '../../kernel/loaders.js';

export default defineService(
  { code: 'PRO-RUL-006', key: 'caseCreation', name: 'Incident Case Creation', status: 'built' },
  (ctx) => ({
    /**
     * Creates a review case from selected events/alerts/evidence of one session. The case is classified (technical vs
     * integrity_concern) from the linked events. Creating a case is NOT a finding.
     */
    async create(principal, { sessionId, summary, eventIds = [], alertIds = [], evidenceIds = [] }) {
      await ctx.svc.rbac.authorize(principal, 'incident.open', { sessionId });
      if (!summary || summary.length < 10) throw badRequest('summary (min 10 chars) required');
      if (!eventIds.length && !alertIds.length && !evidenceIds.length) throw badRequest('A case must link at least one event, alert or evidence item');
      const session = await loadSession(ctx, sessionId);

      // Every referenced item must belong to this session: prevents cross-session evidence linkage.
      const events = [];
      for (const id of eventIds) {
        const e = (await ctx.db.query('SELECT id, type, category FROM proctoring_events WHERE id=$1 AND session_id=$2', [id, sessionId])).rows[0];
        if (!e) throw badRequest(`event ${id} is not part of this session`);
        events.push(e);
      }
      for (const id of alertIds) {
        const a = (await ctx.db.query('SELECT id, kind, explanation FROM proctoring_alerts WHERE id=$1 AND session_id=$2', [id, sessionId])).rows[0];
        if (!a) throw badRequest(`alert ${id} is not part of this session`);
        for (const ce of pj(a.explanation).contributingEvents || []) {
          const e = (await ctx.db.query('SELECT id, type, category FROM proctoring_events WHERE id=$1', [ce.id])).rows[0];
          if (e) events.push(e);
        }
      }
      for (const id of evidenceIds) {
        const ev = (await ctx.db.query("SELECT id FROM proctoring_evidence WHERE id=$1 AND session_id=$2 AND state='sealed'", [id, sessionId])).rows[0];
        if (!ev) throw badRequest(`evidence ${id} is not a sealed item of this session`);
      }
      const cls = ctx.svc.classification.classify(events);
      const id = uuid();
      const caseNo = `PRC-${new Date(ctx.clock.now()).getUTCFullYear()}-${id.slice(0, 8).toUpperCase()}`;
      await ctx.db.tx(async () => {
        await ctx.db.query(
          `INSERT INTO proctoring_incidents (id, institution_id, session_id, case_no, classification, status, opened_by, summary, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,'open',$6,$7,$8,$8)`,
          [id, session.institution_id, sessionId, caseNo, cls.classification, principal.userRef, summary, ctx.nowIso()]);
        for (const [type, ids] of [['event', [...new Set(events.map((e) => e.id))]], ['alert', alertIds], ['evidence', evidenceIds]]) {
          for (const rid of ids) await ctx.db.query('INSERT INTO incident_links (incident_id, ref_type, ref_id) VALUES ($1,$2,$3)', [id, type, rid]);
        }
        await ctx.svc.caseAudit.add(id, { kind: 'status', actor: principal.userRef, role: principal.roles[0], outcome: 'open', rationale: summary, data: { classification: cls.classification } });
        await ctx.svc.b5EventOutbox?.publish({ type: 'incident.opened', producer: 'proctor-api', partitionKey: `incident:${id}`, payload: { incidentId: id, sessionId, kind: cls.classification } });
      });
      await ctx.record(sessionId, { type: 'incident_opened', payload: { incidentId: id, caseNo, classification: cls.classification } });
      if (cls.classification === 'integrity_concern') await ctx.svc.assessmentOffice.notifyNewCase({ incidentId: id, caseNo, sessionId });
      return { id, caseNo, classification: cls.classification, status: 'open' };
    },
  }),
);
