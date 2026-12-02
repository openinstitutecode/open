import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

/** Default routing; override per exam with policy integrity.onFailure = { <failureType>: 'warn'|'pause'|'review' }. */
export const DEFAULT_ROUTES = {
  seb_failed: 'review', device_mismatch: 'pause', clock_drift: 'warn', fingerprint_changed: 'pause', duplicate_session: 'pause', replay_rejected: 'review', signature_invalid: 'review',
};

export default defineService(
  { code: 'PRO-INT-014', key: 'integrityFailure', name: 'Integrity Failure Workflow', status: 'built' },
  (ctx) => ({
    /**
     * Routes a detected integrity failure: always an integrity event (→ review alert); optionally a warning to the candidate,
     * or an automatic pause that does NOT count against the candidate's pause allowance. Nothing here is a finding.
     */
    async handle(session, { type, detail = {} }) {
      const route = (pj(session.policy_snapshot).integrity.onFailure || {})[type] || DEFAULT_ROUTES[type] || 'review';
      await ctx.record(session.id, { type: 'integrity_failure', payload: { failure: type, route, ...detail } });
      if (route === 'warn') {
        await ctx.svc.warnings.deliver(session.id, { templateKey: 'check_connection', message: 'A technical check on your session did not pass. If this continues an invigilator will contact you.', severity: 'info', sentBy: 'system' });
      } else if (route === 'pause') {
        const s = (await ctx.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [session.id])).rows[0];
        if (s.state === 'active') {
          await ctx.svc.pauseRules.begin(session.id, { kind: 'technical', countAgainstLimit: false });
          await ctx.db.query('UPDATE proctoring_sessions SET lock_reason=$1 WHERE id=$2', [`integrity:${type}`, session.id]);
        }
      }
      return { route };
    },
  }),
);
