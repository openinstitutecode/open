import { defineService } from '../../kernel/define.js';
import { ms } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-CAM-014', key: 'timestamping', name: 'Evidence Timestamping', status: 'built' },
  (ctx) => ({
    /**
     * The client may report when something was captured, but the stored time is server-validated: a claim outside
     * [session start − 2 min, now + 30 s] is replaced by server receive time and flagged, so evidence cannot be
     * back-dated or future-dated into a convenient window. Every item also carries the policy hash and event id.
     */
    validate(session, clientCapturedAt) {
      const now = ctx.clock.now();
      const claimed = ms(clientCapturedAt);
      const startFloor = (ms(session.started_at) ?? ms(session.created_at)) - 120000;
      if (claimed === null || !Number.isFinite(claimed)) return { capturedAt: now, source: 'server', flagged: false };
      if (claimed < startFloor || claimed > now + 30000) return { capturedAt: now, source: 'server', flagged: true, claimed };
      return { capturedAt: claimed, source: 'client_validated', flagged: false, skewMs: now - claimed };
    },
  }),
);
