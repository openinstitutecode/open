import { defineService } from '../../kernel/define.js';

const TEMPLATES = {
  explanation_requested: 'You are invited to submit an explanation for review case {caseNo} by {due}.',
  decision_issued: 'A decision has been recorded for review case {caseNo}. You may appeal until {appealDueAt}.',
  warning_issued: 'A proctoring warning was issued during your examination.',
  session_paused: 'Your examination was paused.',
  privacy_request_received: 'Your privacy request {requestId} was received.',
};

export default defineService(
  {
    code: 'PRO-INTG-007', key: 'notifications', name: 'Notification Integration', status: 'built',
  },
  (ctx) => ({
    /** Text is rendered from fixed templates with reference values only: no evidence, no finding details. */
    async notifyCandidate({ studentRef, template, refs = {} }) {
      const t = TEMPLATES[template];
      if (!t) throw new Error(`unknown notification template ${template}`);
      const text = t.replace(/\{(\w+)\}/g, (_, k) => String(refs[k] ?? ''));
      const key = `notify:${template}:${studentRef}:${JSON.stringify(refs)}`;
      const r = await ctx.svc.webhooks.enqueue({ payload: { type: 'notification', channel: 'portal', studentRef, template, text }, idempotencyKey: key });
      const a = ctx.svc.delivery.available();
      if (!r.duplicate) {
        if (a.email && a.contacts) await ctx.svc.webhooks.enqueue({ kind: 'notification', target: 'channel:email', payload: { type: 'notification', channel: 'email', studentRef, subject: 'MEASUR examination notice', text }, idempotencyKey: key + ':email' });
        if (a.sms && a.contacts) await ctx.svc.webhooks.enqueue({ kind: 'notification', target: 'channel:sms', payload: { type: 'notification', channel: 'sms', studentRef, text }, idempotencyKey: key + ':sms' });
      }
      return r;
    },
  }),
);
