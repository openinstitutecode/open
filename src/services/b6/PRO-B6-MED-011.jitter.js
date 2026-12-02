import { defineService } from '../../kernel/define.js';
import { stats } from './_util.js';

export const THRESHOLDS = { good: 30, degraded: 80 }; // milliseconds

export default defineService(
  { code: 'PRO-B6-MED-011', key: 'b6Jitter', name: 'Jitter Monitoring', status: 'built' },
  () => ({
    /** Browsers report inbound-rtp jitter in SECONDS; this accepts either and returns milliseconds, refusing implausible values rather than charting them. */
    toMs(value, unit = 'seconds') { const n = Number(value); if (!Number.isFinite(n) || n < 0) return null; const ms = unit === 'seconds' ? n * 1000 : n; return ms > 60000 ? null : Math.round(ms * 10) / 10; },
    classify(ms) { return ms === null || ms === undefined ? 'unknown' : ms <= THRESHOLDS.good ? 'good' : ms <= THRESHOLDS.degraded ? 'degraded' : 'poor'; },
    /** RFC 3550 style smoothing of per-interval jitter so one burst does not flip the level: j += (x - j) / 16. */
    smooth(values) { let j = null; const out = []; for (const x of values) { if (x === null || x === undefined) { out.push(j); continue; } j = j === null ? x : j + (x - j) / 16; out.push(Math.round(j * 10) / 10); } return out; },
    summarise(values) { const v = values.filter((x) => x !== null && x !== undefined); const sm = this.smooth(values); const last = sm.filter((x) => x !== null).pop() ?? null; return { ...stats(v), smoothed: last, level: this.classify(last) }; },
  }),
);
