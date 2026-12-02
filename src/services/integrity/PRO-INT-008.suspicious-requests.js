import { defineService } from '../../kernel/define.js';
import { EVENTS } from '../../kernel/events.js';
import { ms } from '../../kernel/util.js';

const MAX_PAYLOAD = 4096;

export default defineService(
  { code: 'PRO-INT-008', key: 'suspiciousRequests', name: 'Suspicious Request Detection', status: 'built' },
  (ctx) => ({
    /**
     * Screens one client-submitted event. Rejections: unknown type, server-only type, oversized payload, timestamps far from server time,
     * AI-category event without provenance. Each rejection is itself recorded (rate-limited) as a `suspicious_request` event so patterns
     * (e.g. a client forging server events) are visible to reviewers. Returns {ok, reason}.
     */
    async screen(session, raw) {
      const reject = async (reason, detail = {}) => {
        const k = `susp:${reason}:${Math.floor(ctx.clock.now() / 60000)}`;
        await ctx.record(session.id, { type: 'suspicious_request', clientKey: k, payload: { reason, ...detail } });
        return { ok: false, reason };
      };
      const def = EVENTS[raw?.type];
      if (!def) return reject('unknown_event_type', { type: String(raw?.type).slice(0, 40) });
      if (def.origin !== 'client') return reject('server_only_event_type', { type: raw.type });
      if (JSON.stringify(raw.payload || {}).length > MAX_PAYLOAD) return reject('payload_too_large', { type: raw.type });
      if (raw.clientTs !== undefined) {
        const t = ms(raw.clientTs);
        if (!Number.isFinite(t) || Math.abs(ctx.clock.now() - t) > 12 * 3600000) return reject('implausible_timestamp', { type: raw.type });
        const start = ms(session.created_at);
        if (t < start - 60000) return reject('event_before_session', { type: raw.type });
      }
      if (def.category === 'ai') {
        try { ctx.svc.modelProvenance.validate(raw.modelRef); } catch (e) { return reject('ai_event_without_provenance', { type: raw.type }); }
        if (typeof raw.confidence !== 'number' || raw.confidence < 0 || raw.confidence > 1) return reject('bad_confidence', { type: raw.type });
      }
      return { ok: true };
    },
  }),
);
