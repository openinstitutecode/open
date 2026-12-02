import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { rows } from './_util.js';
import { iso, ms } from '../../kernel/util.js';

export const HEARTBEAT_LOST_MS = 90000;
const LIVE = "('admitted','active','paused','locked')";

export default defineService(
  { code: 'PRO-B7-SUP-001', key: 'b7SupQueue', name: 'Support Queue', status: 'blackbox', limitations: 'The queue service (the lists, ordering and limited view) is tested through the API. The browser page (public/app/support.html) was NOT opened in a browser: layout, keyboard and screen-reader behaviour are untested.' },
  (ctx) => ({
    /** Everything that needs a support person, one list, most urgent first: sessions with a lost heartbeat, open interruptions, unresolved device or permission problems, recovery requests waiting for a decision, and open engineering escalations. Each item says why and how long it has waited. */
    async list(principal) {
      if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); const now = ctx.clock.now(); const items = []; const inst = principal.inst;
      for (const s of await rows(ctx, `SELECT id,exam_id,student_ref,last_heartbeat_at FROM proctoring_sessions WHERE institution_id=$1 AND state IN ${LIVE} AND last_heartbeat_at IS NOT NULL AND last_heartbeat_at < $2`, [inst, iso(now - HEARTBEAT_LOST_MS)])) items.push({ kind: 'heartbeat_lost', priority: 1, sessionId: s.id, examId: s.exam_id, studentRef: s.student_ref, waitingMs: now - ms(s.last_heartbeat_at), summary: 'Connection lost' });
      for (const i of await rows(ctx, `SELECT i.id,i.session_id,i.kind,i.started_at,s.exam_id,s.student_ref FROM session_interruptions i JOIN proctoring_sessions s ON s.id=i.session_id WHERE s.institution_id=$1 AND i.ended_at IS NULL`, [inst])) items.push({ kind: 'interruption_open', priority: 2, sessionId: i.session_id, examId: i.exam_id, studentRef: i.student_ref, waitingMs: now - ms(i.started_at), summary: `Interruption: ${i.kind}` });
      for (const p of await rows(ctx, "SELECT p.session_id,p.device_kind,p.error_name,p.attempts,p.state,p.at,s.exam_id,s.student_ref FROM b7_perm_recovery p JOIN proctoring_sessions s ON s.id=p.session_id WHERE s.institution_id=$1 AND p.state<>'resolved'", [inst])) items.push({ kind: 'device_problem', priority: p.state === 'escalated' ? 1 : 3, sessionId: p.session_id, examId: p.exam_id, studentRef: p.student_ref, waitingMs: now - ms(p.at), summary: `${p.device_kind}: ${p.error_name}${p.state === 'escalated' ? ' (needs help)' : ''}` });
      for (const g of await rows(ctx, "SELECT g.id,g.session_id,g.kind,g.requested_at,s.exam_id,s.student_ref FROM b7_recovery_grants g JOIN proctoring_sessions s ON s.id=g.session_id WHERE s.institution_id=$1 AND g.status='requested'", [inst])) items.push({ kind: 'recovery_waiting', priority: 2, sessionId: g.session_id, examId: g.exam_id, studentRef: g.student_ref, waitingMs: now - ms(g.requested_at), summary: `Recovery requested: ${g.kind}`, grantId: g.id });
      for (const e of await rows(ctx, "SELECT id,ticket_ref,session_id,severity,summary,created_at FROM b7_support_escalations WHERE status<>'resolved'")) items.push({ kind: 'escalation_open', priority: e.severity === 'critical' ? 1 : 4, sessionId: e.session_id, ticketRef: e.ticket_ref, waitingMs: now - ms(e.created_at), summary: `Escalated (${e.severity}): ${e.summary}`, escalationId: e.id });
      items.sort((a, b) => a.priority - b.priority || b.waitingMs - a.waitingMs); return { count: items.length, items, byKind: items.reduce((a, x) => ({ ...a, [x.kind]: (a[x.kind] || 0) + 1 }), {}) };
    },
  }),
);
