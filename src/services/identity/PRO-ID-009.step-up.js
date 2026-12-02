import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { conflict, forbidden } from '../../kernel/errors.js';
import { iso, ms, sha256, uuid } from '../../kernel/util.js';

const TTL = 5 * 60000, MAX_ATTEMPTS = 5;

export default defineService(
  {
    code: 'PRO-ID-009', key: 'stepUp', name: 'Authentication Step-Up', status: 'built',
  },
  (ctx) => ({
    /** Called by the portal's trusted back-end/invigilator. Only the hash of the code is stored. */
    async issue(principal, sessionId) {
      await ctx.svc.rbac.authorize(principal, 'identity.review', { sessionId });
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      await ctx.db.query("UPDATE stepup_challenges SET status='expired' WHERE session_id=$1 AND status='pending'", [sessionId]);
      const id = uuid();
      await ctx.db.query("INSERT INTO stepup_challenges (id, session_id, code_hash, expires_at, attempts, status, created_at) VALUES ($1,$2,$3,$4,0,'pending',$5)",
        [id, sessionId, sha256(`${id}:${code}`), iso(ctx.clock.now() + TTL), ctx.nowIso()]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'stepup.issue', targetType: 'session', targetId: sessionId, details: { challengeId: id } });
      // out-of-band delivery straight to the candidate (the code is a secret: it is never written to the outbox). Falls back to returning it to the invigilator to read out.
      const sess = (await ctx.db.query('SELECT student_ref FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const sent = await ctx.svc.delivery.sendCandidate({ studentRef: sess.student_ref, subject: 'MEASUR verification code', text: `Your MEASUR examination verification code is ${code}. It expires in ${TTL / 60000} minutes. Never share it.` }).catch(() => ({ email: false, sms: false }));
      if (sent.email || sent.sms) return { challengeId: id, delivered: { email: sent.email, sms: sent.sms }, expiresInSec: TTL / 1000 };
      return { challengeId: id, code, delivered: null, expiresInSec: TTL / 1000 };
    },
    /** Candidate submits the code. Wrong codes count; the challenge locks after MAX_ATTEMPTS. */
    async verify(sessionId, challengeId, code) {
      const c = (await ctx.db.query("SELECT * FROM stepup_challenges WHERE id=$1 AND session_id=$2", [challengeId, sessionId])).rows[0];
      if (!c || c.status !== 'pending') throw conflict('Challenge is not active', 'challenge_inactive');
      if (ctx.clock.now() > ms(c.expires_at)) { await ctx.db.query("UPDATE stepup_challenges SET status='expired' WHERE id=$1", [c.id]); throw conflict('Code expired', 'challenge_expired'); }
      const ok = sha256(`${c.id}:${String(code)}`) === c.code_hash;
      if (!ok) {
        const attempts = Number(c.attempts) + 1;
        await ctx.db.query('UPDATE stepup_challenges SET attempts=$1, status=$2 WHERE id=$3', [attempts, attempts >= MAX_ATTEMPTS ? 'failed' : 'pending', c.id]);
        throw forbidden(attempts >= MAX_ATTEMPTS ? 'Too many wrong codes; ask an invigilator for a new code' : 'Incorrect code', 'bad_code');
      }
      await ctx.db.query("UPDATE stepup_challenges SET status='passed' WHERE id=$1", [c.id]);
      await ctx.svc.waitingRoom.tryAdmit(sessionId);
      return { passed: true };
    },
    async passed(sessionId) {
      return !!(await ctx.db.query("SELECT id FROM stepup_challenges WHERE session_id=$1 AND status='passed'", [sessionId])).rows[0];
    },
  }),
);
