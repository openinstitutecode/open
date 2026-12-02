import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B5-EVT-017', key: 'b5EventMetrics', name: 'Event Processing Metrics', status: 'built' },
  () => {
    const c = { published: 0, delivered: 0, retried: 0, dead: 0, deduplicated: 0, failed: 0 }; const lat = [];
    return {
      count(k, n = 1) { c[k] = (c[k] || 0) + n; },
      latency(ms) { lat.push(ms); if (lat.length > 2000) lat.shift(); },
      snapshot() { const s = [...lat].sort((a, b) => a - b); const q = (p) => (s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null); return { ...c, latencyMs: { samples: s.length, p50: q(0.5), p95: q(0.95), max: s[s.length - 1] ?? null } }; },
    };
  },
);
