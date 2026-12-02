import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, ms, uuid } from '../../kernel/util.js';

const DUE_DAYS = 30;

export default defineService(
  { code: 'PRO-SEC-015', key: 'privacyRequests', name: 'Access and Correction Requests', status: 'built',
    limitations: 'Software controls that implement the policy (minimisation, purpose limits, retention, access audit, legal hold) are tested. The policy decisions themselves belong to your institution (docs/PRIVACY.md).', },
  (ctx) => ({
    async open(principal, { kind, detail }) {
      if (!['access', 'correction', 'erasure'].includes(kind)) throw badRequest('kind must be access, correction or erasure');
      const id = uuid();
      await ctx.db.query("INSERT INTO privacy_requests (id, institution_id, student_ref, kind, status, detail, due_at, created_at) VALUES ($1,$2,$3,$4,'received',$5,$6,$7)", [id, principal.inst, principal.studentRef, kind, detail || null, iso(ctx.clock.now() + DUE_DAYS * 86400000), ctx.nowIso()]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: 'candidate', action: 'privacy.request', targetType: 'privacy_request', targetId: id, details: { kind } });
      await ctx.svc.notifications.notifyCandidate({ studentRef: principal.studentRef, template: 'privacy_request_received', refs: { requestId: id } });
      return { id, dueAt: ms(iso(ctx.clock.now() + DUE_DAYS * 86400000)) };
    },

    /** Data-subject bundle: ONLY this student's own records. Other people's data and private staff notes are excluded. */
    async buildAccessBundle(studentRef) {
      const sessions = (await ctx.db.query('SELECT id, exam_id, attempt_no, state, started_at, submitted_at FROM proctoring_sessions WHERE student_ref=$1', [studentRef])).rows;
      const out = [];
      for (const s of sessions) {
        out.push({
          session: { id: s.id, examId: s.exam_id, attemptNo: Number(s.attempt_no), state: s.state, startedAt: ms(s.started_at), submittedAt: ms(s.submitted_at) },
          events: (await ctx.svc.tamperLog.list(s.id, { limit: 5000 })).map((e) => ({ type: e.type, category: e.category, at: e.occurredAt, confidence: e.confidence })),
          warnings: (await ctx.svc.warnings.history(s.id)).map((w) => ({ message: w.message, at: w.createdAt })),
          consents: (await ctx.db.query('SELECT notice_version, lawful_basis, accepted_at FROM consents WHERE session_id=$1', [s.id])).rows,
          identityChecks: (await ctx.svc.identityStatus.list(s.id)).map((c) => ({ method: c.method, status: c.status })),
          evidence: (await ctx.svc.evidenceRegistry.list(s.id, { includeDeleted: true })).map((e) => ({ id: e.id, kind: e.kind, capturedAt: e.capturedAt, state: e.state, retentionUntil: e.retentionUntil })),
        });
      }
      return { studentRef, generatedAt: ctx.clock.now(), sessions: out };
    },

    /** Erasure: deletes evidence that is not under legal hold or linked to an open case; reports what had to be kept and why. */
    async executeErasure(studentRef) {
      const ev = (await ctx.db.query("SELECT e.id, e.session_id FROM proctoring_evidence e JOIN proctoring_sessions s ON s.id=e.session_id WHERE s.student_ref=$1 AND e.state <> 'deleted'", [studentRef])).rows;
      const deleted = [], kept = [];
      for (const e of ev) {
        const open = (await ctx.db.query("SELECT i.id FROM proctoring_incidents i WHERE i.session_id=$1 AND i.status <> 'closed'", [e.session_id])).rows[0];
        if (open) { kept.push({ id: e.id, why: 'open_case' }); continue; }
        const d = await ctx.svc.deletion.deleteEvidence(e.id, { actor: 'privacy-request', reason: 'erasure request' });
        d.deleted ? deleted.push(e.id) : kept.push({ id: e.id, why: d.reason });
      }
      return { deleted, kept };
    },

    async handle(principal, requestId, { outcome, note }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'privacy.manage')) throw forbidden('privacy.manage required');
      const r = (await ctx.db.query('SELECT * FROM privacy_requests WHERE id=$1 AND institution_id=$2', [requestId, principal.inst])).rows[0];
      if (!r) throw notFound('request not found');
      if (['fulfilled', 'refused'].includes(r.status)) throw conflict(`Request already ${r.status}`);
      if (!['fulfil', 'refuse'].includes(outcome)) throw badRequest('outcome must be fulfil or refuse');
      if (outcome === 'refuse' && (!note || note.length < 10)) throw badRequest('A refusal needs a written reason (min 10 chars)');
      let result = null;
      if (outcome === 'fulfil') result = r.kind === 'access' ? await this.buildAccessBundle(r.student_ref) : r.kind === 'erasure' ? await this.executeErasure(r.student_ref) : { recorded: true };
      await ctx.db.query('UPDATE privacy_requests SET status=$1, handled_by=$2, outcome=$3, closed_at=$4 WHERE id=$5', [outcome === 'fulfil' ? 'fulfilled' : 'refused', principal.userRef, note || outcome, ctx.nowIso(), requestId]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: `privacy.${outcome}`, targetType: 'privacy_request', targetId: requestId, details: { kind: r.kind, note } });
      return { id: requestId, status: outcome === 'fulfil' ? 'fulfilled' : 'refused', result };
    },
  }),
);
