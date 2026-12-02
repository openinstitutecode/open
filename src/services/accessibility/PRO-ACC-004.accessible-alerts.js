import { defineService } from '../../kernel/define.js';

const LABEL = { info: 'Information', low: 'Notice', medium: 'Important', high: 'Warning', critical: 'Urgent' };

export default defineService(
  { code: 'PRO-ACC-004', key: 'accessibleAlerts', name: 'Accessible Alerts', status: 'blackbox',
    limitations: 'Alerts and time warnings use ARIA live regions with text, symbol and colour, tested in Chromium (roles, labels, focus). Never tested with a real screen reader (NVDA, JAWS, VoiceOver, TalkBack).', },
  () => ({
    /** Text-first rendering contract: severity is a word, not a colour; urgency maps to aria-live. */
    format(w) {
      const sev = w.severity || 'info';
      return {
        id: w.id, text: `${LABEL[sev] || 'Information'}: ${w.message || w.text}`, severityLabel: LABEL[sev] || 'Information',
        ariaLive: ['high', 'critical'].includes(sev) ? 'assertive' : 'polite', requiresAcknowledgement: true, soundRequired: false, colourRequired: false, createdAt: w.createdAt,
      };
    },
  }),
);
