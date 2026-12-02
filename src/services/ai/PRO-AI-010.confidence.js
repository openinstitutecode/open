import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-AI-010', key: 'confidence', name: 'Confidence Indicators', status: 'built' },
  () => ({
    /**
     * Separates what a machine merely estimated from what the platform directly observed.
     *   observed  — server/browser fact (heartbeat loss, SEB failure, focus change): no probabilistic model involved
     *   strong    — AI indicator at or above 0.85
     *   moderate  — 0.6 ≤ c < 0.85
     *   weak      — below 0.6 (kept for context, never drives priority on its own)
     */
    band(ev) {
      if (ev.category !== 'ai') return 'observed';
      const c = ev.confidence;
      if (typeof c !== 'number') return 'weak';
      return c >= 0.85 ? 'strong' : c >= 0.6 ? 'moderate' : 'weak';
    },
    weight(ev) { return { observed: 1, strong: 1, moderate: 0.6, weak: 0.15 }[this.band(ev)]; },
  }),
);
