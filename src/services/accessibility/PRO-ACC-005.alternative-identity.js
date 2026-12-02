import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-ACC-005', key: 'alternativeIdentity', name: 'Alternative Identity Verification', status: 'built' },
  (ctx) => ({
    /**
     * For a candidate with an approved camera_alternative_id accommodation (the frozen policy then has identity.alternative = true and no photo/live-camera
     * methods): staff verify identity another way (in person, by phone with a registrar, with a known staff member present) and record how.
     * The result is a normal human-decided identity check, appealable like any other (PRO-ID-010).
     */
    async open(principal, sessionId) {
      await ctx.svc.rbac.authorize(principal, 'identity.review', { sessionId });
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      if (!pj(s.policy_snapshot).identity.alternative) throw conflict('This candidate has no approved alternative identity verification', 'no_accommodation');
      return { checkId: await ctx.svc.identityStatus.open(s, 'alternative'), status: 'pending' };
    },
    async complete(principal, sessionId, { checkId, status, how, notes }) {
      if (!['in_person', 'registrar_phone', 'known_staff_present'].includes(how)) throw badRequest('how must be in_person, registrar_phone or known_staff_present');
      const chk = (await ctx.db.query("SELECT id FROM identity_checks WHERE id=$1 AND session_id=$2 AND method='alternative'", [checkId, sessionId])).rows[0];
      if (!chk) throw conflict('No alternative identity check with that id', 'no_such_check');
      return ctx.svc.identityStatus.decide(principal, sessionId, checkId, { status, notes: `[${how}] ${notes || ''}`.trim() });
    },
  }),
);
