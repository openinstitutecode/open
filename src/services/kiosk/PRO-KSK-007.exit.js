import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, tooMany } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';

const TOKEN_TTL_MS = 10 * 60000;
const PIN_WINDOW_MS = 10 * 60000;
const PIN_MAX_FAILS = 5;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export default defineService(
  { code: 'PRO-KSK-007', key: 'kioskExit', name: 'Kiosk Exit Tokens and Supervisor PIN', status: 'built' },
  (ctx) => {
    async function issue(session, { reason, by, instanceId = null }) {
      const jti = uuid();
      const doc = ctx.svc.kioskSigning.sign('exit', { sid: session.id, jti, reason, inst: instanceId || undefined, by }, { ttlMs: TOKEN_TTL_MS });
      await ctx.db.query('INSERT INTO kiosk_exit_tokens (jti, session_id, instance_id, reason, issued_by, issued_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [jti, session.id, instanceId, reason, by, ctx.nowIso(), iso(ctx.clock.now() + TOKEN_TTL_MS)]);
      return doc;
    }
    async function currentInstance(sessionId) {
      return (await ctx.db.query('SELECT instance_id FROM kiosk_instances WHERE session_id=$1 ORDER BY ordinal DESC LIMIT 1', [sessionId])).rows[0]?.instance_id || null;
    }
    return {
      /**
       * The candidate asks to leave. The server grants an exit token only when the exam is genuinely over for them (submitted or closed) or
       * the candidate has said they have submitted AND the server agrees. Otherwise the answer says what to do instead of just refusing.
       */
      async request(session, { submitted = false }) {
        const done = ['submitted', 'closed', 'terminated', 'abandoned'].includes(session.state);
        if (done) {
          const doc = await issue(session, { reason: `session_${session.state}`, by: 'system', instanceId: await currentInstance(session.id) });
          return { allowed: true, token: doc };
        }
        void submitted; // a candidate's own claim never opens the door: only the server's record of the session does
        return { allowed: false, guidance: 'Your exam is still in progress. Submit it, or ask an invigilator for an exit code.' };
      },

      /** Invigilator-issued emergency permit: a signed document read out as a code. Needs session-lock permission and a written reason. */
      async permit(principal, sessionId, { reason }) {
        await ctx.svc.rbac.authorize(principal, 'session.lock', { sessionId });
        if (!reason || String(reason).trim().length < 10) throw badRequest('A reason of at least 10 characters is required');
        const s = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
        const doc = await issue(s, { reason: `permit:${String(reason).trim().slice(0, 120)}`, by: principal.userRef, instanceId: await currentInstance(sessionId) });
        await ctx.record(sessionId, { type: 'kiosk_exit_released', source: 'server', payload: { via: 'invigilator_permit', by: principal.userRef } });
        await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'kiosk.exit.permit', targetType: 'session', targetId: sessionId, details: { reason: String(reason).trim() } });
        return { code: Buffer.from(JSON.stringify(doc)).toString('base64url'), expiresAt: doc.payload.exp };
      },

      async setPin(principal, examId, pin) {
        await ctx.svc.rbac.authorize(principal, 'policy.edit');
        if (!/^\d{6,10}$/.test(String(pin))) throw badRequest('PIN must be 6 to 10 digits');
        const salt = crypto.randomBytes(16).toString('hex');
        const had = (await ctx.db.query('SELECT exam_id FROM kiosk_exam_pins WHERE exam_id=$1', [examId])).rows[0];
        const h = sha(`${salt}|${examId}|${pin}`);
        if (had) await ctx.db.query('UPDATE kiosk_exam_pins SET salt=$1, pin_hash=$2, created_by=$3, rotated_at=$4 WHERE exam_id=$5', [salt, h, principal.userRef, ctx.nowIso(), examId]);
        else await ctx.db.query('INSERT INTO kiosk_exam_pins (exam_id, salt, pin_hash, created_by, rotated_at) VALUES ($1,$2,$3,$4,$5)', [examId, salt, h, principal.userRef, ctx.nowIso()]);
        await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'kiosk.pin.set', targetType: 'exam', targetId: examId, details: {} });
        return { examId, set: true };
      },

      /**
       * The kiosk sends the PIN inside its signed, TLS-protected request (a salted hash cannot be compared against a client-side hash, so the
       * plain PIN is checked here against the stored salted hash and never logged). Throttled per session regardless of the kiosk's own lockout.
       */
      async pin(session, { pin }) {
        if (!/^\d{6,10}$/.test(String(pin))) throw badRequest('A 6 to 10 digit pin is required');
        const since = iso(ctx.clock.now() - PIN_WINDOW_MS);
        const fails = (await ctx.db.query('SELECT COUNT(*) AS n FROM kiosk_pin_attempts WHERE session_id=$1 AND ok=0 AND at>=$2', [session.id, since])).rows[0].n;
        if (Number(fails) >= PIN_MAX_FAILS) throw tooMany('Too many wrong PIN attempts. Ask an invigilator.', Math.ceil(PIN_WINDOW_MS / 1000));
        const row = (await ctx.db.query('SELECT * FROM kiosk_exam_pins WHERE exam_id=$1', [session.exam_id])).rows[0];
        const ok = !!row && ctx.svc.kioskLaunch.safeEqual(sha(`${row.salt}|${session.exam_id}|${pin}`), row.pin_hash);
        await ctx.db.query('INSERT INTO kiosk_pin_attempts (id, session_id, ok, at) VALUES ($1,$2,$3,$4)', [uuid(), session.id, ok ? 1 : 0, ctx.nowIso()]);
        if (!ok) return { ok: false };
        const doc = await issue(session, { reason: 'supervisor_pin', by: 'supervisor_pin', instanceId: await currentInstance(session.id) });
        await ctx.record(session.id, { type: 'kiosk_exit_released', source: 'server', payload: { via: 'supervisor_pin' } });
        return { ok: true, token: doc };
      },

      async markUsed(sessionId, jti) {
        await ctx.db.query('UPDATE kiosk_exit_tokens SET used_at=$1 WHERE jti=$2 AND session_id=$3 AND used_at IS NULL', [ctx.nowIso(), jti, sessionId]);
      },
    };
  },
);
