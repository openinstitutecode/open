import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';

export const KNOWN = ['none', 'warning', 'refer_for_review', 'refer_to_disciplinary', 'invalidate_attempt_recommendation'];

export default defineService(
  { code: 'PRO-RUL-014', key: 'consequences', name: 'Policy-Based Consequences', status: 'built' },
  (ctx) => ({
    /**
     * A consequence may only be RECOMMENDED if the examination's frozen policy lists it as allowed. Recommendations
     * go to the academic authority; this service never changes marks or results (PRO-INTG-008).
     */
    async validate(sessionId, consequence) {
      if (!KNOWN.includes(consequence)) throw conflict(`Unknown consequence "${consequence}"`, 'bad_consequence');
      if (consequence === 'none') return true;
      const s = (await ctx.db.query('SELECT policy_snapshot FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const allowed = pj(s.policy_snapshot).consequences?.allowed || [];
      if (!allowed.includes(consequence)) throw conflict(`"${consequence}" is not authorised by this examination's policy`, 'consequence_not_authorised');
      return true;
    },
  }),
);
