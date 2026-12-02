import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { LADDERS } from './PRO-B7-MED-009.adaptive-media-quality.js';

/** Which streams matter most when the uplink cannot carry everything: audio first (cheap and decisive), then the face, then the screen, then the second camera. */
export const PRIORITY = ['mic', 'primary_cam', 'screen', 'secondary_cam'];

export default defineService(
  { code: 'PRO-B7-MED-020', key: 'b7LowBandwidth', name: 'Low-Bandwidth Degradation', status: 'built' },
  () => ({
    /** Spends 80% of the measured uplink (headroom for signalling and bursts) on the highest tier of each stream in priority order, drops a stream to periodic snapshots when even its lowest tier does not fit, and states the result so a poor connection is never mistaken for misconduct. */
    plan({ uplinkKbps, streams = PRIORITY, minimumTier = {} }) {
      if (!Number.isFinite(Number(uplinkKbps)) || Number(uplinkKbps) <= 0) throw badRequest('uplinkKbps must be a positive number');
      let budget = Number(uplinkKbps) * 0.8; const out = []; const order = PRIORITY.filter((k) => streams.includes(k));
      order.forEach((kind, i) => { const ladder = LADDERS[kind]; const remainingStreams = order.length - i - 1; const reserve = remainingStreams ? Math.min(budget * 0.3, 60) : 0; let tier = 0; while (tier < ladder.length - 1 && ladder[tier].kbps > budget - reserve) tier++;
        const floor = Math.min(ladder.length - 1, minimumTier[kind] ?? ladder.length - 1); if (tier > floor) tier = floor; const t = ladder[tier];
        if (t.kbps > budget) { out.push({ kind, mode: 'snapshots', everySec: kind === 'screen' ? 10 : 15, kbps: 8, tier: null }); budget -= 8; } else { out.push({ kind, mode: 'stream', tier, ...t }); budget -= t.kbps; } });
      const degraded = out.filter((o) => o.mode === 'snapshots' || o.tier > 0).map((o) => o.kind);
      return { uplinkKbps: Number(uplinkKbps), streams: out, degraded, usedKbps: Math.round(Number(uplinkKbps) * 0.8 - budget), noPenalty: true, candidateMessage: degraded.length ? 'Your connection is slow, so video quality is reduced. This will not be held against you.' : null };
    },
    /** True when the connection is too weak to monitor at all and an alternative arrangement (ACC-012) should be offered. */
    needsAlternative(plan) { return plan.streams.filter((s) => s.mode === 'snapshots').length >= 2 || plan.usedKbps < 40; },
  }),
);
