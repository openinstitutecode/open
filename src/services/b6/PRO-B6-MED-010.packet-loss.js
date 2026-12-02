import { defineService } from '../../kernel/define.js';
import { stats } from './_util.js';

export const THRESHOLDS = { good: 2, degraded: 8 }; // percent

export default defineService(
  { code: 'PRO-B6-MED-010', key: 'b6PacketLoss', name: 'Packet-Loss Monitoring', status: 'built' },
  () => ({
    /** From two cumulative WebRTC inbound-rtp readings. A counter reset (browser restart of the connection) yields null rather than a negative or inflated figure. */
    between(prev, cur) {
      if (!prev || !cur) return null; const lost = cur.packetsLost - prev.packetsLost; const recv = cur.packetsReceived - prev.packetsReceived;
      if (!Number.isFinite(lost) || !Number.isFinite(recv) || lost < 0 || recv < 0 || lost + recv === 0) return null; return Math.round((lost / (lost + recv)) * 10000) / 100;
    },
    classify(pct) { return pct === null ? 'unknown' : pct <= THRESHOLDS.good ? 'good' : pct <= THRESHOLDS.degraded ? 'degraded' : 'poor'; },
    /** Summary of recent samples (percentages). Sustained loss matters more than one spike, so `sustained` needs 3 consecutive bad samples. */
    summarise(samples) {
      const v = samples.filter((x) => x !== null && x !== undefined); let run = 0; let best = 0; for (const x of samples) { if (x !== null && x > THRESHOLDS.degraded) { run++; best = Math.max(best, run); } else run = 0; }
      return { ...stats(v), level: this.classify(v.length ? v[v.length - 1] : null), sustained: best >= 3 };
    },
  }),
);
