import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj, sha256, stable } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-CORE-009', key: 'policySnapshot', name: 'Policy Versioning', status: 'built' },
  (ctx) => ({
    /**
     * Resolve inheritance (CORE-003), overlay accommodations (CORE-005), validate strictly (CORE-004) and
     * freeze the result with a content hash. The snapshot is stored on the session and never recomputed,
     * so later policy edits cannot change the rules an attempt was run under.
     */
    async build({ institutionId, examId, studentRef }) {
      const r = await ctx.svc.policyInheritance.resolve({ institutionId, examId, studentRef });
      const accs = await ctx.svc.accommodations.activeFor(institutionId, studentRef, examId);
      const overlay = ctx.svc.candidatePolicies.apply(r.settings, accs);
      const roll = await ctx.svc.rollout.apply(institutionId, examId, overlay.settings); // PRO-ADM-013: features held back for this exam group
      overlay.settings = roll.settings;
      const roles = ctx.svc.cameraRoles.apply(overlay.settings, examId); // PRO-2CAM-014: second camera restricted to selected examinations
      overlay.settings = roles.settings;
      if (roles.restricted) overlay.adjustments = [...(overlay.adjustments || []), { source: 'camera_roles', secondaryCamera: 'restricted_off_for_this_exam' }];
      if (roll.held.length) overlay.adjustments = [...(overlay.adjustments || []), { source: 'rollout', held: roll.held }];
      const problems = ctx.svc.featureToggles.validate(overlay.settings);
      const errors = problems.filter((p) => p.severity === 'error');
      if (errors.length) throw badRequest('Resolved policy is invalid; examination cannot start until it is fixed', errors, 'policy_invalid');
      await ctx.svc.pia.gate(institutionId, examId, overlay.settings); // PRO-SEC-016: high-risk collection needs an approved assessment
      const body = { settings: overlay.settings, profile: r.profile, policyRefs: r.policyRefs, rejectedOverrides: r.rejected, adjustments: overlay.adjustments };
      return {
        settings: overlay.settings,
        hash: sha256(stable(body)),
        sources: { refs: r.policyRefs, paths: r.sources, rejected: r.rejected, adjustments: overlay.adjustments },
        extraMinutes: overlay.extraMinutes,
        profile: r.profile,
        warnings: problems.filter((p) => p.severity === 'warning'),
        body,
      };
    },

    /** Detects tampering with the stored snapshot (hash recomputed from stored columns). */
    async verify(sessionId) {
      const s = (await ctx.db.query('SELECT policy_snapshot, policy_hash, policy_sources, profile FROM proctoring_sessions WHERE id = $1', [sessionId])).rows[0];
      if (!s) throw badRequest('unknown session');
      const sources = pj(s.policy_sources);
      const body = { settings: pj(s.policy_snapshot), profile: s.profile, policyRefs: sources.refs, rejectedOverrides: sources.rejected, adjustments: sources.adjustments };
      return { ok: sha256(stable(body)) === s.policy_hash };
    },
  }),
);
