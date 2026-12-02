import { defineService } from '../../kernel/define.js';
import { need, can, incidentFor, linksOf, rows, put, nowIso, pseudo, audit } from './_b8.js';
import { ms, pj } from '../../kernel/util.js';

export const SECTIONS = ['summary', 'events', 'alerts', 'evidence', 'explanation', 'history', 'decisions'];

export default defineService(
  { code: 'PRO-B8-REV-003', key: 'b8RevWorkspace', name: 'Incident Review Workspace', status: 'ui_untested', limitations: 'The case bundle, pseudonymisation and view logging are tested through the API; the workspace page was NOT opened in a browser.' },
  (ctx) => ({
    /** One case, everything a reviewer may rely on, metadata only (evidence bytes are opened through the audited evidence path). Reviewers see a pseudonym; staff with incident.manage see the student reference. Every call is logged per section so access to the case file is itself reviewable (REV-009). */
    async open(p, incidentId, { sections = SECTIONS } = {}) {
      need(ctx, p, 'review.workspace'); const inc = await incidentFor(ctx, p, incidentId); const want = SECTIONS.filter((s) => sections.includes(s)); const out = { incidentId, sections: want }; const links = await linksOf(ctx, incidentId);
      if (want.includes('summary')) out.summary = { caseNo: inc.case_no, status: inc.status, classification: inc.classification, finding: inc.finding, examId: inc.exam_id, candidate: can(ctx, p, 'incident.manage') ? inc.student_ref : pseudo(ctx, inc.student_ref), openedAt: inc.created_at, explanationDueAt: inc.explanation_due_at, appealDueAt: inc.appeal_due_at, summaryText: inc.summary };
      if (want.includes('events')) { out.events = []; for (const l of links.filter((x) => x.ref_type === 'event')) { const e = (await rows(ctx, 'SELECT id,seq,type,category,severity,occurred_at,confidence FROM proctoring_events WHERE id=$1', [l.ref_id]))[0]; if (e) out.events.push({ id: e.id, seq: Number(e.seq), type: e.type, category: e.category, severity: e.severity, at: e.occurred_at, confidence: e.confidence }); } out.events.sort((a, b) => a.seq - b.seq); }
      if (want.includes('alerts')) { out.alerts = []; for (const l of links.filter((x) => x.ref_type === 'alert')) { const a = (await rows(ctx, 'SELECT id,rule_id,kind,severity,title,explanation,confidence,status FROM proctoring_alerts WHERE id=$1', [l.ref_id]))[0]; if (a) out.alerts.push({ id: a.id, rule: a.rule_id, kind: a.kind, severity: a.severity, title: a.title, explanation: pj(a.explanation, {}), confidence: a.confidence, status: a.status, advisory: a.kind === 'ai_indicator' ? 'An AI indicator is a prompt to look, never a finding.' : undefined }); } }
      if (want.includes('evidence')) { out.evidence = []; for (const l of links.filter((x) => x.ref_type === 'evidence')) { const e = (await rows(ctx, 'SELECT id,kind,mime,size_bytes,state,captured_at FROM proctoring_evidence WHERE id=$1', [l.ref_id]))[0]; if (e) out.evidence.push({ id: e.id, kind: e.kind, mime: e.mime, sizeBytes: Number(e.size_bytes || 0), state: e.state, capturedAt: e.captured_at }); } }
      if (want.includes('explanation')) out.explanation = (await rows(ctx, "SELECT actor,rationale,created_at FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind='explanation' ORDER BY created_at", [incidentId])).map((r) => ({ text: r.rationale, at: r.created_at }));
      if (want.includes('history')) out.history = (await ctx.svc.caseAudit.history(incidentId)).map((h) => ({ kind: h.kind, role: h.role, outcome: h.outcome, rationale: h.rationale, at: h.at }));
      if (want.includes('decisions')) out.decisions = (await rows(ctx, 'SELECT version,finding,consequence,rationale,supersedes,change_reason,created_at FROM b5_decisions WHERE incident_id=$1 ORDER BY version', [incidentId])).map((d) => ({ ...d, version: Number(d.version), at: ms(d.created_at) }));
      for (const s of want) await put(ctx, 'b8_workspace_views', { incident_id: incidentId, viewer: p.userRef, section: s, at: nowIso(ctx) }); await audit(ctx, p, 'review.workspace.open', 'incident', incidentId, { sections: want });
      return out;
    },
    async views(p, incidentId) { need(ctx, p, 'review.workspace', 'audit.view'); await incidentFor(ctx, p, incidentId); return rows(ctx, 'SELECT viewer, section, at FROM b8_workspace_views WHERE incident_id=$1 ORDER BY at DESC, id LIMIT 500', [incidentId]); },
  }),
);
