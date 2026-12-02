import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';
import { rows } from './_util.js';

export default defineService(
  { code: 'PRO-B7-SUP-008', key: 'b7SupNotifications', name: 'Notification Delivery Inspection', status: 'blackbox', limitations: 'Inspection is tested through the API with seeded notifications; the browser page was NOT opened in a browser.' },
  (ctx) => ({
    /** Whether messages to a candidate were sent: template, channel, status, attempts, time and a plain failure reason. Subject, body and contact details are never shown. */
    async forCandidate(principal, studentRef, { limit = 30 } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); if (!studentRef) throw badRequest('studentRef required'); const r = await rows(ctx, 'SELECT template_code,channel,channels_tried,status,attempts,last_error,created_at FROM b5_notifications WHERE recipient_ref=$1 ORDER BY created_at DESC LIMIT $2', [String(studentRef), Math.min(100, limit)]);
      return { studentRef, messages: r.map((x) => ({ template: x.template_code, channel: x.channel, tried: x.channels_tried ? JSON.parse(x.channels_tried) : [], status: x.status, attempts: Number(x.attempts), reason: x.last_error ? String(x.last_error).replace(/\S+@\S+/g, '[address]').slice(0, 100) : null, at: x.created_at })), undelivered: r.filter((x) => ['failed', 'dead'].includes(x.status)).length, advice: r.some((x) => ['failed', 'dead'].includes(x.status)) ? 'A message did not reach the candidate. Confirm their contact details with the portal, and tell them verbally in the meantime.' : null };
    },
  }),
);
