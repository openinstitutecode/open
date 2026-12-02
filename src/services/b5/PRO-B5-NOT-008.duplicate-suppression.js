import { defineService } from '../../kernel/define.js';
import { sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-NOT-008', key: 'b5NotifDedupe', name: 'Duplicate Notification Suppression', status: 'built' },
  (ctx) => ({
    /** One notification per (template, recipient, scope): the same event processed twice (retry, replay) never sends two messages; a different scope (e.g. another session) sends normally. */
    key({ templateCode, recipientRef, scope }) { return sha256(`${templateCode}|${recipientRef}|${scope ?? ''}`); },
    async existing(dedupeKey) { return (await ctx.db.query('SELECT id, status FROM b5_notifications WHERE dedupe_key=$1', [dedupeKey])).rows[0] || null; },
  }),
);
