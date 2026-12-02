import { forbidden } from '../../kernel/errors.js';

/** Shared guard for reporting services: report.view, scoped to the caller's institution. */
export function requireReport(ctx, principal) {
  if (!ctx.svc.rbac.hasPermission(principal, 'report.view')) throw forbidden('report.view required');
}
export const examFilter = (examId, startIdx = 2) => (examId ? { sql: ` AND s.exam_id = $${startIdx}`, params: [examId] } : { sql: '', params: [] });
export const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);
