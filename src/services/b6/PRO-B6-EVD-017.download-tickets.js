import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden, gone } from '../../kernel/errors.js';
import { iso, sha256 } from '../../kernel/util.js';

export const MAX_TTL_SEC = 300;

export default defineService(
  { code: 'PRO-B6-EVD-017', key: 'b6DownloadTickets', name: 'Temporary Download Authorization', status: 'built' },
  (ctx) => ({
    /** One ticket = one download of one item by one person for one stated purpose, valid for at most five minutes. Only the hash of the ticket is stored. */
    async issue(principal, evidenceId, { purpose, ttlSec = 120 }) {
      if (!Number.isInteger(ttlSec) || ttlSec < 10 || ttlSec > MAX_TTL_SEC) throw badRequest(`ttlSec must be between 10 and ${MAX_TTL_SEC}`);
      const ev = await ctx.svc.evidenceRegistry.get(evidenceId); await ctx.svc.rbac.authorize(principal, ev.kind === 'identity_image' ? 'identity.review' : 'evidence.export', { sessionId: ev.session_id });
      ctx.svc.purposeLimitation.assertAllowed(principal, purpose); await ctx.svc.b6Quarantine?.assertTrusted(evidenceId);
      const ticket = crypto.randomBytes(24).toString('base64url'); const now = ctx.clock.now();
      await ctx.db.query('INSERT INTO b6_download_tickets (id,evidence_id,issued_to,purpose,expires_at,created_at) VALUES ($1,$2,$3,$4,$5,$6)', [sha256(ticket), evidenceId, principal.userRef, String(purpose).slice(0, 200), iso(now + ttlSec * 1000), iso(now)]);
      return { ticket, expiresAt: iso(now + ttlSec * 1000) };
    },
    /** The same signed-in user must present the ticket; it is consumed atomically before any bytes are released, so a replay or a second tab gets nothing. */
    async redeem(principal, ticket, ip) {
      const id = sha256(String(ticket || '')); const t = (await ctx.db.query('SELECT * FROM b6_download_tickets WHERE id=$1', [id])).rows[0]; if (!t) throw forbidden('unknown download ticket', 'ticket_invalid');
      if (t.issued_to !== principal.userRef) throw forbidden('this ticket was issued to someone else', 'ticket_invalid'); if (Date.parse(t.expires_at) <= ctx.clock.now()) throw gone('download ticket expired', 'ticket_expired');
      const used = await ctx.db.query('UPDATE b6_download_tickets SET used_at=$1 WHERE id=$2 AND used_at IS NULL', [iso(ctx.clock.now()), id]); if (!used.rowCount) throw gone('download ticket already used', 'ticket_used');
      const r = await ctx.svc.evidenceAccess.read(principal, t.evidence_id, { purpose: t.purpose, action: 'export', ip }); return { ...r, evidenceId: t.evidence_id };
    },
  }),
);
