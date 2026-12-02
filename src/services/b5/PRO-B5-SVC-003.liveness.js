import { monitorEventLoopDelay } from 'node:perf_hooks';
import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B5-SVC-003', key: 'b5Liveness', name: 'Service Liveness Endpoint', status: 'built' },
  () => {
    const h = monitorEventLoopDelay({ resolution: 20 }); let started = false;
    return {
      /** Liveness depends ONLY on this process answering and its event loop not being wedged; it never probes the database, so a database outage cannot make an orchestrator restart healthy API pods. */
      check({ maxLoopLagMs = 2000 } = {}) {
        if (!started) { h.enable(); started = true; }
        const lagMs = Math.round(h.max / 1e6) || 0; const p99 = Math.round(h.percentile(99) / 1e6) || 0; h.reset();
        return { alive: lagMs <= maxLoopLagMs, eventLoopLagMs: lagMs, eventLoopP99Ms: p99, uptimeSec: Math.round(process.uptime()), pid: process.pid };
      },
    };
  },
);
