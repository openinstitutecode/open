import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-RUL-015', key: 'nonPunitive', name: 'Non-Punitive Technical Recovery', status: 'built' },
  () => ({
    /**
     * A technical-only case (camera/connectivity/SEB launch problems) can end only as technically_invalid,
     * unsubstantiated or inconclusive. It can never be "substantiated" misconduct.
     */
    guardFinding(incident, finding) {
      if (incident.classification === 'technical' && finding === 'substantiated') {
        throw conflict('A technical incident cannot be substantiated as misconduct. Reclassify only by linking integrity evidence.', 'technical_not_misconduct');
      }
    },
  }),
);
