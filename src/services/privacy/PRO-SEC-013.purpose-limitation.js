import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';

/** Each purpose code lists the roles that may invoke it. Anything else (e.g. staff performance monitoring, marketing) has no code and is refused. */
export const PURPOSES = {
  integrity_review: ['invigilator', 'supervisor', 'reviewer', 'exam_officer'],
  appeal: ['reviewer', 'exam_officer'],
  technical_support: ['support', 'supervisor', 'invigilator'],
  legal: ['exam_officer', 'admin'],
  privacy_request: ['admin'],
  audit: ['admin'],
};

export default defineService(
  { code: 'PRO-SEC-013', key: 'purposeLimitation', name: 'Purpose Limitation', status: 'built' },
  () => ({
    /**
     * Evidence access/export must declare "<purpose_code>: <free-text reason ≥ 5 chars>". The code must be an allowed purpose for the caller's role;
     * the access log stores the purpose, so use for anything else is both blocked and visible in audits.
     */
    parse(purpose) {
      const m = /^([a-z_]+):\s*(.{5,})$/s.exec(String(purpose || '').trim());
      if (!m) throw badRequest(`purpose must look like "<code>: <reason>" with code one of ${Object.keys(PURPOSES).join(', ')}`, null, 'purpose_required');
      if (!PURPOSES[m[1]]) throw forbidden(`"${m[1]}" is not an approved use of proctoring evidence`, 'purpose_not_permitted');
      return { code: m[1], reason: m[2].trim() };
    },
    assertAllowed(principal, purpose) {
      const p = this.parse(purpose);
      if (!principal.roles.some((r) => PURPOSES[p.code].includes(r))) throw forbidden(`Your role may not use evidence for "${p.code}"`, 'purpose_not_permitted');
      return p;
    },
  }),
);
