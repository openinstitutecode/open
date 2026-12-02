import net from 'node:net';
import { forbidden, notFound } from '../../kernel/errors.js';
import { one, rows } from './_util.js';
import { pj } from '../../kernel/util.js';

/** What support may see of a session. Deliberately absent: risk score and breakdown, policy, incidents, alerts, evidence, reviewer notes. */
export const maskIp = (ip) => { if (!ip) return null; if (net.isIPv4(ip)) return `${ip.split('.').slice(0, 2).join('.')}.x.x`; if (net.isIPv6(ip)) { const normalized = ip.toLowerCase(); if (normalized.startsWith('::')) return '::x'; return `${normalized.split(':').filter(Boolean).slice(0, 2).join(':')}::x`; } return null; };
export function limited(s) { return { id: s.id, examId: s.exam_id, studentRef: s.student_ref, attemptNo: Number(s.attempt_no), state: s.state, admittedAt: s.admitted_at, startedAt: s.started_at, deadlineAt: s.deadline_at, pausedAt: s.paused_at, lastHeartbeatAt: s.last_heartbeat_at, submittedAt: s.submitted_at, closedAt: s.closed_at, network: maskIp(s.client_ip), userAgent: s.user_agent ? String(s.user_agent).slice(0, 120) : null }; }

/** Loads one session for a support principal, inside their institution. Anything else is "not found" (no existence leak across institutions). */
export async function sessionFor(ctx, principal, sessionId) {
  if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required');
  const s = await one(ctx, 'SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId]); if (!s || s.institution_id !== principal.inst) throw notFound('No such session'); return s;
}
export const preflightOf = (s) => pj(s.preflight, {});
export const recent = (ctx, sql, p) => rows(ctx, sql, p);
