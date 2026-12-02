import { defineService } from '../../kernel/define.js';
import { sha256 } from '../../kernel/util.js';
import { sendMail } from '../../lib/smtp.js';
import { badRequest, conflict, candSession, put, rows, nowIso, ms, text, count } from './_g2.js';

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export default defineService(
  {
    code: 'PRO-G2-CAN-146',
    key: 'g2CanReceiptEmail',
    name: 'Email Me My Receipt',
    status: 'blackbox',
    limitations:
      'Written and tested only against a scripted local mail server through the existing mail library. Not run against a real mail provider. When no mail server is configured it records a failed attempt and says so; it never claims a message was sent.',
  },
  (ctx) => ({
    async send(p, sessionId, { to } = {}) {
      const s = await candSession(ctx, p, sessionId);
      if (s.state !== 'submitted' && s.state !== 'closed')
        throw conflict('There is no receipt yet because nothing was submitted.', 'not_submitted');
      let address = text(to, 'to', { required: false, max: 254 });
      if (!address) address = (await ctx.svc.g2CanPrefs.get(p)).contactEmail;
      if (!address || !EMAIL.test(address))
        throw badRequest(
          'Enter an email address to send the receipt to',
          { fields: ['to'] },
          'field_invalid',
        );
      const recent = await count(
        ctx,
        'SELECT COUNT(*) AS n FROM g2_receipt_emails WHERE session_id=$1 AND at>=$2',
        [sessionId, new Date(ctx.clock.now() - 3600000).toISOString()],
      );
      if (recent >= 3)
        throw conflict('You already asked for three copies in the last hour.', 'rate_limited');
      const r = await ctx.svc.b8CanReceipt.receipt(p, sessionId);
      const c = ctx.config.channels || {};
      const body = `Your exam submission was received.\n\nExam: ${r.exam}\nReceipt code: ${r.receiptCode}\nSubmitted: ${r.submittedAt}\nAnswers received: ${r.answerCount}\n\nKeep this code. Quote it to the examinations office if you ever need to show that you submitted.`;
      let status = 'failed';
      let detail = 'Email is not set up for this institution.';
      if (c.smtpUrl && c.mailFrom) {
        try {
          await sendMail({
            url: c.smtpUrl,
            from: c.mailFrom,
            to: address,
            subject: `Receipt ${r.receiptCode}`,
            text: body,
            tlsOptions: ctx.smtpTlsOptions,
          });
          status = 'sent';
          detail = null;
        } catch (e) {
          detail = String(e.message).slice(0, 160);
        }
      }
      await put(ctx, 'g2_receipt_emails', {
        session_id: sessionId,
        to_hash: sha256(address.toLowerCase()).slice(0, 24),
        status,
        detail,
        at: nowIso(ctx),
      });
      if (status !== 'sent')
        return {
          sent: false,
          message: 'The email could not be sent. Save or print the receipt from this page instead.',
          detail,
        };
      return { sent: true, message: 'The receipt was sent.' };
    },
    async history(p, sessionId) {
      await candSession(ctx, p, sessionId);
      const list = await rows(
        ctx,
        'SELECT status, at FROM g2_receipt_emails WHERE session_id=$1 ORDER BY at DESC',
        [sessionId],
      );
      return {
        items: list.map((r) => ({ status: r.status, at: r.at, ageMs: ctx.clock.now() - ms(r.at) })),
      };
    },
  }),
);
