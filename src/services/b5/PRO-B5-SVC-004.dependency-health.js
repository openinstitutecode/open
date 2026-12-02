import fs from 'node:fs';
import path from 'node:path';
import { defineService } from '../../kernel/define.js';
import { ms, uuid } from '../../kernel/util.js';
import { OPTIONAL_PROVIDERS } from '../../lib/service-manifest.js';

export default defineService(
  { code: 'PRO-B5-SVC-004', key: 'b5DependencyHealth', name: 'Dependency Health Aggregation', status: 'built' },
  (ctx) => ({
    /** One probe per category (database, queue, storage, identity, media, ai) plus every configured optional provider; each is time-bounded. */
    async aggregate() {
      const T = (n, fn) => ctx.svc.b5DependencyTimeout.run(n, fn, { timeoutMs: 3000 });
      const out = [];
      const probe = async (name, category, mandatory, fn) => {
        const t0 = Date.now();
        try { const r = await T(name, fn); out.push({ name, category, mandatory, status: r.status || 'ok', detail: r.detail || {}, latencyMs: Date.now() - t0 }); }
        catch (e) { out.push({ name, category, mandatory, status: 'down', detail: { error: e.code === 'timeout' ? 'timeout' : 'probe failed' }, latencyMs: Date.now() - t0 }); }
      };
      await probe('database', 'database', true, async () => { await ctx.db.query('SELECT 1'); return { detail: ctx.db.poolStats?.() || {} }; });
      await probe('job-queue', 'queue', true, async () => {
        const r = (await ctx.db.query("SELECT status, COUNT(*) AS n, MIN(run_after) AS oldest FROM b5_jobs WHERE status IN ('queued','running','dead') GROUP BY status")).rows;
        const n = (s) => Number(r.find((x) => x.status === s)?.n || 0); const oldest = r.find((x) => x.status === 'queued')?.oldest;
        const lagSec = oldest ? Math.max(0, Math.round((ctx.clock.now() - ms(oldest)) / 1000)) : 0;
        return { status: n('dead') > 0 || lagSec > 300 ? 'degraded' : 'ok', detail: { queued: n('queued'), running: n('running'), dead: n('dead'), oldestQueuedLagSec: lagSec } };
      });
      await probe('evidence-store', 'storage', true, async () => { const p = path.join(ctx.config.evidenceDir, `.probe-${uuid()}`); fs.mkdirSync(ctx.config.evidenceDir, { recursive: true }); fs.writeFileSync(p, 'x'); fs.unlinkSync(p); return {}; });
      await probe('identity-provider', 'identity', false, async () => {
        if (!ctx.config.oidc.jwksUrl) return { status: 'unconfigured', detail: { mode: ctx.config.jwt.allowHs256 ? 'hs256-only' : 'none' } };
        const k = ctx.svc.portalAuth.keyStatus?.() || {}; return { status: k.keys || k.count ? 'ok' : 'degraded', detail: { keys: k.keys ?? k.count ?? 0 } };
      });
      await probe('media', 'media', false, async () => ({ status: ctx.config.media.provider === 'external' && !ctx.config.media.external.url ? 'degraded' : 'ok', detail: { provider: ctx.config.media.provider, iceServers: ctx.config.media.iceServers.length } }));
      await probe('ai', 'ai', false, async () => { const open = (await ctx.db.query("SELECT detector FROM ai_circuits WHERE state='open'")).rows; return { status: open.length ? 'degraded' : 'ok', detail: { openCircuits: open.map((r) => r.detector) } }; });
      for (const p of OPTIONAL_PROVIDERS) {
        if (!p.configured(ctx.config)) { out.push({ name: p.id, category: 'optional-provider', mandatory: false, status: 'unconfigured', detail: {}, latencyMs: 0 }); continue; }
        const st = ctx.svc.b5OptionalDeps.state()[p.id];
        out.push({ name: p.id, category: 'optional-provider', mandatory: false, status: st?.state === 'open' ? 'degraded' : 'ok', detail: st ? { failures: st.failures, state: st.state } : {}, latencyMs: 0 });
      }
      const mandatoryDown = out.some((d) => d.mandatory && d.status === 'down');
      const anyDegraded = out.some((d) => ['degraded', 'down'].includes(d.status));
      return { status: mandatoryDown ? 'down' : anyDegraded ? 'degraded' : 'ok', dependencies: out };
    },
  }),
);
