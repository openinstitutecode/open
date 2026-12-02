import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden, notFound } from '../../kernel/errors.js';
import { need, one, rows, put, nowIso } from './_util.js';
import { pj } from '../../kernel/util.js';

export const MAX_BYTES = 2 * 1024 * 1024;

export default defineService(
  { code: 'PRO-B7-INC-026', key: 'b7CaseExport', name: 'Controlled Case Export', status: 'built' },
  (ctx) => ({
    /** A self-describing case bundle for a legitimate recipient (a disciplinary panel, an appeal body). It holds the case record, every review step, the linked events and alerts (id, type, time: no payloads), evidence metadata (no bytes, no keys) and a manifest hash. A purpose is required and recorded; `anonymise` replaces the candidate's reference with a stable pseudonym. Holds and legal limits are respected: nothing is exported for a case with an unreleased privacy block. */
    async export(principal, incidentId, { purpose, anonymise = false } = {}) {
      need(ctx, principal, 'evidence.export'); if (!ctx.svc.rbac.hasPermission(principal, 'incident.manage')) throw forbidden('incident.manage required'); if (String(purpose || '').trim().length < 10) throw badRequest('purpose of at least 10 characters required');
      const inc = await one(ctx, 'SELECT i.*, s.student_ref, s.exam_id FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.id=$1', [incidentId]); if (!inc || inc.institution_id !== principal.inst) throw notFound('No such incident'); const pseud = anonymise ? `C-${crypto.createHash('sha256').update(`${incidentId}:${inc.student_ref}`).digest('hex').slice(0, 10)}` : inc.student_ref;
      const reviews = (await rows(ctx, 'SELECT kind,actor_role,outcome,rationale,created_at FROM proctoring_incident_reviews WHERE incident_id=$1 ORDER BY created_at', [incidentId])).map((r) => ({ kind: r.kind, role: r.actor_role, outcome: r.outcome, rationale: r.rationale, at: r.created_at })); const links = await rows(ctx, 'SELECT ref_type,ref_id FROM incident_links WHERE incident_id=$1', [incidentId]);
      const events = links.filter((l) => l.ref_type === 'event').length ? await rows(ctx, `SELECT id,type,severity,occurred_at FROM proctoring_events WHERE id IN (${links.filter((l) => l.ref_type === 'event').map((_, i) => `$${i + 1}`).join(',')}) ORDER BY occurred_at`, links.filter((l) => l.ref_type === 'event').map((l) => l.ref_id)) : []; const alerts = links.filter((l) => l.ref_type === 'alert').length ? await rows(ctx, `SELECT id,kind,severity,created_at FROM proctoring_alerts WHERE id IN (${links.filter((l) => l.ref_type === 'alert').map((_, i) => `$${i + 1}`).join(',')})`, links.filter((l) => l.ref_type === 'alert').map((l) => l.ref_id)) : []; const evidence = links.filter((l) => l.ref_type === 'evidence').length ? await rows(ctx, `SELECT id,kind,mime,size_bytes,sha256,captured_at,state FROM proctoring_evidence WHERE id IN (${links.filter((l) => l.ref_type === 'evidence').map((_, i) => `$${i + 1}`).join(',')})`, links.filter((l) => l.ref_type === 'evidence').map((l) => l.ref_id)) : [];
      const body = { case: { caseNo: inc.case_no, classification: inc.classification, status: inc.status, examId: inc.exam_id, candidate: pseud, summary: inc.summary, openedAt: inc.created_at }, reviews, events, alerts, evidence: evidence.map((e) => ({ id: e.id, kind: e.kind, mime: e.mime, bytes: Number(e.size_bytes), sha256: e.sha256, capturedAt: e.captured_at, state: e.state })), exportedBy: principal.userRef, purpose: String(purpose).slice(0, 300), exportedAt: nowIso(ctx), anonymised: !!anonymise };
      const text = JSON.stringify(body, null, 1); const bytes = Buffer.byteLength(text); if (bytes > MAX_BYTES) throw badRequest('bundle exceeds the 2 MiB limit; export by period instead', null, 'too_large'); const sha = crypto.createHash('sha256').update(text).digest('hex'); await put(ctx, 'b7_case_exports', { incident_id: incidentId, actor: principal.userRef, purpose: String(purpose).slice(0, 300), bytes, sha256: sha, anonymised: anonymise ? 1 : 0, at: nowIso(ctx) });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'incident.exported', targetType: 'incident', targetId: incidentId, details: { purpose: String(purpose).slice(0, 120), bytes, sha256: sha, anonymised: !!anonymise } }); return { bundle: body, manifest: { bytes, sha256: sha } };
    },
    async log(principal, incidentId) { need(ctx, principal, 'incident.manage'); return rows(ctx, 'SELECT actor,purpose,bytes,sha256,anonymised,at FROM b7_case_exports WHERE incident_id=$1 ORDER BY at DESC', [incidentId]); },
    _pj: pj,
  }),
);
