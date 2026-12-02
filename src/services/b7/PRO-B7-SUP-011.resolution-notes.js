import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';
import { rows, put, nowIso, oneOf } from './_util.js';
import { sessionFor } from './_support.js';

export const CODES = ['reconnected', 'device_fixed', 'browser_changed', 'network_advice_given', 'recovery_approved', 'escalated', 'no_fault_found', 'candidate_withdrew', 'other'];

export default defineService(
  { code: 'PRO-B7-SUP-011', key: 'b7SupNotes', name: 'Support Resolution Notes', status: 'blackbox', limitations: 'Append-only notes and resolution codes are tested through the API; the browser page was NOT opened in a browser.' },
  (ctx) => ({
    codes() { return CODES; },
    /** Notes are append-only: they are never edited or deleted, so the record of what support did cannot be changed afterwards. Free text is for facts about the technical problem; candidate health or personal circumstances are refused by a plain pattern check and must go through the accommodation process. */
    async add(principal, { ticketRef, sessionId = null, body, resolutionCode = null }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); if (!/^[\w.-]{3,40}$/.test(String(ticketRef || ''))) throw badRequest('ticketRef required'); const text = String(body || '').trim(); if (text.length < 5 || text.length > 2000) throw badRequest('note must be 5 to 2000 characters'); if (resolutionCode) oneOf(resolutionCode, CODES, 'resolutionCode');
      if (/\b(diagnos|medication|pregnan|depress|anxiety|illness|surgery|hospital|disabilit)\w*/i.test(text)) throw badRequest('Do not record health details here; refer the candidate to the accommodation process', null, 'sensitive_content'); if (sessionId) await sessionFor(ctx, principal, sessionId); const id = await put(ctx, 'b7_support_notes', { ticket_ref: ticketRef, session_id: sessionId, author: principal.userRef, body: text, resolution_code: resolutionCode, at: nowIso(ctx) }); return { id };
    },
    async list(principal, ticketRef) { if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); return rows(ctx, 'SELECT id,session_id,author,body,resolution_code,at FROM b7_support_notes WHERE ticket_ref=$1 ORDER BY at', [ticketRef]); },
    async summary(principal, { sinceIso = null } = {}) { if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); const r = await rows(ctx, `SELECT resolution_code, COUNT(*) AS n FROM b7_support_notes WHERE resolution_code IS NOT NULL ${sinceIso ? 'AND at >= $1' : ''} GROUP BY resolution_code ORDER BY COUNT(*) DESC`, sinceIso ? [sinceIso] : []); return r.map((x) => ({ code: x.resolution_code, count: Number(x.n) })); },
  }),
);
