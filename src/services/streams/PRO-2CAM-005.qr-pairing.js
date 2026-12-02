import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, unauthorized } from '../../kernel/errors.js';
import { iso, ms, pj, randomToken, sha256, uuid } from '../../kernel/util.js';

const TTL_MS = 3 * 60 * 1000;

export default defineService(
  {
    code: 'PRO-2CAM-005', key: 'pairing', name: 'QR Device Pairing', status: 'blackbox',
    limitations: 'Pairing token, expiry and single use are tested. The QR image is generated in the page and decoded back to the URL with OpenCV, and a second Chromium context redeems it. NOT scanned with a real phone camera app or run in a real phone browser.',
  },
  (ctx) => ({
    /** Candidate (or staff) requests a pairing token. Only the SHA-256 of the token is stored. */
    async create(session, role = 'secondary_camera') {
      const settings = pj(session.policy_snapshot);
      if (settings.secondaryCamera.mode === 'off') throw conflict('A second camera is not enabled for this examination', 'secondary_not_enabled');
      if (!['secondary_camera', 'companion'].includes(role)) throw badRequest('bad role');
      if (['submitted', 'closed', 'terminated', 'abandoned'].includes(session.state)) throw conflict('Session is finished');
      await ctx.db.query('UPDATE proctoring_device_pairings SET expires_at=$1 WHERE session_id=$2 AND consumed_at IS NULL AND expires_at > $1', [ctx.nowIso(), session.id]);
      const token = randomToken(18);
      const id = uuid();
      await ctx.db.query('INSERT INTO proctoring_device_pairings (id, session_id, token_hash, role, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [id, session.id, sha256(token), role, iso(ctx.clock.now() + TTL_MS), ctx.nowIso()]);
      return { pairingId: id, token, expiresInSec: TTL_MS / 1000, url: `${ctx.config.publicBaseUrl}/pair#${token}` };
    },

    /**
     * The phone redeems the token (no user login on the phone). Single use; expired or reused tokens fail.
     * The redeeming device is registered (its label is shown to the candidate/invigilator for confirmation: PRO-2CAM-006).
     * Returns a session-scoped token for the phone to post stream metrics and evidence.
     */
    async redeem(token, { label, traits = {} }) {
      const row = (await ctx.db.query('SELECT * FROM proctoring_device_pairings WHERE token_hash=$1', [sha256(String(token))])).rows[0];
      if (!row) throw unauthorized('Unknown pairing token', 'bad_pairing_token');
      if (row.consumed_at) throw unauthorized('Pairing token already used', 'pairing_used');
      if (ctx.clock.now() > ms(row.expires_at)) throw unauthorized('Pairing token expired', 'pairing_expired');
      const u = await ctx.db.query('UPDATE proctoring_device_pairings SET consumed_at=$1 WHERE id=$2 AND consumed_at IS NULL', [ctx.nowIso(), row.id]);
      if (!u.rowCount) throw unauthorized('Pairing token already used', 'pairing_used');
      const session = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [row.session_id])).rows[0];
      const kind = row.role;
      // a newly paired camera supersedes the previous one of the same role
      await ctx.db.query("UPDATE proctoring_devices SET status='replaced', ended_at=$1 WHERE session_id=$2 AND role=$3 AND status IN ('active','disconnected')", [ctx.nowIso(), session.id, kind]);
      const deviceId = uuid();
      await ctx.db.query("INSERT INTO proctoring_devices (id, session_id, role, fingerprint_hash, label, kind, status, bound_at) VALUES ($1,$2,$3,$4,$5,'phone','active',$6)",
        [deviceId, session.id, kind, ctx.svc.deviceBinding.fingerprint(traits), label || 'Unnamed device', ctx.nowIso()]);
      await ctx.db.query('UPDATE proctoring_device_pairings SET device_id=$1 WHERE id=$2', [deviceId, row.id]);
      await ctx.record(session.id, { type: 'device_paired', payload: { deviceId, role: kind, label: label || null } });
      await ctx.svc.auditLog.record({ actor: 'phone:' + deviceId, role: 'service', action: 'device.pair', targetType: 'session', targetId: session.id, details: { deviceId, role: kind, label } });
      await ctx.svc.waitingRoom.tryAdmit(session.id);
      const tok = ctx.svc.sessionToken.issue(session, deviceId);
      return { sessionId: session.id, deviceId, role: kind, ...tok };
    },

    async hasActiveSecondary(sessionId) {
      return !!(await ctx.db.query("SELECT id FROM proctoring_devices WHERE session_id=$1 AND role='secondary_camera' AND status='active'", [sessionId])).rows[0];
    },

    async devices(sessionId) {
      return (await ctx.db.query('SELECT id, role, label, kind, status, bound_at, ended_at FROM proctoring_devices WHERE session_id=$1 ORDER BY bound_at', [sessionId])).rows
        .map((r) => ({ id: r.id, role: r.role, label: r.label, kind: r.kind, status: r.status, boundAt: ms(r.bound_at), endedAt: ms(r.ended_at) }));
    },
  }),
);
