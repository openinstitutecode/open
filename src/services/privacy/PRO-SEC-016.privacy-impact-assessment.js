import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, j, pj, uuid } from '../../kernel/util.js';

/** Features that carry enough privacy risk to need an approved assessment before an exam that uses them can start. */
export function highRiskFeatures(s) {
  const f = [];
  if (s.secondaryCamera.mode !== 'off') f.push('secondary_camera');
  if (s.microphone.mode !== 'off') f.push('audio');
  if (s.webcam.mode !== 'off' && (s.webcam.liveView || s.webcam.snapshotIntervalSec > 0)) f.push('webcam_images');
  if (s.screen.mode !== 'off') f.push('screen');
  if (s.ai.acceptClientIndicators) f.push('ai');
  return f;
}

export default defineService(
  { code: 'PRO-SEC-016', key: 'pia', name: 'Privacy Impact Assessment Gate', status: 'built',
    limitations: 'The privacy-impact gate blocks collection settings without a current approved assessment, and docs/PRIVACY.md has the template. Writing and approving the assessment is your Data Protection Officer\'s job.', },
  (ctx) => ({
    async prepare(principal, { scope = 'institution', features, risks, summary, reviewMonths = 12 }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'privacy.manage')) throw forbidden('privacy.manage required');
      if (!Array.isArray(features) || !features.length) throw badRequest('features[] required');
      if (!Array.isArray(risks) || !risks.length || risks.some((r) => !r.risk || !r.mitigation)) throw badRequest('Every risk needs a description and a mitigation');
      if (!summary || summary.length < 30) throw badRequest('A summary of at least 30 characters is required');
      const id = uuid();
      await ctx.db.query("INSERT INTO privacy_impact_assessments (id, institution_id, scope, features, risks, summary, status, prepared_by, review_due_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,'draft',$7,$8,$9)",
        [id, principal.inst, scope, j(features), j(risks), summary, principal.userRef, iso(ctx.clock.now() + reviewMonths * 30 * 86400000), ctx.nowIso()]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'pia.prepare', targetType: 'pia', targetId: id, details: { scope, features } });
      return { id, status: 'draft' };
    },
    async approve(principal, id) {
      if (!ctx.svc.rbac.hasPermission(principal, 'privacy.manage')) throw forbidden('privacy.manage required');
      const r = (await ctx.db.query('SELECT * FROM privacy_impact_assessments WHERE id=$1 AND institution_id=$2', [id, principal.inst])).rows[0];
      if (!r) throw notFound('assessment not found');
      if (r.prepared_by === principal.userRef) throw forbidden('The preparer cannot approve their own assessment', 'four_eyes');
      if (r.status !== 'draft') throw conflict(`Assessment is ${r.status}`);
      await ctx.db.query("UPDATE privacy_impact_assessments SET status='approved', approved_by=$1, approved_at=$2 WHERE id=$3", [principal.userRef, ctx.nowIso(), id]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'pia.approve', targetType: 'pia', targetId: id, details: {} });
      return { id, status: 'approved' };
    },
    /** Throws unless every high-risk feature this policy uses is covered by a current, approved PIA (institution-wide or for this exam). */
    async gate(institutionId, examId, settings) {
      if (!ctx.config.requirePia) return { ok: true, skipped: true };
      const need = highRiskFeatures(settings);
      if (!need.length) return { ok: true, features: [] };
      const rows = (await ctx.db.query("SELECT scope, features FROM privacy_impact_assessments WHERE institution_id=$1 AND status='approved' AND review_due_at > $2 AND scope IN ('institution', $3)", [institutionId, ctx.nowIso(), examId])).rows;
      const covered = new Set(rows.flatMap((r) => pj(r.features)));
      const missing = need.filter((f) => !covered.has(f));
      if (missing.length) throw conflict(`This examination collects ${missing.join(', ')} but no current approved privacy impact assessment covers it`, 'pia_required', { missing });
      return { ok: true, features: need };
    },
  }),
);
