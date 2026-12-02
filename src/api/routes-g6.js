import { badRequest } from '../kernel/errors.js';

/** Batch G6 routes: review turnaround tiers and the invigilator staffing plan. Shape checks only; every rule lives in the feature services. */
export function addG6Routes(add, ctx) {
  const S = ctx.svc;
  const P = '/v1/g6';
  const jwt = (method, path, perm, handler, extra = {}) => add(method, `${P}${path}`, { auth: 'jwt', perm, ...extra }, handler);
  const body = (x) => {
    if (!x.body || typeof x.body !== 'object') throw badRequest('A JSON body is required');
    return x.body;
  };

  // Review turnaround
  jwt('GET', '/turnaround', 'turnaround.view', async (x) => S.g6ReviewTurnaround.board(x.principal, { examId: x.query.examId || null }), { query: { examId: { type: 'string' } } });
  jwt('PUT', '/turnaround/exams/:examId/tier', 'turnaround.manage', async (x) => S.g6ReviewTurnaround.setTier(x.principal, x.params.examId, body(x)));
  jwt('GET', '/turnaround/exams/:examId/history', 'turnaround.view', async (x) => S.g6ReviewTurnaround.history(x.principal, x.params.examId));

  // Staffing plan
  jwt('GET', '/staffing', 'staffing.view', async (x) => S.g6StaffingPlan.plan(x.principal, { days: x.query.days ? Number(x.query.days) : 7 }), { query: { days: { type: 'int', min: 1, max: 60 } } });
  jwt('PUT', '/staffing/exams/:examId/target', 'staffing.manage', async (x) => S.g6StaffingPlan.setTarget(x.principal, x.params.examId, body(x)));
  jwt('POST', '/staffing/exams/:examId/staff', 'staffing.manage', async (x) => S.g6StaffingPlan.addStaff(x.principal, x.params.examId, body(x)));
  // the person is a query value, not a path part: names contain spaces, which path parameters refuse
  jwt('DELETE', '/staffing/exams/:examId/staff', 'staffing.manage', async (x) => S.g6StaffingPlan.removeStaff(x.principal, x.params.examId, String(x.query.person || '')), { query: { person: { type: 'string' } } });
}
