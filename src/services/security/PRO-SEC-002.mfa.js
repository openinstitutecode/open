import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';
import { qrSvg } from '../../../public/qr.js';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s) {
  let bits = 0, val = 0; const out = [];
  for (const c of s.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(c); if (i < 0) throw new Error('bad base32');
    val = (val << 5) | i; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export function hotp(secret, counter, digits = 6) {
  const buf = Buffer.alloc(8); buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', secret).update(buf).digest();
  const o = h[h.length - 1] & 15;
  const code = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(code % 10 ** digits).padStart(digits, '0');
}

const MAX_FAILS = 5;

export default defineService(
  { code: 'PRO-SEC-002', key: 'mfa', name: 'Multi-Factor Authentication', status: 'built' },
  (ctx) => {
    // secrets are stored encrypted under the active master key (AES-256-GCM, key id prefix so rotation can read old rows)
    const seal = (plain) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', ctx.config.keys[ctx.config.activeKey], iv); const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]); return `${ctx.config.activeKey}.${iv.toString('base64')}.${c.getAuthTag().toString('base64')}.${ct.toString('base64')}`; };
    const open = (enc) => { const [kid, iv, tag, ct] = enc.split('.'); const key = ctx.config.keys[kid]; if (!key) throw new Error('mfa key not available'); const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64')); d.setAuthTag(Buffer.from(tag, 'base64')); return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8'); };
    const check = async (userRef, inst, code, wantStatus) => {
        const row = (await ctx.db.query('SELECT * FROM mfa_enrolments WHERE user_ref=$1 AND institution_id=$2', [userRef, inst])).rows[0];
        if (!row || row.status !== wantStatus) throw notFound('No MFA enrolment in that state', 'mfa_not_enrolled');
        if (Number(row.failed_count) >= MAX_FAILS) throw forbidden('Too many wrong codes; ask an administrator to reset your authenticator', 'mfa_locked');
        const step = svc.verifyTotp(open(row.secret_enc), String(code || ''));
        if (step === null || (row.last_step !== null && row.last_step !== undefined && step <= Number(row.last_step))) {
          const fails = Number(row.failed_count) + 1;
          await ctx.db.query('UPDATE mfa_enrolments SET failed_count=$1 WHERE user_ref=$2 AND institution_id=$3', [fails, userRef, inst]);
          if (fails >= MAX_FAILS) await ctx.svc.auditLog.record({ actor: userRef, role: 'system', action: 'mfa.locked', targetType: 'user', targetId: userRef, details: { fails } });
          throw forbidden(fails >= MAX_FAILS ? 'Too many wrong codes; ask an administrator to reset your authenticator' : 'Incorrect or already-used code', 'bad_mfa_code');
        }
        await ctx.db.query('UPDATE mfa_enrolments SET last_step=$1, failed_count=0 WHERE user_ref=$2 AND institution_id=$3', [step, userRef, inst]);
        return row;
    };
    const svc = {
      generateSecret() { return base32Encode(crypto.randomBytes(20)); },
      /** RFC 6238: 30 s step, 6 digits, ±1 step window. Returns the matched step or null (callers must block reuse). */
      verifyTotp(secretB32, code, atMs = ctx.clock.now(), window = 1) {
        const key = base32Decode(secretB32); const step = Math.floor(atMs / 30000);
        for (let w = -window; w <= window; w++) { const exp = hotp(key, step + w); if (exp.length === String(code).length && crypto.timingSafeEqual(Buffer.from(exp), Buffer.from(String(code)))) return step + w; }
        return null;
      },
      totpFor(secretB32, atMs = ctx.clock.now()) { return hotp(base32Decode(secretB32), Math.floor(atMs / 30000)); },
      /** Privileged roles must present an MFA-authenticated session. */
      enforce(principal) {
        const needs = principal.roles.some((r) => ctx.config.mfaRoles.includes(r));
        if (needs && !principal.mfa) throw forbidden('Multi-factor authentication required for this role', 'mfa_required');
        return { required: needs };
      },

      /** Starts enrolment: returns the secret ONCE with an otpauth URI and an accessible QR; the row stays pending until a valid code confirms it. */
      async enrol(principal) {
        const row = (await ctx.db.query('SELECT status FROM mfa_enrolments WHERE user_ref=$1 AND institution_id=$2', [principal.userRef, principal.inst])).rows[0];
        if (row?.status === 'active') throw conflict('MFA is already enrolled; ask an administrator to reset it first', 'mfa_already_enrolled');
        const secret = svc.generateSecret(); const enc = seal(secret);
        if (row) await ctx.db.query("UPDATE mfa_enrolments SET secret_enc=$1, status='pending', last_step=NULL, failed_count=0, created_at=$2 WHERE user_ref=$3 AND institution_id=$4", [enc, ctx.nowIso(), principal.userRef, principal.inst]);
        else await ctx.db.query("INSERT INTO mfa_enrolments (user_ref, institution_id, secret_enc, status, failed_count, created_at) VALUES ($1,$2,$3,'pending',0,$4)", [principal.userRef, principal.inst, enc, ctx.nowIso()]);
        const uri = `otpauth://totp/MEASUR%20Proctoring:${encodeURIComponent(principal.userRef)}?secret=${secret}&issuer=MEASUR%20Proctoring&algorithm=SHA1&digits=6&period=30`;
        await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'mfa.enrol_started', targetType: 'user', targetId: principal.userRef, details: {} });
        return { secret, otpauthUri: uri, qrSvg: qrSvg(uri, { label: 'Scan with an authenticator app to enrol multi-factor authentication' }) };
      },
      async confirm(principal, code) {
        await check(principal.userRef, principal.inst, code, 'pending');
        await ctx.db.query("UPDATE mfa_enrolments SET status='active', confirmed_at=$1 WHERE user_ref=$2 AND institution_id=$3", [ctx.nowIso(), principal.userRef, principal.inst]);
        await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'mfa.enrolled', targetType: 'user', targetId: principal.userRef, details: {} });
        return { enrolled: true };
      },
      /** Verifies a code for an enrolled user (a code can be used once). Used by the portal's login (service role) and by upgrade(). */
      async verifyUser(userRef, inst, code) { await check(userRef, inst, code, 'active'); return { verified: true }; },
      /** Standalone mode: trades a valid code plus a first-factor token for a one-hour token carrying amr=["mfa"]. Needs the shared secret (HS256) to be enabled. */
      async upgrade(principal, code, claimsFrom) {
        if (!ctx.config.jwt.allowHs256) throw conflict('Token upgrade is only available with shared-secret tokens; the portal must issue the MFA claim', 'upgrade_unavailable');
        await check(principal.userRef, principal.inst, code, 'active');
        const token = ctx.svc.portalAuth.issue({ sub: principal.userRef, role: principal.roles, amr: ['mfa'], ...(claimsFrom || {}) }, 3600);
        await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'mfa.upgrade', targetType: 'user', targetId: principal.userRef, details: {} });
        return { token, expiresInSec: 3600 };
      },
      async reset(principal, userRef, reason) {
        await ctx.svc.rbac.authorize(principal, 'config.manage');
        if (!reason) throw badRequest('A reason is required');
        const r = await ctx.db.query("UPDATE mfa_enrolments SET status='revoked' WHERE user_ref=$1 AND institution_id=$2", [userRef, principal.inst]);
        await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'mfa.reset', targetType: 'user', targetId: userRef, details: { reason } });
        return { reset: r.rowCount > 0 };
      },
      async status(principal) { const r = (await ctx.db.query('SELECT status, confirmed_at FROM mfa_enrolments WHERE user_ref=$1 AND institution_id=$2', [principal.userRef, principal.inst])).rows[0]; return { status: r?.status || 'none', confirmedAt: r?.confirmed_at || null, required: principal.roles.some((x) => ctx.config.mfaRoles.includes(x)) }; },
    };
    return svc;
  },
);
