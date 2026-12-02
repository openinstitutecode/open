import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';
import { put, rows, one, nowIso } from './_util.js';
import { ms, pj } from '../../kernel/util.js';

export const REASONS = ['track_ended', 'permission_revoked', 'wrong_surface', 'browser_error', 'user_stopped'];
export const DEFAULT_GRACE_MS = 120000;
const STEPS = { track_ended: 'Share your entire screen again.', permission_revoked: 'Allow screen sharing when your browser asks, then choose “Entire screen”.', wrong_surface: 'You shared a window or tab. Choose “Entire screen” instead.', browser_error: 'Reload this page and share your entire screen.', user_stopped: 'Sharing was stopped. Share your entire screen again to continue.' };

export default defineService(
  { code: 'PRO-B7-MED-018', key: 'b7ScreenShareRecovery', name: 'Screen-Share Failure Recovery', status: 'built' },
  (ctx) => ({
    /** Starts timing a loss. Time lost is cumulative across the session so repeated short drops cannot hide a long absence. */
    async lost(sessionId, reason) {
      if (!REASONS.includes(reason)) throw badRequest(`reason must be one of ${REASONS.join(', ')}`); const open = await one(ctx, 'SELECT id FROM b7_share_losses WHERE session_id=$1 AND ended_at IS NULL', [sessionId]);
      if (open) return { id: open.id, duplicate: true, ...(await this.budget(sessionId)) }; const id = await put(ctx, 'b7_share_losses', { session_id: sessionId, reason, started_at: nowIso(ctx) });
      await ctx.record(sessionId, { type: 'screen_share_stopped', payload: { reason } }).catch(() => {}); return { id, steps: [STEPS[reason]], ...(await this.budget(sessionId)) };
    },
    async restored(sessionId, { surface = 'monitor' } = {}) {
      const open = await one(ctx, 'SELECT * FROM b7_share_losses WHERE session_id=$1 AND ended_at IS NULL', [sessionId]); if (!open) throw notFound('No screen-share loss is open');
      const s = await one(ctx, 'SELECT policy_snapshot FROM proctoring_sessions WHERE id=$1', [sessionId]); const approved = pj(s?.policy_snapshot)?.screen?.approvedSurfaces || ['monitor']; if (!approved.includes(surface)) return { restored: false, reason: 'surface_not_approved', steps: [STEPS.wrong_surface] };
      const dur = ctx.clock.now() - ms(open.started_at); await ctx.db.query('UPDATE b7_share_losses SET ended_at=$1, duration_ms=$2, resolution=$3 WHERE id=$4', [nowIso(ctx), dur, 'restored', open.id]); return { restored: true, durationMs: dur, ...(await this.budget(sessionId)) };
    },
    async budget(sessionId, graceMs = DEFAULT_GRACE_MS) {
      const r = await rows(ctx, 'SELECT started_at,ended_at,duration_ms FROM b7_share_losses WHERE session_id=$1', [sessionId]); let total = 0; for (const x of r) total += x.ended_at ? Number(x.duration_ms) : ctx.clock.now() - ms(x.started_at);
      return { lossCount: r.length, totalLostMs: total, graceMs, exceedsGrace: total > graceMs, remainingMs: Math.max(0, graceMs - total) };
    },
    async history(sessionId) { return rows(ctx, 'SELECT id,reason,started_at,ended_at,duration_ms,resolution FROM b7_share_losses WHERE session_id=$1 ORDER BY started_at', [sessionId]); },
  }),
);
