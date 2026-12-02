import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B5-NOT-020', key: 'b5NotifFallback', name: 'Fallback-Channel Policy', status: 'built' },
  (ctx) => ({
    /** Next channel to try after `failedCode`, never one the purpose/consent rules would not allow in the first place, and never after a permanent invalid-recipient failure on the same contact. */
    next(row, failed) {
      if (failed.code === 'invalid_recipient') return null;
      const tried = new Set(JSON.parse(row.channels_tried || '[]')); const P = ctx.svc.b5NotifTemplates.PURPOSES[row.purpose];
      const allowed = ctx.svc.b5NotifChannels.select({ recipientKind: row.recipient_kind, purpose: row.purpose, templateChannels: P.channels, consent: !!Number(row.consent) });
      return allowed.channels.find((c) => !tried.has(c)) || null;
    },
  }),
);
