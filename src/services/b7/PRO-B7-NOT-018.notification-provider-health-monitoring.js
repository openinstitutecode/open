import net from 'node:net';
import { defineService } from '../../kernel/define.js';
import { need, put, rows, nowIso } from './_util.js';
import { iso } from '../../kernel/util.js';

const tcp = (host, port, timeoutMs = 3000) => new Promise((resolve) => { const t0 = Date.now(); const s = net.connect({ host, port }); const done = (ok, detail) => { s.destroy(); resolve({ ok, detail, ms: Date.now() - t0 }); }; s.setTimeout(timeoutMs, () => done(false, 'timeout')); s.on('connect', () => done(true)); s.on('error', (e) => done(false, String(e.code || e.message).slice(0, 60))); });

export default defineService(
  { code: 'PRO-B7-NOT-018', key: 'b7ProviderHealth', name: 'Notification Provider Health Monitoring', status: 'blackbox', limitations: 'TCP reachability probes (SMTP host and port) and HTTP probes (SMS gateway, pager, helpdesk) are tested against local sockets and an injected fetch. NO real SMTP server, SMS gateway or pager service was contacted, so authentication and delivery behaviour are untested.' },
  (ctx) => ({
    /** Probes every configured provider: SMTP by opening a TCP connection to its host and port, the HTTP providers by a HEAD request that counts any answer below 500 as reachable (we are not sending a message). The result is stored. */
    async probe({ fetchImpl = ctx.fetchImpl || globalThis.fetch } = {}) {
      const c = ctx.config.channels || {}; const out = [];
      if (c.smtpUrl) { try { const u = new URL(c.smtpUrl); const r = await tcp(u.hostname, Number(u.port) || (u.protocol === 'smtps:' ? 465 : 587)); out.push({ provider: 'smtp', ...r }); } catch { out.push({ provider: 'smtp', ok: false, detail: 'bad SMTP URL' }); } }
      for (const [name, url] of [['sms', c.smsUrl], ['pager', c.pagerUrl], ['helpdesk', c.helpdeskUrl]]) { if (!url) continue; const t0 = Date.now(); try { const res = await fetchImpl(url, { method: 'HEAD', signal: AbortSignal.timeout(4000) }); out.push({ provider: name, ok: res.status < 500, detail: res.status < 500 ? undefined : `HTTP ${res.status}`, ms: Date.now() - t0 }); } catch (e) { out.push({ provider: name, ok: false, detail: String(e.message).slice(0, 80), ms: Date.now() - t0 }); } }
      for (const r of out) await put(ctx, 'b7_provider_health', { provider: r.provider, ok: r.ok ? 1 : 0, detail: r.detail || null, at: nowIso(ctx) }); return out;
    },
    /** Reachability over the last day combined with what really happened to messages (the delivery success share per channel). A provider that answers probes but whose messages fail is shown as "reachable_but_failing". */
    async status(principal, { hours = 24 } = {}) {
      need(ctx, principal, 'notifications.manage'); const since = iso(ctx.clock.now() - hours * 3600000); const probes = await rows(ctx, 'SELECT provider, SUM(ok) AS ok, COUNT(*) AS n FROM b7_provider_health WHERE at >= $1 GROUP BY provider', [since]); const msgs = await rows(ctx, "SELECT channel, SUM(CASE WHEN status IN ('sent','delivered') THEN 1 ELSE 0 END) AS good, SUM(CASE WHEN status IN ('failed','dead') THEN 1 ELSE 0 END) AS bad FROM b5_notifications WHERE created_at >= $1 GROUP BY channel", [since]); const by = new Map(msgs.map((m) => [m.channel, m]));
      return probes.map((p) => { const m = by.get(p.provider === 'smtp' ? 'email' : p.provider); const good = Number(m?.good || 0), bad = Number(m?.bad || 0); const reach = Number(p.n) ? Number(p.ok) / Number(p.n) : null; const failing = good + bad >= 5 && bad / (good + bad) >= 0.2; return { provider: p.provider, reachablePercent: reach === null ? null : Math.round(reach * 100), probes: Number(p.n), messages: { good, bad }, state: reach !== null && reach < 0.5 ? 'down' : failing ? (reach >= 0.5 ? 'reachable_but_failing' : 'down') : reach !== null && reach < 0.9 ? 'degraded' : 'healthy' }; });
    },
    async check({ raise = true } = {}) { const r = await this.probe(); if (raise) for (const x of r.filter((y) => !y.ok)) await ctx.svc.opsAlerts?.raise('notification_provider_unreachable', x.provider, x).catch(() => {}); return r; },
  }),
);
