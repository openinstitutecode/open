import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-EVD-007', key: 'retentionPolicy', name: 'Evidence Retention Policies', status: 'built' },
  () => ({
    /** Retention class = evidence kind; the period comes from the frozen policy, so each exam type can differ. */
    until(session, kind, capturedAtMs) {
      const days = pj(session.policy_snapshot).evidence.retentionDays[kind];
      if (!Number.isFinite(days) || days < 1) throw new Error(`no retention period defined for ${kind}`);
      return { retentionClass: kind, days, retentionUntil: new Date(capturedAtMs + days * 86400000).toISOString() };
    },
  }),
);
