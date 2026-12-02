import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B5-NOT-003', key: 'b5NotifChannels', name: 'Channel Selection', status: 'built' },
  (ctx) => ({
    availableChannels() { const a = ctx.svc.delivery.available(); return { email: a.email && a.contacts, sms: a.sms && a.contacts, ops: a.ops }; },
    /** Ordered list of channels that are (1) approved for the purpose and the template, (2) configured right now, and (3) permitted by consent for non-essential purposes. */
    select({ recipientKind, purpose, templateChannels, consent, available = this.availableChannels() }) {
      const P = ctx.svc.b5NotifTemplates.PURPOSES[purpose]; if (!P || !P.kinds.includes(recipientKind)) return { channels: [], reason: 'purpose not approved for this recipient' };
      if (!P.essential && !consent) return { channels: [], reason: 'recipient has not consented to this kind of message' };
      const channels = P.channels.filter((c) => templateChannels.includes(c) && available[c]);
      return { channels, reason: channels.length ? null : 'no_channel: no approved channel is configured' };
    },
  }),
);
