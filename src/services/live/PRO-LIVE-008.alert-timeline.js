import { defineService } from '../../kernel/define.js';

const TYPES = new Set(['alert', 'warning', 'interruption']);
const REVIEW_EVENTS = new Set(['incident_opened', 'threshold_exceeded', 'session_locked', 'session_paused', 'session_resumed', 'session_terminated', 'emergency_interruption', 'duplicate_session', 'integrity_failure']);

export default defineService(
  { code: 'PRO-LIVE-008', key: 'alertTimeline', name: 'Alert Timeline', status: 'built' },
  (ctx) => ({
    /** The invigilator's chronological view: alerts, warnings sent, interruptions and review-relevant events — without the full telemetry stream. */
    async build(principal, sessionId) {
      const all = await ctx.svc.timeline.build(principal, sessionId, { includeNotes: false });
      return all.filter((i) => TYPES.has(i.type) || (i.type === 'event' && REVIEW_EVENTS.has(i.subtype)));
    },
  }),
);
