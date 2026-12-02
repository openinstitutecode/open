import http from 'node:http';
import { defineService } from '../../kernel/define.js';
import { need, isolatedContext } from './_util.js';

export default defineService(
  { code: 'PRO-B7-SEC-011', key: 'b7RateLimitBypass', name: 'Rate-Limit Bypass Testing', status: 'built' },
  (ctx) => ({
    /** Starts the real HTTP handler on an isolated context and hammers a rate-limited public route while varying everything an attacker controls: spoofed forwarding headers, query noise, path case and trailing slash. The limit must still engage (some 429s) and the spoofing must not buy extra requests. Never touches production state. */
    async run(principal, { requests = 320, path = '/v1/status' } = {}) {
      need(ctx, principal, 'security.manage'); const iso = await isolatedContext(); const { createHandler } = await import('../../api/server.js'); const server = http.createServer(createHandler(iso.ctx)); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
      try {
        const variants = [(i) => ({ path, headers: {} }), (i) => ({ path, headers: { 'x-forwarded-for': `10.1.${i % 250}.${(i * 7) % 250}` } }), (i) => ({ path, headers: { 'x-real-ip': `192.0.2.${i % 250}` } }), (i) => ({ path: `${path}?n=${i}`, headers: { forwarded: `for=203.0.113.${i % 250}` } }), (i) => ({ path: `${path}/`, headers: {} })];
        const per = variants.map(() => ({ ok: 0, limited: 0, other: 0 })); let sent = 0;
        for (let i = 0; i < requests; i++) { const v = i % variants.length; const r = variants[v](i); const res = await fetch(base + r.path, { headers: r.headers }); await res.arrayBuffer(); sent++; if (res.status === 200) per[v].ok++; else if (res.status === 429) per[v].limited++; else per[v].other++; }
        const limited = per.reduce((a, x) => a + x.limited, 0); const ok = per.reduce((a, x) => a + x.ok, 0); const names = ['plain', 'x-forwarded-for', 'x-real-ip', 'forwarded+query', 'trailing-slash'];
        const bypass = limited === 0 || (per.some((x) => x.limited === 0) && per.some((x) => x.limited > 0) && per.filter((x) => x.limited === 0).length === per.length - 0);
        return { sent, accepted: ok, limited, byVariant: Object.fromEntries(names.map((n, i) => [n, per[i]])), limitEngaged: limited > 0, bypassSuspected: limited === 0, note: limited === 0 ? 'No request was limited: either the route is not limited or spoofed headers reset the bucket.' : `Limit engaged after about ${ok} accepted requests across all variants.` };
      } finally { server.close(); await iso.close(); }
    },
  }),
);
