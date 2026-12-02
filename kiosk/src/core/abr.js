// PR023 adaptive bitrate controller (pure). Fed with WebRTC stats samples every few seconds, it moves the proctoring streams between
// quality tiers. Audio is protected first: video is degraded and finally paused before audio is touched. Moves down are quick (two
// bad samples), moves up are slow (six good samples) so the stream does not oscillate on a marginal connection.
export const TIERS = [
  { name: 'high', video: { maxBitrate: 700000, scaleResolutionDownBy: 1, maxFramerate: 20 }, screen: { maxBitrate: 500000, scaleResolutionDownBy: 1, maxFramerate: 5 }, audio: { maxBitrate: 40000 } },
  { name: 'medium', video: { maxBitrate: 350000, scaleResolutionDownBy: 1.5, maxFramerate: 15 }, screen: { maxBitrate: 250000, scaleResolutionDownBy: 1.5, maxFramerate: 3 }, audio: { maxBitrate: 32000 } },
  { name: 'low', video: { maxBitrate: 150000, scaleResolutionDownBy: 2, maxFramerate: 8 }, screen: { maxBitrate: 100000, scaleResolutionDownBy: 2, maxFramerate: 1 }, audio: { maxBitrate: 24000 } },
  { name: 'minimal', video: { maxBitrate: 60000, scaleResolutionDownBy: 4, maxFramerate: 4 }, screen: { maxBitrate: 40000, scaleResolutionDownBy: 4, maxFramerate: 1 }, audio: { maxBitrate: 16000 } },
  { name: 'audio_only', video: null, screen: null, audio: { maxBitrate: 16000 } },
];

export function sampleFromStats(prev, cur) {
  // prev/cur = { bytesSent, packetsSent, packetsLost, rttMs, availableKbps, ts }
  if (!prev || cur.ts <= prev.ts) return { kbps: null, lossPct: 0, rttMs: cur.rttMs ?? null, availableKbps: cur.availableKbps ?? null };
  const dt = (cur.ts - prev.ts) / 1000;
  const kbps = ((cur.bytesSent - prev.bytesSent) * 8) / 1000 / dt;
  const sent = cur.packetsSent - prev.packetsSent;
  const lost = cur.packetsLost - prev.packetsLost;
  return { kbps, lossPct: sent > 0 ? Math.max(0, (lost / (sent + lost)) * 100) : 0, rttMs: cur.rttMs ?? null, availableKbps: cur.availableKbps ?? null };
}

export class AbrController {
  constructor({ startTier = 0, downAfter = 2, upAfter = 6, minTier = 0, maxTier = TIERS.length - 1 } = {}) {
    this.tier = startTier;
    this.downAfter = downAfter;
    this.upAfter = upAfter;
    this.minTier = minTier;
    this.maxTier = maxTier;
    this.bad = 0;
    this.good = 0;
    this.history = [];
  }

  get current() {
    return TIERS[this.tier];
  }

  /** Quality verdict for one sample: 'bad', 'good' or 'neutral'. */
  static judge(s, tier) {
    const target = (tier.video?.maxBitrate || 0) + (tier.screen?.maxBitrate || 0) + (tier.audio?.maxBitrate || 0);
    if (s.lossPct > 5 || (s.rttMs !== null && s.rttMs > 600)) return 'bad';
    if (s.availableKbps !== null && target && s.availableKbps * 1000 < target * 0.85) return 'bad';
    if (s.lossPct < 1.5 && (s.rttMs === null || s.rttMs < 300) && (s.availableKbps === null || !target || s.availableKbps * 1000 > target * 1.6)) return 'good';
    return 'neutral';
  }

  /** Returns the new tier object when it changed, otherwise null. */
  update(sample) {
    const v = AbrController.judge(sample, this.current);
    if (v === 'bad') { this.bad += 1; this.good = 0; } else if (v === 'good') { this.good += 1; this.bad = 0; } else { this.bad = Math.max(0, this.bad - 1); this.good = Math.max(0, this.good - 1); }
    let moved = 0;
    if (this.bad >= this.downAfter && this.tier < this.maxTier) { this.tier += sample.lossPct > 15 ? 2 : 1; this.tier = Math.min(this.tier, this.maxTier); moved = 1; } else if (this.good >= this.upAfter && this.tier > this.minTier) { this.tier -= 1; moved = -1; }
    if (!moved) return null;
    this.bad = this.good = 0;
    this.history.push({ tier: this.current.name, verdict: v });
    return this.current;
  }

  /** Server-requested clamp (bandwidth plan from the heartbeat reply). */
  clamp(name) {
    const i = TIERS.findIndex((t) => t.name === name);
    if (i >= 0) { this.minTier = i; if (this.tier < i) this.tier = i; }
  }
}

/** The sender parameters to apply for a given media kind. */
export function senderParams(tier, kind) {
  const p = tier[kind];
  return p ? { active: true, ...p } : { active: false };
}
