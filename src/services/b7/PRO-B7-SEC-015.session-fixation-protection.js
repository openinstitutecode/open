import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { one } from './_util.js';

/** Moments at which a candidate's privileges or trust level change, so any token held from before must stop working. */
export const ROTATE_ON = ['consent_accepted', 'identity_verified', 'device_bound', 'session_started', 'recovery_granted', 'device_replaced', 'locked'];

export default defineService(
  { code: 'PRO-B7-SEC-015', key: 'b7SessionFixation', name: 'Session Fixation Protection', status: 'built' },
  (ctx) => ({
    /** Bumps the session's token epoch so every token minted before this moment is refused, then audits the rotation. Returns the new epoch; the caller issues a fresh token. */
    async rotate(sessionId, reason) {
      if (!ROTATE_ON.includes(reason)) throw new Error(`unknown rotation reason ${reason}`); const before = await one(ctx, 'SELECT token_epoch FROM proctoring_sessions WHERE id=$1', [sessionId]); if (!before) throw notFound('No such session');
      await ctx.svc.sessionToken.revokeAll(sessionId); const after = await one(ctx, 'SELECT token_epoch FROM proctoring_sessions WHERE id=$1', [sessionId]); await ctx.svc.auditLog.record({ actor: 'system', role: 'service', action: 'session.token_rotated', targetType: 'session', targetId: sessionId, details: { reason, from: Number(before.token_epoch), to: Number(after.token_epoch) } }); return { epoch: Number(after.token_epoch), reason };
    },
    /** A token whose epoch is behind the session's was minted before a rotation: it is a fixation candidate (a token an attacker planted or captured earlier). */
    async isStale(claims) { const s = await one(ctx, 'SELECT token_epoch FROM proctoring_sessions WHERE id=$1', [claims.sid]); return !s || Number(s.token_epoch) !== Number(claims.ep); },
    /** Issuance rule: a token handed out before consent must differ from the one used after the session starts. This checks two tokens' claim sets obey it. */
    assessPair(before, after) { const p = []; if (before.jti === after.jti) p.push('same jti before and after the privilege change'); if (Number(after.ep) <= Number(before.ep)) p.push('epoch did not advance'); if (before.sid !== after.sid) p.push('tokens belong to different sessions'); return { ok: p.length === 0, problems: p }; },
  }),
);
