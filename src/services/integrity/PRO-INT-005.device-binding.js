import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden } from '../../kernel/errors.js';
import { ms, pj, sha256, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-INT-005', key: 'deviceBinding', name: 'Device Session Binding', status: 'built' },
  (ctx) => ({
    /** Fingerprint = salted hash of client-reported stable traits (UA + platform + screen + timezone). It is a consistency signal, not proof of identity. */
    fingerprint(traits) {
      return sha256(ctx.config.tokenSecret + '|fp|' + JSON.stringify([traits.ua, traits.platform, traits.screen, traits.tz, traits.hw]));
    },

    async primary(sessionId) {
      return (await ctx.db.query("SELECT * FROM proctoring_devices WHERE session_id=$1 AND role='primary' AND status='active'", [sessionId])).rows[0] || null;
    },

    /** First binding at start. Later calls with a DIFFERENT fingerprint are a replacement request, handled by `replace`. */
    async bindPrimary(session, traits, label = null) {
      const fp = this.fingerprint(traits);
      const cur = await this.primary(session.id);
      if (cur) {
        if (cur.fingerprint_hash === fp) return { deviceId: cur.id, same: true };
        return { deviceId: cur.id, same: false, mismatch: true };
      }
      const id = uuid();
      await ctx.db.query("INSERT INTO proctoring_devices (id, session_id, role, fingerprint_hash, label, kind, status, bound_at) VALUES ($1,$2,'primary',$3,$4,'browser','active',$5)", [id, session.id, fp, label, ctx.nowIso()]);
      await ctx.db.query('UPDATE proctoring_sessions SET primary_device_id=$1 WHERE id=$2', [id, session.id]);
      await ctx.record(session.id, { type: 'device_bound', payload: { deviceId: id, label } });
      return { deviceId: id, same: true };
    },

    /**
     * Documented replacement policy: allowed only if policy.integrity.allowDeviceReplacement, within
     * maxDeviceReplacements, and authorised by a staff member (the candidate cannot self-approve a device swap).
     * The old device is marked replaced, outstanding tokens are revoked, and an integrity event + audit are written.
     */
    async replace(principal, sessionId, newTraits, reason) {
      await ctx.svc.rbac.authorize(principal, 'session.resume', { sessionId });
      if (!reason || reason.length < 5) throw badRequest('reason required');
      const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const pol = pj(s.policy_snapshot).integrity;
      if (!pol.allowDeviceReplacement) throw forbidden('This examination does not allow device replacement', 'replacement_not_allowed');
      const done = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_devices WHERE session_id=$1 AND role='primary' AND status='replaced'", [sessionId])).rows[0].n);
      if (done >= pol.maxDeviceReplacements) throw conflict('Maximum device replacements already used', 'replacement_limit');
      const old = await this.primary(sessionId);
      const id = uuid();
      await ctx.db.tx(async () => {
        if (old) await ctx.db.query("UPDATE proctoring_devices SET status='replaced', replaced_by=$1, ended_at=$2 WHERE id=$3", [id, ctx.nowIso(), old.id]);
        await ctx.db.query("INSERT INTO proctoring_devices (id, session_id, role, fingerprint_hash, label, kind, status, bound_at) VALUES ($1,$2,'primary',$3,$4,'browser','active',$5)", [id, sessionId, this.fingerprint(newTraits), newTraits.label || null, ctx.nowIso()]);
        await ctx.db.query('UPDATE proctoring_sessions SET primary_device_id=$1 WHERE id=$2', [id, sessionId]);
      });
      await ctx.svc.sessionToken.revokeAll(sessionId);
      await ctx.record(sessionId, { type: 'device_replaced', payload: { from: old?.id ?? null, to: id, authorisedBy: principal.userRef, reason } });
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'device.replace', targetType: 'session', targetId: sessionId, details: { from: old?.id ?? null, to: id, reason } });
      return { deviceId: id };
    },
  }),
);
