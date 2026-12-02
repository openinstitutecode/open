import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { rows } from './_util.js';

const NAME = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
const esc = (v) => String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
const labelText = (l) => { const k = Object.keys(l || {}).sort(); return k.length ? `{${k.map((x) => `${x}="${esc(l[x])}"`).join(',')}}` : ''; };
export const BUCKETS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];

export default defineService(
  { code: 'PRO-B7-OBS-004', key: 'b7Metrics', name: 'Service Metrics Collection', status: 'built' },
  (ctx) => {
    const reg = (ctx.b7MetricReg ||= new Map());
    const get = (name, type, help) => { if (!NAME.test(name)) throw badRequest('bad metric name'); let m = reg.get(name); if (!m) { m = { type, help, series: new Map() }; reg.set(name, m); } else if (m.type !== type) throw badRequest(`metric ${name} is a ${m.type}`); return m; };
    const key = (l) => JSON.stringify(Object.entries(l || {}).sort());
    return {
      inc(name, labels = {}, by = 1, help = '') { const m = get(name, 'counter', help); const k = key(labels); const s = m.series.get(k) || { labels, v: 0 }; s.v += by; m.series.set(k, s); },
      set(name, labels = {}, v, help = '') { const m = get(name, 'gauge', help); m.series.set(key(labels), { labels, v }); },
      observe(name, labels = {}, v, help = '') { const m = get(name, 'histogram', help); const k = key(labels); const s = m.series.get(k) || { labels, counts: BUCKETS.map(() => 0), sum: 0, n: 0 }; BUCKETS.forEach((b, i) => { if (v <= b) s.counts[i]++; }); s.sum += v; s.n++; m.series.set(k, s); },
      /** Database-derived gauges, computed at scrape time so they cannot drift from the tables. */
      async collect() {
        const g = async (name, help, sql, lbl) => { try { for (const r of await rows(ctx, sql)) this.set(name, { [lbl]: r.k }, Number(r.n), help); } catch { /* table missing on an older schema */ } };
        await g('proctor_sessions', 'Sessions by state', 'SELECT state AS k, COUNT(*) AS n FROM proctoring_sessions GROUP BY state', 'state'); await g('proctor_jobs', 'Background jobs by status', 'SELECT status AS k, COUNT(*) AS n FROM b5_jobs GROUP BY status', 'status'); await g('proctor_outbox', 'Integration outbox by status', 'SELECT status AS k, COUNT(*) AS n FROM integration_outbox GROUP BY status', 'status');
        await g('proctor_notifications', 'Notifications by status', 'SELECT status AS k, COUNT(*) AS n FROM b5_notifications GROUP BY status', 'status'); await g('proctor_evidence', 'Evidence items by state', 'SELECT state AS k, COUNT(*) AS n FROM proctoring_evidence GROUP BY state', 'state'); await g('proctor_ops_alerts', 'Operational alerts by state', 'SELECT state AS k, COUNT(*) AS n FROM ops_alerts GROUP BY state', 'state');
        const mem = process.memoryUsage(); this.set('process_resident_memory_bytes', {}, mem.rss, 'Resident memory'); this.set('process_heap_used_bytes', {}, mem.heapUsed, 'Heap in use'); this.set('process_uptime_seconds', {}, Math.round(process.uptime()), 'Process uptime'); const p = ctx.db.poolStats?.(); if (p) { this.set('proctor_db_pool_total', {}, p.total); this.set('proctor_db_pool_idle', {}, p.idle); this.set('proctor_db_pool_waiting', {}, p.waiting); }
      },
      /** Prometheus text exposition format 0.0.4. */
      async render() {
        await this.collect(); const out = [];
        for (const [name, m] of [...reg.entries()].sort()) { out.push(`# HELP ${name} ${m.help || name}`, `# TYPE ${name} ${m.type}`);
          for (const s of m.series.values()) { if (m.type === 'histogram') { BUCKETS.forEach((b, i) => out.push(`${name}_bucket${labelText({ ...s.labels, le: b })} ${s.counts[i]}`)); out.push(`${name}_bucket${labelText({ ...s.labels, le: '+Inf' })} ${s.n}`, `${name}_sum${labelText(s.labels)} ${s.sum}`, `${name}_count${labelText(s.labels)} ${s.n}`); } else out.push(`${name}${labelText(s.labels)} ${s.v}`); } }
        return `${out.join('\n')}\n`;
      },
      reset() { reg.clear(); },
    };
  },
);
