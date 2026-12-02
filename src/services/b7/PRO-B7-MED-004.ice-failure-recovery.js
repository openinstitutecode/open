import { defineService } from '../../kernel/define.js';
import { put, rows, count, nowIso } from './_util.js';

export const STATES = ['new', 'checking', 'connected', 'completed', 'disconnected', 'failed', 'closed'];

export default defineService(
  { code: 'PRO-B7-MED-004', key: 'b7IceRecovery', name: 'ICE Failure Recovery', status: 'blackbox', limitations: 'The recovery ladder (wait, restart ICE, force relay, switch provider, hand to support), the attempt budget and persistence are tested. NOT run in a browser: RTCPeerConnection.restartIce(), iceTransportPolicy=relay and a re-offer over the signalling mailbox were never exercised against real ICE.' },
  (ctx) => ({
    /** Pure decision: what should the publisher do now? `attempt` counts recovery attempts already made for this stream. */
    decide({ iceState, attempt = 0, hasTurn = true, relayForced = false, externalAvailable = false }) {
      if (!STATES.includes(iceState)) return { action: 'ignore', reason: 'unknown_state' };
      if (['new', 'checking', 'connected', 'completed', 'closed'].includes(iceState)) return { action: 'none', reason: iceState };
      if (iceState === 'disconnected') return attempt === 0 ? { action: 'wait', waitMs: 5000, reason: 'brief_disconnects_often_self_heal' } : { action: 'restart_ice', reason: 'still_disconnected' };
      if (attempt === 0) return { action: 'restart_ice', reason: 'ice_failed' };
      if (attempt === 1 && hasTurn && !relayForced) return { action: 'force_relay', reason: 'direct_path_failed', iceTransportPolicy: 'relay' };
      if (attempt <= 2 && externalAvailable) return { action: 'switch_provider', to: 'external', reason: 'peer_to_peer_failed' };
      return { action: 'hand_to_support', reason: 'recovery_budget_exhausted', candidateMessage: 'We could not connect your camera. A member of staff will help you; your answers are saved.' };
    },
    /** Reports a state change and returns the next step; the attempt number comes from the database so a page reload cannot reset it. */
    async report(sessionId, streamKind, iceState, { hasTurn, externalAvailable } = {}) {
      const attempt = await count(ctx, "SELECT COUNT(*) AS n FROM b7_ice_steps WHERE session_id=$1 AND stream_kind=$2 AND action IN ('restart_ice','force_relay','switch_provider')", [sessionId, streamKind]);
      const relayForced = (await count(ctx, "SELECT COUNT(*) AS n FROM b7_ice_steps WHERE session_id=$1 AND stream_kind=$2 AND action='force_relay'", [sessionId, streamKind])) > 0;
      const d = this.decide({ iceState, attempt, relayForced, hasTurn: hasTurn ?? (ctx.config.media?.iceServers || []).some((s) => [].concat(s.urls || []).some((u) => /^turns?:/i.test(u))), externalAvailable: externalAvailable ?? (ctx.config.media?.provider === 'external' && !!ctx.svc.externalVideo?.enabled?.()) });
      if (d.action !== 'none' && d.action !== 'ignore') await put(ctx, 'b7_ice_steps', { session_id: sessionId, stream_kind: streamKind, attempt: attempt + 1, action: d.action, ice_state: iceState, at: nowIso(ctx) });
      if (d.action === 'hand_to_support') await ctx.svc.opsAlerts?.raise('ice_recovery_exhausted', `${sessionId}:${streamKind}`, { sessionId, streamKind }).catch(() => {});
      return { ...d, attempt: attempt + 1 };
    },
    async history(sessionId) { return rows(ctx, 'SELECT stream_kind,attempt,action,ice_state,at FROM b7_ice_steps WHERE session_id=$1 ORDER BY at, attempt', [sessionId]); },
    /** A connected stream clears its budget so a later, unrelated failure starts again from the first step. */
    async reset(sessionId, streamKind) { await ctx.db.query('DELETE FROM b7_ice_steps WHERE session_id=$1 AND stream_kind=$2', [sessionId, streamKind]); return { reset: true }; },
  }),
);
