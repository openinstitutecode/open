import { defineService } from '../../kernel/define.js';
import { need, rows, one, LIVE_STATES, marks } from './_b8.js';
import { ms } from '../../kernel/util.js';
import { signalsFor } from './_attention.js';

export const UNATTENDED_ALERT_MS = 300000;
export default defineService(
  { code: 'PRO-B8-INV-027', key: 'b8InvOversight', name: 'Supervisor Oversight Dashboard', status: 'ui_untested', limitations: 'Coverage, unattended-alert and open-escalation detection are tested through the API; the page was NOT opened in a browser.' },
  (ctx) => ({
    /** For an exam: who is not covered by anyone, which serious alerts have waited too long, and what is escalated. */
    async exam(p, examId) {
      need(ctx, p, 'oversight.view'); const ex = await one(ctx, 'SELECT exam_id,title FROM portal_exams WHERE exam_id=$1 AND institution_id=$2', [examId, p.inst]); if (!ex) return { examId, found: false }; const sessions = await rows(ctx, `SELECT * FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2 AND state IN (${marks(LIVE_STATES, 3)})`, [examId, p.inst, ...LIVE_STATES]); const ids = sessions.map((s) => s.id); const sig = await signalsFor(ctx, sessions);
      const assigned = new Set(ids.length ? (await rows(ctx, `SELECT session_id FROM invigilator_assignments WHERE ended_at IS NULL AND session_id IN (${marks(ids)})`, ids)).map((r) => r.session_id) : []); const unassigned = sessions.filter((s) => !assigned.has(s.id)).map((s) => ({ sessionId: s.id, studentRef: s.student_ref, state: s.state }));
      const now = ctx.clock.now(); const stale = ids.length ? (await rows(ctx, `SELECT id,session_id,severity,title,created_at FROM proctoring_alerts WHERE status='open' AND severity IN ('high','critical') AND session_id IN (${marks(ids)})`, ids)).filter((a) => now - ms(a.created_at) > UNATTENDED_ALERT_MS).map((a) => ({ alertId: a.id, sessionId: a.session_id, severity: a.severity, title: a.title, waitingMs: now - ms(a.created_at) })) : [];
      const esc = ids.length ? await rows(ctx, `SELECT id,session_id,to_role,severity,status,created_at FROM b8_escalations WHERE status<>'resolved' AND session_id IN (${marks(ids)})`, ids) : []; const handover = ids.length ? (await rows(ctx, `SELECT session_id,handover_note FROM invigilator_assignments WHERE ended_at IS NOT NULL AND handover_note IS NOT NULL AND session_id IN (${marks(ids)}) ORDER BY ended_at DESC LIMIT 20`, ids)).length : 0;
      return { examId, found: true, title: ex.title, liveSessions: sessions.length, coverage: { assigned: sessions.length - unassigned.length, unassigned }, unattendedSeriousAlerts: stale, escalationsOpen: esc.map((e) => ({ id: e.id, sessionId: e.session_id, toRole: e.to_role, severity: e.severity, status: e.status, waitingMs: now - ms(e.created_at) })), bands: { critical: [...sig.values()].filter((g) => g.band === 'critical').length, attention: [...sig.values()].filter((g) => g.band === 'attention').length }, recentHandovers: handover, needsAction: unassigned.length > 0 || stale.length > 0 || esc.some((e) => e.status === 'open') };
    },
  }),
);
