import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

/** Permissions that can be borrowed in an emergency. Nothing destructive. */
export const BORROWABLE = ['evidence.view', 'session.view', 'incident.manage', 'policy.view'];
export const MAX_MINUTES = 120;

export default defineService(
  { code: 'PRO-B6-AUT-023', key: 'b6BreakGlass', name: 'Emergency Access Governance', status: 'built' },
  (ctx) => {
    let active = []; let loadedAt = -Infinity; // [{ id, requester, scope, expiresAt }]
    return {
      /** Called synchronously from the permission check. Unexpired grants only; each use is audited. */
      grants(principal, perm) {
        const now = ctx.clock.now(); const g = active.find((a) => a.requester === principal.userRef && a.scope === perm && a.expiresAt > now); if (!g) return false;
        ctx.db.query('UPDATE b6_break_glass SET uses = uses + 1 WHERE id=$1', [g.id]).catch(() => {});
        ctx.svc.auditLog.record({ actor: principal.userRef, role: 'break_glass', action: 'breakglass.use', targetType: 'permission', targetId: perm, details: { grant: g.id } }).catch(() => {}); return true;
      },
      async refresh(force = false) {
        const now = ctx.clock.now(); if (!force && now - loadedAt < 5000) return; loadedAt = now;
        await ctx.db.query("UPDATE b6_break_glass SET status='expired' WHERE status='active' AND expires_at <= $1", [iso(now)]);
        active = (await ctx.db.query("SELECT id, requester, scope, expires_at FROM b6_break_glass WHERE status='active'")).rows.map((r) => ({ id: r.id, requester: r.requester, scope: r.scope, expiresAt: Date.parse(r.expires_at) }));
      },
      async request(principal, { scope, justification }) {
      if (principal.roles.includes('candidate')) throw forbidden('candidates cannot request staff access', 'forbidden');
        if (!BORROWABLE.includes(scope)) throw badRequest(`scope must be one of ${BORROWABLE.join(', ')}`); const just = String(justification || '').trim();
        if (just.length < 30) throw badRequest('justification must explain the emergency (at least 30 characters)');
        if (ctx.svc.rbac.hasPermission({ ...principal, roles: principal.roles }, scope) && !this.grants(principal, scope)) throw conflict('you already hold this permission', 'already_permitted');
        const open = (await ctx.db.query("SELECT id FROM b6_break_glass WHERE requester=$1 AND scope=$2 AND status IN ('requested','active')", [principal.userRef, scope])).rows[0]; if (open) throw conflict('an emergency request for this permission is already open', 'already_requested');
        const id = uuid(); await ctx.db.query("INSERT INTO b6_break_glass (id,requester,scope,justification,status,requested_at) VALUES ($1,$2,$3,$4,'requested',$5)", [id, principal.userRef, scope, just.slice(0, 500), iso(ctx.clock.now())]);
        await auditAs(ctx, principal, 'breakglass.request', 'permission', scope, { id }); await ctx.svc.opsAlerts?.raise('breakglass_requested', principal.userRef, { id, scope }).catch(() => {}); return { id, status: 'requested' };
      },
      /** A different administrator approves, and chooses a short duration. The requester can never approve their own request. */
      async decide(principal, id, { approve, minutes = 30 }) {
        if (!ctx.svc.rbac.hasPermission(principal, 'breakglass.approve')) throw forbidden('breakglass.approve required'); const r = (await ctx.db.query('SELECT * FROM b6_break_glass WHERE id=$1', [id])).rows[0]; if (!r) throw notFound('request not found');
        if (r.status !== 'requested') throw conflict(`request is ${r.status}`, 'not_pending'); if (r.requester === principal.userRef) throw forbidden('you cannot approve your own emergency access', 'self_approval');
        const now = ctx.clock.now();
        if (!approve) { await ctx.db.query("UPDATE b6_break_glass SET status='denied', approver=$1, approved_at=$2 WHERE id=$3", [principal.userRef, iso(now), id]); await auditAs(ctx, principal, 'breakglass.deny', 'permission', r.scope, { id }); return { id, status: 'denied' }; }
        const mins = Math.min(Math.max(5, Number(minutes) || 30), MAX_MINUTES); await ctx.db.query("UPDATE b6_break_glass SET status='active', approver=$1, approved_at=$2, expires_at=$3 WHERE id=$4", [principal.userRef, iso(now), iso(now + mins * 60000), id]);
        await auditAs(ctx, principal, 'breakglass.approve', 'permission', r.scope, { id, minutes: mins, requester: r.requester }); await this.refresh(true); return { id, status: 'active', expiresAt: iso(now + mins * 60000) };
      },
      async end(principal, id) {
      if (principal.roles.includes('candidate')) throw forbidden('candidates cannot manage staff access', 'forbidden');
        const r = (await ctx.db.query('SELECT * FROM b6_break_glass WHERE id=$1', [id])).rows[0]; if (!r) throw notFound('grant not found');
        if (r.requester !== principal.userRef && !ctx.svc.rbac.hasPermission(principal, 'breakglass.approve')) throw forbidden('only the holder or an approver can end it');
        await ctx.db.query("UPDATE b6_break_glass SET status='ended', ended_at=$1 WHERE id=$2 AND status IN ('requested','active')", [iso(ctx.clock.now()), id]); await this.refresh(true); await auditAs(ctx, principal, 'breakglass.end', 'permission', r.scope, { id }); return { id, status: 'ended' };
      },
      async list(status) { return (await ctx.db.query(status ? 'SELECT * FROM b6_break_glass WHERE status=$1 ORDER BY requested_at DESC LIMIT 200' : 'SELECT * FROM b6_break_glass ORDER BY requested_at DESC LIMIT 200', status ? [status] : [])).rows; },
    };
  },
);
