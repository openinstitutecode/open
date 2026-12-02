import { defineService } from '../../kernel/define.js';
import { need, oneScoped, badRequest } from './_b8.js';

const PERSONAL = /\b(diagnos|medication|pregnan|depress|anxiety|illness|surgery|hospital|disabilit|religio|ethnic|tribe|gay|lesbian|hiv|mental)\w*/i;
export default defineService(
  { code: 'PRO-B8-INV-018', key: 'b8InvNotes', name: 'Invigilator and Reviewer Notes', status: 'ui_untested', limitations: 'Note rules and visibility are tested through the API; the notes panel was NOT used in a browser. The personal-details check is a word list, not understanding of text.' },
  (ctx) => ({
    /** Notes record observations, not conclusions or personal circumstances. Visibility rules are those of the existing notes service; this adds the content rules. */
    async add(p, sessionId, { body, visibility = 'private' }) {
      need(ctx, p, 'note.write', 'note.write.assigned'); await oneScoped(ctx, p, sessionId); const t = String(body || '').trim(); if (t.length < 5 || t.length > 1500) throw badRequest('A note is 5 to 1500 characters');
      if (PERSONAL.test(t)) throw badRequest('Do not record health, belief or personal circumstances in notes; use the accommodation or welfare process', null, 'personal_details');
      if (/\b(is|was|definitely|clearly|obviously)\s+(a\s+)?(cheat|cheating|guilty|lying)\w*/i.test(t)) throw badRequest('Record what you saw, not a conclusion; findings are made on review', null, 'conclusion_in_note');
      return ctx.svc.notes.add(p, sessionId, { body: t, visibility });
    },
    async list(p, sessionId) { need(ctx, p, 'live.board.view'); await oneScoped(ctx, p, sessionId); return ctx.svc.notes.list(p, sessionId); },
  }),
);
