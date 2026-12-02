import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-INT-009', key: 'serverTiming', name: 'Server-Side Timing', status: 'built' },
  (ctx) => ({
    /** Deadline = start + duration + approved extra minutes + total time spent paused. Only server clocks are used. */
    computeDeadline({ startedAt, durationMinutes, extraMinutes = 0, pausedTotalMs = 0, pausedAt = null }) {
      const open = pausedAt ? ctx.clock.now() - ms(pausedAt) : 0; // an in-progress pause also extends the deadline
      return ms(startedAt) + (durationMinutes + extraMinutes) * 60000 + pausedTotalMs + open;
    },

    /** Window rules for entering/starting: exam open, not closed, within late-entry allowance. */
    entryWindow(exam, settings, at = ctx.clock.now()) {
      const opens = ms(exam.opens_at), closes = ms(exam.closes_at);
      if (at < opens) return { ok: false, reason: 'not_open_yet', opensAt: opens };
      const lastStart = Math.min(closes, opens + settings.session.lateEntryMin * 60000);
      if (at > lastStart) return { ok: false, reason: 'late_entry_closed', lastStart };
      return { ok: true };
    },

    /** Remaining ms for an active/paused session (never negative). */
    remaining(session) {
      if (!session.deadline_at) return null;
      const effective = session.paused_at ? ms(session.deadline_at) + (ctx.clock.now() - ms(session.paused_at)) : ms(session.deadline_at);
      return Math.max(0, effective - ctx.clock.now());
    },
    expired(session) {
      return session.deadline_at !== null && session.state === 'active' && ms(session.deadline_at) < ctx.clock.now();
    },
  }),
);
