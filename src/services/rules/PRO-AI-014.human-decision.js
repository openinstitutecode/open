import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';

const HUMAN_ROLES = ['exam_officer', 'supervisor', 'reviewer', 'invigilator'];

export default defineService(
  { code: 'PRO-AI-014', key: 'humanDecision', name: 'Human Decision Requirement', status: 'built' },
  () => ({
    /**
     * Guard used by every path that records a finding or consequence: the actor must be an authenticated human
     * principal holding a reviewing role. Service/system actors and alert-only provenance can never establish
     * misconduct or impose a penalty.
     */
    assertHuman(principal, action) {
      if (!principal || principal.userRef === 'system' || principal.roles.includes('service')) throw forbidden(`${action} requires a human decision`, 'human_decision_required');
      if (!principal.roles.some((r) => HUMAN_ROLES.includes(r))) throw forbidden(`${action} requires a reviewing role`, 'human_decision_required');
      return true;
    },
  }),
);
