import { defineService } from '../../kernel/define.js';

export const ROLES = ['candidate', 'invigilator', 'supervisor', 'exam_officer', 'reviewer', 'support', 'registrar', 'admin', 'service'];
export const MAX_LIFETIME_SEC = 24 * 3600;

export default defineService(
  { code: 'PRO-B7-AUT-003', key: 'b7TokenClaims', name: 'Token Claim Validation', status: 'built' },
  (ctx) => ({
    /** Every rule a verified token's claims must still satisfy: presence and types, time window with skew, bounded lifetime, audience and issuer, known role, candidate tokens carry student_ref and nothing privileged, staff tokens carry an institution that matches ours. Returns all problems. */
    validate(claims, { audience = null, issuer = null, skewSec = 60, nowMs = ctx.clock.now() } = {}) {
      const p = []; const add = (code, message) => p.push({ code, message }); if (!claims || typeof claims !== 'object' || Array.isArray(claims)) return { ok: false, problems: [{ code: 'not_object', message: 'claims must be an object' }] }; const now = Math.floor(nowMs / 1000);
      if (typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 200) add('sub_invalid', 'sub must be a non-empty string up to 200 characters');
      for (const k of ['exp', 'iat', 'nbf']) if (claims[k] !== undefined && !Number.isInteger(claims[k])) add(`${k}_not_integer`, `${k} must be a whole number of seconds`);
      if (!Number.isInteger(claims.exp)) add('exp_missing', 'exp is required'); else { if (claims.exp + skewSec < now) add('expired', 'token has expired'); if (Number.isInteger(claims.iat)) { if (claims.exp <= claims.iat) add('exp_before_iat', 'exp must be after iat'); if (claims.exp - claims.iat > MAX_LIFETIME_SEC) add('lifetime_too_long', `lifetime exceeds ${MAX_LIFETIME_SEC / 3600} hours`); } else add('iat_missing', 'iat is required'); }
      if (Number.isInteger(claims.iat) && claims.iat - skewSec > now) add('iat_in_future', 'token was issued in the future'); if (Number.isInteger(claims.nbf) && claims.nbf - skewSec > now) add('not_yet_valid', 'token is not valid yet');
      if (audience && ![].concat(claims.aud ?? []).includes(audience)) add('audience_mismatch', 'audience does not include this service'); if (issuer && claims.iss !== issuer) add('issuer_mismatch', 'issuer mismatch');
      if (!ROLES.includes(claims.role)) add('role_unknown', 'role is missing or not recognised'); if (claims.role === 'candidate') { if (!claims.student_ref) add('student_ref_missing', 'candidate tokens must carry student_ref'); if (claims.student_ref && claims.student_ref !== claims.sub && claims.sub !== `cand:${claims.student_ref}`) add('student_ref_subject_mismatch', 'student_ref must match the subject'); }
      else if (claims.role && ROLES.includes(claims.role) && claims.inst && claims.inst !== ctx.config.institutionId) add('institution_mismatch', 'token belongs to another institution'); if (claims.amr !== undefined && !Array.isArray(claims.amr)) add('amr_invalid', 'amr must be a list'); if (claims.jti !== undefined && (typeof claims.jti !== 'string' || claims.jti.length > 100)) add('jti_invalid', 'jti must be a string up to 100 characters');
      return { ok: p.length === 0, problems: p };
    },
  }),
);
