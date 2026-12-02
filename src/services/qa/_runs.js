import { badRequest, forbidden } from '../../kernel/errors.js';
import { j, ms, pj, uuid } from '../../kernel/util.js';

export const RESULTS = ['pass', 'fail', 'blocked', 'not_run'];
const str = (v, n) => typeof v === 'string' && v.trim() && v.length <= n;

/** Append-only QA run records shared by the testing features (SEB-019, QA-003/004/005/007/008/011, ACC-002/003). */
export async function record(ctx, principal, suite, subject, result, details = {}) {
  if (!ctx.svc.rbac.hasPermission(principal, 'qa.run')) throw forbidden('qa.run required');
  if (!RESULTS.includes(result)) throw badRequest(`result must be one of ${RESULTS.join(', ')}`);
  if (!subject || typeof subject !== 'object') throw badRequest('subject required');
  for (const [k, v] of Object.entries(subject)) if (!str(String(v), 120)) throw badRequest(`subject.${k} must be 1-120 characters`);
  const id = uuid();
  await ctx.db.query('INSERT INTO qa_runs (id, institution_id, suite, subject, result, details, run_by, run_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [id, principal.inst, suite, j(subject), result, j(details), principal.userRef, ctx.nowIso()]);
  await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'qa.record', targetType: 'qa_suite', targetId: suite, details: { subject, result } });
  return { id };
}
export async function list(ctx, principal, suite) {
  if (!ctx.svc.rbac.hasPermission(principal, 'qa.view') && !ctx.svc.rbac.hasPermission(principal, 'qa.run')) throw forbidden('qa.view required');
  return (await ctx.db.query('SELECT * FROM qa_runs WHERE institution_id=$1 AND suite=$2 ORDER BY run_at, id', [principal.inst, suite])).rows.map((r) => ({ id: r.id, subject: pj(r.subject, {}), result: r.result, details: pj(r.details, {}), runBy: r.run_by, runAt: ms(r.run_at) }));
}
/** Latest result per cell; `required` is a list of subjects that MUST have passed. */
export function coverage(runs, required, keyOf) {
  const latest = new Map(); for (const r of runs) latest.set(keyOf(r.subject), r);
  const cells = required.map((s) => { const r = latest.get(keyOf(s)); return { subject: s, result: r ? r.result : 'not_run', runAt: r?.runAt ?? null }; });
  const passed = cells.filter((c) => c.result === 'pass').length;
  return { cells, passed, total: cells.length, complete: passed === cells.length && cells.length > 0, missing: cells.filter((c) => c.result !== 'pass').map((c) => c.subject) };
}
export const product = (a, b) => a.flatMap((x) => b.map((y) => ({ ...x, ...y })));
