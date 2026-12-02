import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, j, ms, pj, uuid } from '../../kernel/util.js';

/** Allowed accommodation kinds and their parameter validators. Unknown kinds/params are rejected. */
export const KINDS = {
  extra_time: (p) => (Number.isInteger(p.extraMinutes) && p.extraMinutes > 0 && p.extraMinutes <= 480) || 'extraMinutes must be an integer 1-480',
  pause_allowance: (p) => (Number.isInteger(p.extraPauses) && p.extraPauses >= 0 && p.extraPauses <= 5 && Number.isInteger(p.extraMinutes ?? 0)) || 'extraPauses 0-5 required',
  audio_exempt: (p) => (typeof p.reason === 'string' && p.reason.length >= 5) || 'reason required',
  camera_alternative_id: (p) => (typeof p.reason === 'string' && p.reason.length >= 5) || 'reason required',
  assistive_tech: (p) => (Array.isArray(p.software) && p.software.length > 0 && p.software.every((s) => typeof s === 'string')) || 'software[] required',
  vm_exception: (p) => (typeof p.reason === 'string' && p.reason.length >= 5) || 'reason required',
  low_bandwidth_forced: () => true,
  alternative_route: (p) => (typeof p.reason === 'string' && p.reason.length >= 5) || 'reason required',
  language: (p) => ['en', 'sw'].includes(p.locale) || 'locale must be en or sw',
};

export default defineService(
  { code: 'PRO-ACC-001', key: 'accommodations', name: 'Accessibility Accommodations', status: 'built' },
  (ctx) => ({
    async request(principal, { studentRef, examId = null, kind, params = {}, validFrom = null, validTo = null }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'accommodation.manage')) throw forbidden('accommodation.manage required');
      const check = KINDS[kind];
      if (!check) throw badRequest(`Unknown accommodation kind "${kind}"`);
      const ok = check(params);
      if (ok !== true) throw badRequest(`Invalid params for ${kind}: ${ok}`);
      const id = uuid();
      await ctx.db.query(
        `INSERT INTO proctoring_accommodations (id, institution_id, student_ref, exam_id, kind, params, status, valid_from, valid_to, requested_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,'pending',$7,$8,$9,$10)`,
        [id, principal.inst, studentRef, examId, kind, j(params), validFrom && iso(ms(validFrom)), validTo && iso(ms(validTo)), principal.userRef, ctx.nowIso()],
      );
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'accommodation.request', targetType: 'accommodation', targetId: id, details: { studentRef, examId, kind } });
      return { id, status: 'pending' };
    },

    /** Four-eyes control: the approver must hold accommodation.approve and may not be the requester. */
    async approve(principal, id) {
      if (!ctx.svc.rbac.hasPermission(principal, 'accommodation.approve')) throw forbidden('accommodation.approve required');
      const a = (await ctx.db.query('SELECT * FROM proctoring_accommodations WHERE id = $1 AND institution_id = $2', [id, principal.inst])).rows[0];
      if (!a) throw notFound('accommodation not found');
      if (a.requested_by === principal.userRef) throw forbidden('Requester cannot approve their own accommodation', 'four_eyes');
      if (a.status !== 'pending') throw conflict(`Accommodation is already ${a.status}`);
      await ctx.db.query("UPDATE proctoring_accommodations SET status='approved', approved_by=$1 WHERE id=$2", [principal.userRef, id]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'accommodation.approve', targetType: 'accommodation', targetId: id, details: { kind: a.kind, studentRef: a.student_ref } });
      return { id, status: 'approved' };
    },

    async revoke(principal, id, reason) {
      if (!ctx.svc.rbac.hasPermission(principal, 'accommodation.approve')) throw forbidden('accommodation.approve required');
      if (!reason) throw badRequest('reason required');
      const r = await ctx.db.query("UPDATE proctoring_accommodations SET status='revoked' WHERE id=$1 AND institution_id=$2 AND status<>'revoked'", [id, principal.inst]);
      if (!r.rowCount) throw notFound('accommodation not found or already revoked');
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'accommodation.revoke', targetType: 'accommodation', targetId: id, details: { reason } });
      return { id, status: 'revoked' };
    },

    /** Approved accommodations for a candidate that apply to this exam at time `at`. */
    async activeFor(institutionId, studentRef, examId, at = ctx.clock.now()) {
      const rows = (await ctx.db.query("SELECT * FROM proctoring_accommodations WHERE institution_id=$1 AND student_ref=$2 AND status='approved'", [institutionId, studentRef])).rows;
      return rows
        .filter((a) => (!a.exam_id || a.exam_id === examId) && (!a.valid_from || ms(a.valid_from) <= at) && (!a.valid_to || ms(a.valid_to) >= at))
        .map((a) => ({ id: a.id, kind: a.kind, params: pj(a.params, {}) }));
    },
  }),
);
