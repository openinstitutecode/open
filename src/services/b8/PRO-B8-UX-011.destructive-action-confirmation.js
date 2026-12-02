import { defineService } from '../../kernel/define.js';
import { one, nowIso, hex } from './_b8.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { ms, iso } from '../../kernel/util.js';

export const TTL_MS = 120000;
export const DESTRUCTIVE = { 'evidence.delete': 'DELETE', 'session.terminate': 'TERMINATE', 'policy.rollback': 'ROLLBACK', 'legalhold.release': 'RELEASE', 'case.close': 'CLOSE', 'export.regenerate': 'REGENERATE', 'seb.key.revoke': 'REVOKE', 'maintenance.start': 'MAINTAIN', 'ai.killswitch': 'DISABLE' };
export default defineService(
  { code: 'PRO-B8-UX-011', key: 'b8UxConfirm', name: 'Destructive-Action Confirmation', status: 'ui_untested', limitations: 'The request / typed-phrase / one-time consume protocol is tested through the API; the confirmation dialog was not seen in a browser. Wiring every destructive route to demand a confirmation id is a per-route decision not made here.' },
  (ctx) => ({
    actions() { return Object.keys(DESTRUCTIVE); },
    /** The person must type a phrase naming the action and the target (for example "DELETE EV-17"), within two minutes, as the same user, once. */
    async request(p, action, target) { const verb = DESTRUCTIVE[action]; if (!verb) throw badRequest(`not a confirmable action: ${action}`); const t = String(target || '').trim(); if (!/^[\w.:-]{1,64}$/.test(t)) throw badRequest('target invalid'); const id = hex(12); const phrase = `${verb} ${t}`; await ctx.db.query('INSERT INTO b8_confirmations (id,actor,action,target,phrase,expires_at,used_at,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [id, p.userRef, action, t, phrase, iso(ctx.clock.now() + TTL_MS), null, nowIso(ctx)]); return { id, phrase, expiresInMs: TTL_MS }; },
    async confirm(p, id, typed) { const c = await one(ctx, 'SELECT * FROM b8_confirmations WHERE id=$1', [id]); if (!c || c.actor !== p.userRef) throw forbidden('Unknown confirmation'); if (c.used_at) throw conflict('This confirmation was already used', 'confirmation_used'); if (ms(c.expires_at) < ctx.clock.now()) throw conflict('This confirmation expired; request a new one', 'confirmation_expired'); if (String(typed || '').trim() !== c.phrase) throw badRequest('The phrase does not match', null, 'phrase_mismatch'); const r = await ctx.db.query('UPDATE b8_confirmations SET used_at=$1 WHERE id=$2 AND used_at IS NULL', [nowIso(ctx), id]); if ((r.rowCount ?? r.changes ?? 1) === 0) throw conflict('This confirmation was already used', 'confirmation_used'); return { confirmed: true, action: c.action, target: c.target }; },
    /** For other services: refuse unless this exact action on this exact target was confirmed by this person. */
    async assertConfirmed(p, id, action, target) { const c = await one(ctx, 'SELECT * FROM b8_confirmations WHERE id=$1', [id]); if (!c || c.actor !== p.userRef || c.action !== action || c.target !== target || !c.used_at) throw conflict('This action needs a typed confirmation', 'confirmation_required'); if (ctx.clock.now() - ms(c.used_at) > TTL_MS) throw conflict('The confirmation is too old; confirm again', 'confirmation_expired'); return true; },
  }),
);
