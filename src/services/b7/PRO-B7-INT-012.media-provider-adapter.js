import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B7-INT-012', key: 'b7MediaProviderAdapter', name: 'Media Provider Adapter', status: 'blackbox', limitations: 'The adapter contract (describe, openRoom, join token, health, provider selection with the outage circuit and p2p fallback) is tested with the external provider configured but no network. NO real external video service (LiveKit-compatible) was contacted, so room creation over its HTTP API and token acceptance by it are untested.' },
  (ctx) => {
    const adapters = {
      p2p: { name: 'p2p', capabilities: ['signalling-mailbox', 'ice-servers'], available: () => true, openRoom: ({ sessionId, kind }) => ({ provider: 'p2p', room: null, iceServers: ctx.config.media?.iceServers || [], sessionId, kind }), joinToken: () => null, health: async () => ({ ok: true, detail: 'in-process signalling' }) },
      external: { name: 'external', capabilities: ['sfu', 'recording-optional', 'token-join'], available: () => ctx.svc.externalVideo.enabled(), openRoom: ({ sessionId, kind }) => ({ provider: 'external', room: ctx.svc.externalVideo.roomName(sessionId, kind), url: ctx.config.media.external.url, sessionId, kind }),
        joinToken: ({ room, identity, publish }) => ctx.svc.externalVideo.joinToken({ room, identity, publish, subscribe: !publish }), health: (f) => ctx.svc.externalVideo.health(f) },
    };
    return {
      describe() { return Object.values(adapters).map((a) => ({ name: a.name, capabilities: a.capabilities, available: !!a.available(), configuredDefault: (ctx.config.media?.provider || 'p2p') === a.name })); },
      /** Chosen provider = configured provider if it is available and its circuit allows traffic; otherwise p2p, and the result says why. */
      async choose() {
        const want = ctx.config.media?.provider === 'external' ? 'external' : 'p2p'; if (want === 'p2p') return { provider: 'p2p', reason: 'configured' };
        if (!adapters.external.available()) return { provider: 'p2p', reason: 'external_not_configured' }; if (!(await ctx.svc.b7MediaProviderOutage.allow('external'))) return { provider: 'p2p', reason: 'external_circuit_open' }; return { provider: 'external', reason: 'configured' };
      },
      async openRoom({ sessionId, kind }) { if (!sessionId || !kind) throw badRequest('sessionId and kind required'); const c = await this.choose(); const room = adapters[c.provider].openRoom({ sessionId, kind }); return { ...room, chosen: c }; },
      join({ provider, room, identity, publish = false }) { const a = adapters[provider]; if (!a) throw badRequest('unknown provider'); return a.joinToken({ room, identity, publish }); },
      async health(fetcher) { const out = {}; for (const a of Object.values(adapters)) { if (!a.available()) { out[a.name] = { ok: false, detail: 'not configured' }; continue; } try { const h = await a.health(fetcher); out[a.name] = h; if (a.name === 'external') await ctx.svc.b7MediaProviderOutage.record('external', h.ok !== false, h.detail); } catch (e) { out[a.name] = { ok: false, detail: String(e.message).slice(0, 120) }; if (a.name === 'external') await ctx.svc.b7MediaProviderOutage.record('external', false, e.message); } } return out; },
    };
  },
);
