import { defineService } from '../../kernel/define.js';
import { need, put, rows, nowIso } from './_util.js';
import { iso } from '../../kernel/util.js';

export const GRACE_MS = 120000;
const FINISHED = "('submitted','closed','terminated','abandoned')";

export default defineService(
  { code: 'PRO-B7-SES-023', key: 'b7ExpiryReconciliation', name: 'Session Expiry Reconciliation', status: 'built' },
  (ctx) => ({
    /** Sessions whose deadline passed more than two minutes ago but are still not finished. The regular timer sweep normally ends these; this catches the ones it missed (a stopped worker, a crash between sweeps). Paused sessions are reported as held, not expired: their clock is stopped by design. */
    async find({ graceMs = GRACE_MS } = {}) { return rows(ctx, `SELECT id,exam_id,student_ref,state,deadline_at,paused_at FROM proctoring_sessions WHERE deadline_at IS NOT NULL AND deadline_at < $1 AND state NOT IN ${FINISHED} ORDER BY deadline_at LIMIT 500`, [iso(ctx.clock.now() - graceMs)]); },
    async reconcile(principal, { dryRun = true, graceMs = GRACE_MS } = {}) {
      need(ctx, principal, 'sessions.reconcile'); const due = await this.find({ graceMs }); const held = [], expired = [], failed = [];
      for (const s of due) { if (s.paused_at || s.state === 'paused') { held.push({ id: s.id, reason: 'paused' }); continue; } if (dryRun) { expired.push({ id: s.id, deadline: s.deadline_at, wouldExpire: true }); continue; }
        try { await ctx.svc.timer.expireIfDue(s.id); const after = (await ctx.db.query('SELECT state FROM proctoring_sessions WHERE id=$1', [s.id])).rows[0]; if (after && !['submitted', 'closed', 'terminated', 'abandoned'].includes(after.state)) failed.push({ id: s.id, stillIn: after.state }); else expired.push({ id: s.id, deadline: s.deadline_at, state: after?.state }); } catch (e) { failed.push({ id: s.id, error: String(e.message).slice(0, 100) }); } }
      await put(ctx, 'b7_expiry_runs', { examined: due.length, expired: expired.length, held: held.length, actor: principal.userRef, dry_run: dryRun ? 1 : 0, at: nowIso(ctx) }); if (failed.length) await ctx.svc.opsAlerts?.raise('session_expiry_not_applied', 'sessions', { failed: failed.length }).catch(() => {}); return { dryRun, examined: due.length, expired, held, failed };
    },
    async runs(limit = 20) { return (await rows(ctx, 'SELECT examined,expired,held,actor,dry_run,at FROM b7_expiry_runs ORDER BY at DESC LIMIT $1', [Math.min(100, limit)])); },
  }),
);
