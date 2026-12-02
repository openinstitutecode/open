import { defineService } from '../../kernel/define.js';
import { EVENTS } from '../../kernel/events.js';

export default defineService(
  { code: 'PRO-RUL-005', key: 'classification', name: 'Technical Incident Classification', status: 'built' },
  () => ({
    /**
     * Separates equipment/connectivity problems from potential integrity concerns using the event catalogue.
     * An incident is `integrity_concern` only if at least one linked event is of category integrity/review or an
     * accepted AI indicator; otherwise it is `technical`.
     */
    classify(events) {
      const integrityTypes = events.filter((e) => ['integrity', 'review'].includes(e.category) || e.category === 'ai');
      const technical = events.filter((e) => e.category === 'technical');
      return {
        classification: integrityTypes.length ? 'integrity_concern' : 'technical',
        integrityEvents: integrityTypes.map((e) => e.type),
        technicalEvents: technical.map((e) => e.type),
      };
    },
    isTechnicalType: (type) => EVENTS[type]?.category === 'technical',
  }),
);
