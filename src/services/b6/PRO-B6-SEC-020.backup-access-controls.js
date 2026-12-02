import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';
import { auditAs } from './_util.js';

export const ACTIONS = ['list', 'download', 'restore'];
export const MAX_MINUTES = { list: 240, download: 60, restore: 120 };

export default defineService(
  { code: 'PRO-B6-SEC-020', key: 'b6BackupAccess', name: 'Backup Access Controls', status: 'built' },
  (ctx) => ({
    /** A person who wants to list, copy or restore backups needs a time-boxed grant from a different approver. Restores are single-use. */
    async grant(approver, grantee, { action, minutes = 30, reason }) {
      if (!ctx.svc.rbac.hasPermission(approver, 'backup.access')) throw forbidden('backup.access required'); if (!ACTIONS.includes(action)) throw badRequest(`action must be one of ${ACTIONS.join(', ')}`);
      if (!grantee || grantee === approver.userRef) throw forbidden('a different person must approve backup access', 'self_approval'); if (!reason || String(reason).trim().length < 15) throw badRequest('a reason of at least 15 characters is required');
      const m = Math.min(Math.max(5, Number(minutes) || 30), MAX_MINUTES[action]); const id = uuid(); const now = ctx.clock.now();
      await ctx.db.query('INSERT INTO b6_backup_grants (id,grantee,action,approved_by,reason,expires_at,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, grantee, action, approver.userRef, String(reason).slice(0, 300), iso(now + m * 60000), iso(now)]); await auditAs(ctx, approver, 'backup.grant', 'user', grantee, { action, minutes: m, id }); return { id, action, expiresAt: iso(now + m * 60000) };
    },
    /** Every attempt, allowed or refused, is written to b6_backup_access. */
    async authorize(principal, action) {
      const log = (allowed, reason) => ctx.db.query('INSERT INTO b6_backup_access (id,actor,action,allowed,reason,at) VALUES ($1,$2,$3,$4,$5,$6)', [uuid(), principal.userRef, action, allowed ? 1 : 0, reason, iso(ctx.clock.now())]);
      if (!ACTIONS.includes(action)) { await log(false, 'unknown_action'); throw badRequest('unknown action'); }
      const g = (await ctx.db.query('SELECT id, used_at FROM b6_backup_grants WHERE grantee=$1 AND action=$2 AND expires_at > $3 ORDER BY created_at DESC', [principal.userRef, action, iso(ctx.clock.now())])).rows.find((r) => action !== 'restore' || !r.used_at);
      if (!g) { await log(false, 'no_active_grant'); throw forbidden(`no active grant to ${action} backups`, 'backup_access_denied'); }
      if (action === 'restore') { const u = await ctx.db.query('UPDATE b6_backup_grants SET used_at=$1 WHERE id=$2 AND used_at IS NULL', [iso(ctx.clock.now()), g.id]); if (!u.rowCount) { await log(false, 'grant_already_used'); throw forbidden('restore grant already used', 'backup_access_denied'); } }
      await log(true, `grant:${g.id}`); return { allowed: true, grantId: g.id };
    },
    async log(limit = 200) { return (await ctx.db.query('SELECT actor, action, allowed, reason, at FROM b6_backup_access ORDER BY at DESC LIMIT $1', [limit])).rows; },
  }),
);
