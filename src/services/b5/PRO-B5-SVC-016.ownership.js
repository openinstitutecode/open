import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

const OK = /^[A-Za-z0-9][A-Za-z0-9 ._@+-]{2,119}$/;

export default defineService(
  { code: 'PRO-B5-SVC-016', key: 'b5Ownership', name: 'Service Ownership Metadata', status: 'built' },
  (ctx) => ({
    async set(principal, id, { owner, escalation }) {
      need(ctx, principal, 'ops.manage');
      const row = (await ctx.db.query('SELECT id FROM b5_service_inventory WHERE id=$1', [id])).rows[0]; if (!row) throw notFound('unknown service unit');
      const o = clean(owner, 120).trim(); const e = clean(escalation, 120).trim();
      if (/^unassigned$/i.test(o)) throw badRequest('owner must name a team or person (not "UNASSIGNED")');
      if (!OK.test(o)) throw badRequest('owner must be 3 to 120 characters: letters, digits, spaces and . _ @ + - (no commas)');
      if (/^unassigned$/i.test(e)) throw badRequest('escalation contact is required (not "UNASSIGNED")');
      if (!OK.test(e)) throw badRequest('escalation contact must be 3 to 120 characters: letters, digits, spaces and . _ @ + - (no commas)');
      await ctx.db.query('UPDATE b5_service_inventory SET owner=$1, escalation=$2, updated_by=$3, updated_at=$4 WHERE id=$5', [o, e, principal.userRef, iso(ctx.clock.now()), id]);
      await auditAs(ctx, principal, 'service.ownership.set', 'service', id, { owner: o, escalation: e });
      return { id, owner: o, escalation: e };
    },
    async unassigned() { return (await ctx.db.query("SELECT id FROM b5_service_inventory WHERE owner='UNASSIGNED' OR escalation='UNASSIGNED' ORDER BY id")).rows.map((r) => r.id); },
  }),
);
