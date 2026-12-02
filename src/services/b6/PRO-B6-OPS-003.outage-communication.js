import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, clean, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-OPS-003', key: 'b6Notices', name: 'Service Outage Communication', status: 'built' },
  (ctx) => ({
    /** Drafts are written by an operator; publishing needs a second person, because a notice is the institution speaking to every candidate. */
    async draft(principal, { severity, title, body, startsAt = null, endsAt = null }) {
      need(ctx, principal, 'notices.manage'); if (!['info', 'degraded', 'outage', 'resolved'].includes(severity)) throw badRequest('severity must be info, degraded, outage or resolved'); if (!title || !body) throw badRequest('title and body are required');
      const safe = ctx.svc.b5NotifRedaction.redact(clean(body, 1000)); const id = uuid(); await ctx.db.query("INSERT INTO b6_notices (id,severity,title,body,status,starts_at,ends_at,created_by,created_at) VALUES ($1,$2,$3,$4,'draft',$5,$6,$7,$8)", [id, severity, clean(title, 120), safe, startsAt, endsAt, principal.userRef, iso(ctx.clock.now())]); return { id, status: 'draft', bodyAfterRedaction: safe };
    },
    async publish(principal, id) {
      need(ctx, principal, 'notices.manage'); const n = (await ctx.db.query('SELECT * FROM b6_notices WHERE id=$1', [id])).rows[0]; if (!n) throw notFound('notice not found'); if (n.status !== 'draft') throw conflict(`notice is ${n.status}`); if (n.created_by === principal.userRef) throw forbidden('a different person must publish the notice', 'self_approval');
      await ctx.db.query("UPDATE b6_notices SET status='published', approved_by=$1, published_at=$2 WHERE id=$3", [principal.userRef, iso(ctx.clock.now()), id]); await auditAs(ctx, principal, 'notice.publish', 'notice', id, { severity: n.severity }); return { id, status: 'published' };
    },
    async withdraw(principal, id) { need(ctx, principal, 'notices.manage'); const r = await ctx.db.query("UPDATE b6_notices SET status='withdrawn' WHERE id=$1 AND status='published'", [id]); if (!r.rowCount) throw notFound('published notice not found'); await auditAs(ctx, principal, 'notice.withdraw', 'notice', id, {}); return { id, status: 'withdrawn' }; },
    async list(status) { return (await ctx.db.query(status ? 'SELECT * FROM b6_notices WHERE status=$1 ORDER BY created_at DESC LIMIT 100' : 'SELECT * FROM b6_notices ORDER BY created_at DESC LIMIT 100', status ? [status] : [])).rows; },
  }),
);
