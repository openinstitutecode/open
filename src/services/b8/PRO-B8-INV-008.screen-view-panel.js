import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, age, sum } from './_b8.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-INV-008', key: 'b8InvScreen', name: 'Screen-View Panel', status: 'ui_untested', limitations: 'Share state, loss history and totals are tested through the API with seeded rows; the live screen video and the panel page were NOT run in a browser.' },
  (ctx) => ({
    async panel(p, sessionId) {
      need(ctx, p, 'live.board.view'); const s = await oneScoped(ctx, p, sessionId); const pol = typeof s.policy_snapshot === 'string' ? JSON.parse(s.policy_snapshot) : s.policy_snapshot; const required = !!pol?.screen && pol.screen.mode !== 'off';
      const stream = (await rows(ctx, "SELECT state,started_at,last_frame_at,lost_since FROM proctoring_streams WHERE session_id=$1 AND kind='screen'", [sessionId]))[0]; const losses = await rows(ctx, 'SELECT reason,started_at,ended_at,duration_ms,resolution FROM b7_share_losses WHERE session_id=$1 ORDER BY started_at', [sessionId]);
      const now = ctx.clock.now(); const total = losses.reduce((a, l) => a + (l.ended_at ? Number(l.duration_ms || 0) : now - ms(l.started_at)), 0); const open = losses.find((l) => !l.ended_at);
      const focus = await rows(ctx, "SELECT type,occurred_at FROM proctoring_events WHERE session_id=$1 AND type IN ('focus_lost','visibility_hidden','fullscreen_exit','display_change','screen_share_stopped') ORDER BY seq DESC LIMIT 10", [sessionId]);
      return { sessionId, required, feed: stream ? { state: stream.state, lastFrameAgeMs: age(ctx, stream.last_frame_at) } : { state: 'none' }, shareLosses: { count: losses.length, totalMs: total, open: open ? { reason: open.reason, sinceMs: now - ms(open.started_at) } : null, recent: losses.slice(-5).map((l) => ({ reason: l.reason, durationMs: l.ended_at ? Number(l.duration_ms || 0) : null, resolution: l.resolution })) }, recentFocusEvents: focus.map((e) => ({ type: e.type, at: e.occurred_at })), health: !required ? 'not_required' : open || stream?.state === 'lost' ? 'bad' : stream?.state === 'live' ? 'ok' : 'warn' };
    },
  }),
);
