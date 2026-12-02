import os from 'node:os';
import { execFile } from 'node:child_process';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { defineService } from '../../kernel/define.js';
import { iso, j, uuid } from '../../kernel/util.js';
import { registerHandler } from './_util.js';

export default defineService(
  { code: 'PRO-B6-AIM-011', key: 'b6ResourceMonitor', name: 'CPU/GPU Resource Monitoring', status: 'blackbox',
    limitations: 'CPU, memory and event-loop sampling is tested. GPU figures come from the nvidia-smi command and were NOT run on a machine with a GPU; without one the service reports gpu: null rather than a value.' },
  (ctx) => {
    const lag = monitorEventLoopDelay({ resolution: 20 }); lag.enable(); let lastCpu = process.cpuUsage(); let lastAt = process.hrtime.bigint();
    const gpu = () => new Promise((resolve) => { execFile('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'], { timeout: 2000 }, (err, out) => {
      if (err) return resolve(null); const gpus = String(out).trim().split('\n').map((l) => l.split(',').map((x) => Number(x.trim()))).filter((a) => a.length === 3 && a.every(Number.isFinite)).map(([util, used, total]) => ({ utilPct: util, memUsedMb: used, memTotalMb: total })); resolve(gpus.length ? gpus : null); }); });
    const sample = async () => {
      const cpu = process.cpuUsage(lastCpu); const now = process.hrtime.bigint(); const wallUs = Number(now - lastAt) / 1000; lastCpu = process.cpuUsage(); lastAt = now; const mem = process.memoryUsage();
      const m = { cpuPct: wallUs > 0 ? Math.round(((cpu.user + cpu.system) / wallUs) * 1000) / 10 : null, load1: os.loadavg()[0], cores: os.cpus().length, rssMb: Math.round(mem.rss / 1048576), heapUsedMb: Math.round(mem.heapUsed / 1048576), heapLimitMb: Math.round(((await import('node:v8')).getHeapStatistics().heap_size_limit) / 1048576), eventLoopLagP99Ms: Math.round(lag.percentile(99) / 1e4) / 100, gpu: await gpu() }; lag.reset(); return m;
    };
    const level = (m) => (m.eventLoopLagP99Ms > 500 || m.heapUsedMb / m.heapLimitMb > 0.9 || (m.gpu || []).some((g) => g.memUsedMb / g.memTotalMb > 0.95) ? 'critical' : m.eventLoopLagP99Ms > 100 || m.heapUsedMb / m.heapLimitMb > 0.75 || m.load1 / m.cores > 1.5 ? 'high' : 'ok');
    registerHandler(ctx, { type: 'resources.sample', priority: 2, timeoutMs: 15000, expectedMs: 3000, maxAttempts: 1, concurrency: 1, fn: async () => (await ctx.svc.b6ResourceMonitor.record()) });
    return {
      sample,
      async record() { const m = await sample(); const lv = level(m); await ctx.db.query('INSERT INTO b6_resource_samples (id,scope,metrics,at) VALUES ($1,$2,$3,$4)', [uuid(), 'process', j({ ...m, level: lv }), iso(ctx.clock.now())]); if (lv === 'critical') await ctx.svc.opsAlerts?.raise('resource_critical', 'process', { eventLoopLagP99Ms: m.eventLoopLagP99Ms, heapUsedMb: m.heapUsedMb }).catch(() => {}); return { ...m, level: lv }; },
      async history(limit = 100) { return (await ctx.db.query("SELECT metrics, at FROM b6_resource_samples WHERE scope='process' ORDER BY at DESC LIMIT $1", [limit])).rows.map((r) => ({ at: r.at, ...(typeof r.metrics === 'string' ? JSON.parse(r.metrics) : r.metrics) })); },
    };
  },
);
