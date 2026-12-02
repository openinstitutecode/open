import { defineService } from '../../kernel/define.js';
import { badRequest, unauthorized } from '../../kernel/errors.js';
import { b64u, hmacB64u, hmacHex, safeEq, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-INTG-013', key: 'externalVideo', name: 'External Video Infrastructure', status: 'blackbox',
    limitations: 'Server side is unit-tested with synthetic inputs: HS256 join tokens in the LiveKit-style claim layout (video.room/roomJoin/canPublish/canSubscribe), opaque room names, HMAC-verified provider webhooks and a health probe with an injected fetcher. NOT run against a real media server (LiveKit, mediasoup or similar): token claim names, the webhook signature scheme and the room API were written from the public conventions and must be checked against the product you deploy. No media server ships with this repository.' },
  (ctx) => ({
    enabled() { const e = ctx.config.media?.external; return !!(e && e.url && e.apiKey && e.apiSecret); },
    /** Room names are opaque: the media service never learns a session or student identifier. */
    roomName(sessionId, kind) { return 'pr_' + sha256(`${ctx.config.tokenSecret}|room|${sessionId}|${kind}`).slice(0, 24); },
    joinToken({ room, identity, publish = false, subscribe = true, ttlSec = 120 }) {
      if (!this.enabled()) throw badRequest('External video provider is not configured', null, 'video_not_configured');
      const e = ctx.config.media.external; const now = Math.floor(ctx.clock.now() / 1000);
      const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
      const body = b64u(JSON.stringify({ iss: e.apiKey, sub: identity, nbf: now - 5, exp: now + Math.min(300, Math.max(10, ttlSec)), video: { room, roomJoin: true, canPublish: publish, canSubscribe: subscribe, canPublishData: false } }));
      return `${head}.${body}.${hmacB64u(e.apiSecret, `${head}.${body}`)}`;
    },
    verifyWebhook(signatureHex, rawBody) {
      const secret = ctx.config.media?.external?.webhookSecret;
      if (!secret) throw unauthorized('Video webhooks are not configured', 'video_webhook_disabled');
      if (!signatureHex || !safeEq(hmacHex(secret, rawBody), String(signatureHex))) throw unauthorized('Bad video webhook signature', 'bad_video_signature');
      return true;
    },
    /** Provider event → room state. Unknown rooms and events are ignored, never created. */
    async handleEvent(evt) {
      const room = (await ctx.db.query('SELECT id, state FROM media_rooms WHERE external_room=$1', [String(evt?.room || '')])).rows[0];
      if (!room) return { ignored: true };
      if (evt.event === 'track_published' && room.state === 'open') await ctx.db.query("UPDATE media_rooms SET state='live' WHERE id=$1", [room.id]);
      else if (evt.event === 'room_finished' && room.state !== 'closed') await ctx.db.query("UPDATE media_rooms SET state='closed', closed_at=$1 WHERE id=$2", [ctx.nowIso(), room.id]);
      else return { ignored: true };
      return { applied: evt.event };
    },
    /** Probes the provider; the injected fetcher keeps this testable. A failure is reported to health monitoring, never swallowed. */
    async health(fetcher = fetch) {
      if (!this.enabled()) return { status: 'ok', provider: 'p2p', detail: 'external provider not configured' };
      const t0 = ctx.clock.now();
      try {
        const res = await fetcher(ctx.config.media.external.url, { method: 'GET', signal: AbortSignal.timeout(4000) });
        const status = res.status < 500 ? 'ok' : 'degraded';
        await ctx.svc.health.report('media_provider', status, { httpStatus: res.status }, ctx.clock.now() - t0);
        return { status, provider: 'external', httpStatus: res.status };
      } catch (e) {
        await ctx.svc.health.report('media_provider', 'down', { error: String(e.message).slice(0, 120) });
        return { status: 'down', provider: 'external', error: 'unreachable' };
      }
    },
  }),
);
