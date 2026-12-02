import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { attest } from '../../kernel/attest.js';

const norm = (s) => String(s).toUpperCase().replace(/[\s\-_/.]/g, '');

export default defineService(
  { code: 'PRO-ID-003', key: 'studentIdVerification', name: 'Student ID Verification', status: 'built', },
  (ctx) => ({
    async verify(principal, sessionId, checkId, { cardNumber, photoMatches, cardLooksGenuine, notes = '' }) {
      await ctx.svc.rbac.authorize(principal, 'identity.review', { sessionId });
      if (typeof cardNumber !== 'string' || !cardNumber.trim() || cardNumber.length > 40) throw badRequest('cardNumber (as printed on the card) required');
      if (typeof photoMatches !== 'boolean' || typeof cardLooksGenuine !== 'boolean') throw badRequest('photoMatches and cardLooksGenuine must be true or false');
      const chk = (await ctx.db.query("SELECT * FROM identity_checks WHERE id=$1 AND session_id=$2 AND method='photo_review'", [checkId, sessionId])).rows[0];
      if (!chk || !chk.evidence_id) throw conflict('The candidate has not submitted an ID image for this check', 'no_id_image');
      const s = (await ctx.db.query('SELECT student_ref FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const numberMatches = norm(cardNumber) === norm(s.student_ref);
      const pass = numberMatches && photoMatches && cardLooksGenuine;
      const why = [!numberMatches && 'number does not match the roster', !photoMatches && 'photo does not match the candidate', !cardLooksGenuine && 'card does not look genuine'].filter(Boolean).join('; ');
      await attest(ctx, sessionId, 'student_id_check', principal.userRef, { numberMatches, photoMatches, cardLooksGenuine, checkId });
      const r = await ctx.svc.identityStatus.decide(principal, sessionId, checkId, { status: pass ? 'passed' : 'failed', notes: pass ? (notes || 'ID card verified by reviewer') : `${why}. ${notes}`.trim() });
      return { ...r, numberMatches, appealable: !pass };
    },
  }),
);
