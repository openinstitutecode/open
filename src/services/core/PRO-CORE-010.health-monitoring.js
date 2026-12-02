import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { iso, j, ms, pj, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-CORE-010', key: 'health', name: 'Proctoring Health Monitoring', status: 'built' },
  (ctx) => ({
    async report(service, status, detail = {}, latencyMs = null) {
      await ctx.db.query('INSERT INTO proctoring_service_health (id, service, status, detail, latency_ms, checked_at) VALUES ($1,$2,$3,$4,$5,$6)',
        [uuid(), service, status, j(detail), latencyMs, iso(ctx.clock.now())]);
    },

    /** Active probes of the things proctoring depends on. Each result is also stored. */
    async selfCheck() {
      const results = [];
      const run = async (service, fn) => {
        const t0 = Date.now();
        try {
          const r = await fn();
          const status = r.status || 'ok';
          results.push({ service, status, detail: r.detail || {}, latencyMs: Date.now() - t0 });
        } catch (e) {
          results.push({ service, status: 'down', detail: { error: e.message }, latencyMs: Date.now() - t0 });
        }
      };
      await run('database', async () => { await ctx.db.query('SELECT 1 AS ok'); return {}; });
      await run('evidence_store', async () => {
        fs.mkdirSync(ctx.config.evidenceDir, { recursive: true });
        const probe = path.join(ctx.config.evidenceDir, `.probe-${uuid()}`);
        fs.writeFileSync(probe, 'x'); fs.unlinkSync(probe);
        return {};
      });
      await run('evidence_uploads', async () => {
        const stuck = (await ctx.db.query("SELECT created_at FROM proctoring_evidence WHERE state='uploading'")).rows
          .filter((r) => ctx.clock.now() - ms(r.created_at) > 15 * 60000).length;
        return { status: stuck > 0 ? 'degraded' : 'ok', detail: { stuckUploads: stuck } };
      });
      await run('event_delivery', async () => {
        const rows = (await ctx.db.query("SELECT status, next_attempt_at FROM integration_outbox WHERE status IN ('pending','failed','dead')")).rows;
        const late = rows.filter((r) => ctx.clock.now() - ms(r.next_attempt_at) > 5 * 60000).length;
        const dead = rows.filter((r) => r.status === 'dead').length;
        return { status: dead > 0 || late > 20 ? 'degraded' : 'ok', detail: { pending: rows.length, late, dead } };
      });
      await run('audit_chain', async () => {
        const v = await ctx.svc.auditLog.verify();
        return { status: v.ok ? 'ok' : 'down', detail: v };
      });
      for (const r of results) await this.report(r.service, r.status, r.detail, r.latencyMs);
      const worst = results.some((r) => r.status === 'down') ? 'down' : results.some((r) => r.status === 'degraded') ? 'degraded' : 'ok';
      return { status: worst, results };
    },

    /** Latest status per service. */
    async snapshot() {
      const rows = (await ctx.db.query('SELECT service, status, detail, latency_ms, checked_at FROM proctoring_service_health ORDER BY checked_at DESC')).rows;
      const seen = new Map();
      for (const r of rows) if (!seen.has(r.service)) seen.set(r.service, { service: r.service, status: r.status, detail: pj(r.detail), latencyMs: r.latency_ms, checkedAt: ms(r.checked_at) });
      return [...seen.values()];
    },
  }),
);
