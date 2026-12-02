import { defineService } from '../../kernel/define.js';
import { hmacHex, pj } from '../../kernel/util.js';
import { sendMail, sendHttpProvider } from '../../lib/channels.js';

export default defineService(
  {
    code: 'PRO-INTG-015', key: 'delivery', name: 'Delivery Channels (e-mail, SMS, pager, help desk)', status: 'blackbox',
    limitations: 'Written and tested against local stand-ins only: a scripted SMTP server (EHLO, AUTH PLAIN/LOGIN, MAIL/RCPT/DATA) and local HTTP servers acting as SMS, pager and help-desk providers. NOT run against a real mail server over TLS/STARTTLS (Gmail, Office 365, Postfix), a real SMS gateway or a real paging product: provider request shapes are configurable templates (PROCTOR_SMS_TEMPLATE, PROCTOR_OPS_PAGER_TEMPLATE) that must be matched to the product you choose.',
  },
  (ctx) => {
    const C = () => ctx.config.channels; const fx = (...a) => (ctx.fetchImpl || globalThis.fetch)(...a);
    const svc = {
      available() { const c = C(); return { email: !!(c.smtpUrl && c.mailFrom), sms: !!c.smsUrl, ops: !!(c.opsEmail && c.smtpUrl && c.mailFrom) || !!c.pagerUrl, helpdesk: !!(c.helpdeskUrl || c.supportEmail), contacts: !!c.contactUrl }; },
      /** Contact details are NOT stored here (only opaque student references are). They are fetched from the portal at the moment of sending and never logged. */
      async resolveContact(studentRef) {
        const c = C(); if (!c.contactUrl) return null;
        const url = c.contactUrl.replace('{ref}', encodeURIComponent(studentRef)); const ts = ctx.clock.now();
        const res = await fx(url, { headers: { 'x-proctor-signature': `t=${ts},v1=${hmacHex(ctx.config.webhook.secret, `${ts}.${studentRef}`)}` }, signal: AbortSignal.timeout(8000) });
        if (!res.ok) throw new Error(`contact lookup HTTP ${res.status}`);
        const j = await res.json(); return { email: j.email || null, phone: j.phone || null };
      },
      /** Sends one message to a candidate over every configured channel they have a contact for. Returns which channels succeeded. */
      async sendCandidate({ studentRef, subject, text }) {
        const a = svc.available(); const c = C(); const out = { email: false, sms: false, errors: [] };
        if (!a.contacts || !(a.email || a.sms)) return out;
        const contact = await svc.resolveContact(studentRef).catch((e) => { out.errors.push(String(e.message)); return null; }); if (!contact) return out;
        if (a.email && contact.email) { try { await sendMail({ url: c.smtpUrl, from: c.mailFrom, to: contact.email, subject, text, tlsOptions: ctx.smtpTlsOptions }); out.email = true; } catch (e) { out.errors.push('email: ' + String(e.message).slice(0, 120)); } }
        if (a.sms && contact.phone) { try { await sendHttpProvider({ url: c.smsUrl, token: c.smsToken, template: c.smsTemplate, vars: { to: contact.phone, text }, fetchImpl: fx }); out.sms = true; } catch (e) { out.errors.push('sms: ' + String(e.message).slice(0, 120)); } }
        return out;
      },
      async sendOps({ subject, text }) {
        const c = C(); const out = { email: false, pager: false, errors: [] };
        if (c.opsEmail && c.smtpUrl && c.mailFrom) { try { await sendMail({ url: c.smtpUrl, from: c.mailFrom, to: c.opsEmail, subject, text, tlsOptions: ctx.smtpTlsOptions }); out.email = true; } catch (e) { out.errors.push('email: ' + String(e.message).slice(0, 120)); } }
        if (c.pagerUrl) { try { await sendHttpProvider({ url: c.pagerUrl, token: c.pagerToken, template: c.pagerTemplate, vars: { subject, text, to: 'ops' }, fetchImpl: fx }); out.pager = true; } catch (e) { out.errors.push('pager: ' + String(e.message).slice(0, 120)); } }
        return out;
      },
      async sendHelpdesk({ subject, text, payload }) {
        const c = C(); const out = { helpdesk: false, email: false, errors: [] };
        if (c.helpdeskUrl) { try { await sendHttpProvider({ url: c.helpdeskUrl, token: c.helpdeskToken, template: null, vars: { subject, description: text, ...payload }, fetchImpl: fx }); out.helpdesk = true; } catch (e) { out.errors.push('helpdesk: ' + String(e.message).slice(0, 120)); } }
        if (c.supportEmail && c.smtpUrl && c.mailFrom) { try { await sendMail({ url: c.smtpUrl, from: c.mailFrom, to: c.supportEmail, subject, text, tlsOptions: ctx.smtpTlsOptions }); out.email = true; } catch (e) { out.errors.push('email: ' + String(e.message).slice(0, 120)); } }
        return out;
      },
      /** Outbox worker entry for rows whose kind is a channel. Throws on failure so the outbox retries with backoff. */
      async deliverRow(row) {
        const p = pj(row.payload); const ch = String(row.target).slice('channel:'.length); let r;
        if (ch === 'email' || ch === 'sms') { r = await svc.sendCandidate({ studentRef: p.studentRef, subject: p.subject || 'MEASUR examination notice', text: p.text }); if (!(ch === 'email' ? r.email : r.sms)) throw new Error(r.errors.join('; ') || `no ${ch} contact or channel`); }
        else if (ch === 'ops') { r = await svc.sendOps({ subject: p.subject, text: p.text }); if (!(r.email || r.pager)) throw new Error(r.errors.join('; ') || 'no ops channel'); }
        else if (ch === 'helpdesk') { r = await svc.sendHelpdesk({ subject: p.subject, text: p.text, payload: p.detail ? { sessionId: p.sessionId, kind: p.kind } : {} }); if (!(r.helpdesk || r.email)) throw new Error(r.errors.join('; ') || 'no help-desk channel'); }
        else throw new Error('unknown channel ' + ch);
        return r;
      },
    };
    return svc;
  },
);
