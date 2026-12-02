import { defineService } from '../../kernel/define.js';
import { conflict, notFound } from '../../kernel/errors.js';
import { need, one, rows, nowIso } from './_util.js';
import { iso, ms } from '../../kernel/util.js';

export const MAX_AUTO_CREDIT_MS = 180000, MAX_TOTAL_AUTO_CREDIT_MS = 600000;

export default defineService(
  { code: 'PRO-B7-SES-010', key: 'b7NetworkRecovery', name: 'Network Interruption Recovery', status: 'built' },
  (ctx) => ({
    /** Time credit for a connectivity loss: the candidate lost working time through no action of their own. The whole gap up to 3 minutes per interruption (10 minutes per session) is credited automatically when the candidate resumed on their own; anything longer, or any case where the cause is unclear, is left for a person to decide. */
    suggest(gapMs, creditedSoFarMs = 0) { const room = Math.max(0, MAX_TOTAL_AUTO_CREDIT_MS - creditedSoFarMs); const auto = Math.min(gapMs, MAX_AUTO_CREDIT_MS, room); return { gapMs, autoCreditMs: auto, needsDecision: gapMs > auto, reason: gapMs > MAX_AUTO_CREDIT_MS ? 'gap longer than automatic limit' : auto < gapMs ? 'session total limit reached' : 'within automatic limit' }; },
    /** Applies the credit to an ended interruption: moves the deadline later by that amount, records who decided, and never credits the same interruption twice. */
    async credit(principal, sessionId, interruptionId, { creditMs = null, reason = 'network interruption' } = {}) {
      need(ctx, principal, 'interruption.record'); const i = await one(ctx, 'SELECT * FROM session_interruptions WHERE id=$1 AND session_id=$2', [interruptionId, sessionId]); if (!i) throw notFound('No such interruption'); if (!i.ended_at) throw conflict('interruption is still open', 'interruption_open');
      if (await one(ctx, 'SELECT 1 AS x FROM b7_time_credits WHERE session_id=$1 AND interruption_id=$2', [sessionId, interruptionId])) throw conflict('this interruption was already credited', 'already_credited');
      const sofar = Number((await one(ctx, 'SELECT COALESCE(SUM(credited_ms),0) AS n FROM b7_time_credits WHERE session_id=$1', [sessionId])).n); const s = this.suggest(Number(i.duration_ms ?? ms(i.ended_at) - ms(i.started_at)), sofar); let amount = creditMs ?? s.autoCreditMs; const manual = creditMs !== null; if (manual && !ctx.svc.rbac.hasPermission(principal, 'session.resume') && !ctx.svc.rbac.hasPermission(principal, 'sessions.reconcile')) amount = Math.min(amount, s.autoCreditMs); if (amount <= 0) throw conflict('nothing to credit', 'no_credit');
      const sess = await one(ctx, 'SELECT deadline_at,state FROM proctoring_sessions WHERE id=$1', [sessionId]); if (!sess?.deadline_at || ['submitted', 'closed', 'terminated', 'abandoned'].includes(sess.state)) throw conflict('session is not running', 'session_finished');
      await ctx.db.query('UPDATE proctoring_sessions SET deadline_at=$1 WHERE id=$2', [iso(ms(sess.deadline_at) + amount), sessionId]); await ctx.db.query('INSERT INTO b7_time_credits (id,session_id,interruption_id,credited_ms,reason,decided_by,at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [`tc:${interruptionId}`, sessionId, interruptionId, amount, String(reason).slice(0, 200), principal.userRef, nowIso(ctx)]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'session.time_credited', targetType: 'session', targetId: sessionId, details: { interruptionId, creditedMs: amount, manual } }); return { creditedMs: amount, newDeadline: iso(ms(sess.deadline_at) + amount), manual };
    },
    async credits(sessionId) { return rows(ctx, 'SELECT interruption_id,credited_ms,reason,decided_by,at FROM b7_time_credits WHERE session_id=$1 ORDER BY at', [sessionId]); },
  }),
);
