import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';
import { clone, j, pj, setPath } from '../../kernel/util.js';

/** Features that can be held back and what holding one back does to a policy. */
export const FLAGGABLE = {
  secondary_camera: [['secondaryCamera.mode', 'off']],
  audio: [['microphone.mode', 'off'], ['microphone.liveMonitoring', false]],
  screen: [['screen.mode', 'off'], ['screen.recording', false]],
  ai_indicators: [['ai.acceptClientIndicators', false]],
  live_view: [['webcam.liveView', false]],
};

export default defineService(
  { code: 'PRO-ADM-013', key: 'rollout', name: 'Feature Rollout Controls', status: 'built' },
  (ctx) => ({
    async set(principal, feature, { mode, examIds = [] }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'rollout.manage')) throw forbidden('rollout.manage required');
      if (!FLAGGABLE[feature]) throw badRequest(`feature must be one of ${Object.keys(FLAGGABLE).join(', ')}`);
      if (!['off', 'cohort', 'on'].includes(mode)) throw badRequest('mode must be off, cohort or on');
      if (mode === 'cohort' && !examIds.length) throw badRequest('cohort mode needs examIds[]');
      const cur = (await ctx.db.query('SELECT 1 FROM rollout_flags WHERE feature_code=$1 AND institution_id=$2', [feature, principal.inst])).rows[0];
      if (cur) await ctx.db.query('UPDATE rollout_flags SET mode=$1, cohort=$2, updated_by=$3, updated_at=$4 WHERE feature_code=$5 AND institution_id=$6', [mode, j({ examIds }), principal.userRef, ctx.nowIso(), feature, principal.inst]);
      else await ctx.db.query('INSERT INTO rollout_flags (feature_code, institution_id, mode, cohort, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5,$6)', [feature, principal.inst, mode, j({ examIds }), principal.userRef, ctx.nowIso()]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'rollout.set', targetType: 'feature', targetId: feature, details: { mode, examIds } });
      return { feature, mode, examIds };
    },
    /** No flag row = enabled (rollout controls only ever HOLD BACK a feature; they cannot switch one on that policy has not asked for). */
    async enabled(institutionId, feature, examId) {
      const r = (await ctx.db.query('SELECT mode, cohort FROM rollout_flags WHERE feature_code=$1 AND institution_id=$2', [feature, institutionId])).rows[0];
      if (!r || r.mode === 'on') return true;
      if (r.mode === 'off') return false;
      return (pj(r.cohort).examIds || []).includes(examId);
    },
    /** Applied when a policy snapshot is built: held-back features are forced off and the exam record says so. */
    async apply(institutionId, examId, settings) {
      const out = clone(settings); const held = [];
      for (const [feature, sets] of Object.entries(FLAGGABLE)) {
        if (await this.enabled(institutionId, feature, examId)) continue;
        for (const [path, value] of sets) setPath(out, path, value);
        held.push(feature);
      }
      return { settings: out, held };
    },
    async list(institutionId) {
      return (await ctx.db.query('SELECT feature_code, mode, cohort, updated_by, updated_at FROM rollout_flags WHERE institution_id=$1', [institutionId])).rows.map((r) => ({ feature: r.feature_code, mode: r.mode, ...pj(r.cohort), updatedBy: r.updated_by }));
    },
  }),
);
