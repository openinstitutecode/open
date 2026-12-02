import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';
import { EVENTS } from '../../kernel/events.js';

const MAX_BATCH = 200;

export default defineService(
  {
    code: 'PRO-ACC-010', key: 'eventIngest', name: 'Offline Event Buffer', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Server side is complete and tested: batched, idempotent (clientKey) ingestion of events that were queued while offline, with client timestamps kept separately from server receive time and a bound on how late an event may arrive. The client-side queue that stores events locally and replays them (public/proctor-client.js) is not built/tested on real devices in this batch.',
  },
  (ctx) => ({
    /**
     * Single path for every candidate-originated event (live or replayed). Per event: screening (PRO-INT-008) → record with a stable clientKey
     * so replays after a dropped connection never duplicate. Events about a finished session are refused. Sensitive categories (AI indicators)
     * are only accepted when the frozen policy allows client indicators.
     */
    async ingest(session, events) {
      if (!Array.isArray(events) || !events.length) throw badRequest('events[] required');
      if (events.length > MAX_BATCH) throw badRequest(`At most ${MAX_BATCH} events per request`);
      const settings = pj(session.policy_snapshot);
      const out = { accepted: 0, duplicates: 0, rejected: [] };
      for (const raw of events) {
        if (!raw.clientKey || typeof raw.clientKey !== 'string' || raw.clientKey.length > 80) { out.rejected.push({ clientKey: raw.clientKey ?? null, reason: 'client_key_required' }); continue; }
        if (EVENTS[raw.type]?.category === 'ai' && !settings.ai.acceptClientIndicators) { out.rejected.push({ clientKey: raw.clientKey, reason: 'client_indicators_not_accepted' }); continue; }
        const channel = { indicator_audio_activity: 'microphone', indicator_face_absent: 'webcam', indicator_multiple_faces: 'webcam', indicator_head_pose: 'webcam', indicator_camera_obstructed: 'webcam' }[raw.type];
        if (channel && settings[channel].mode === 'off') { out.rejected.push({ clientKey: raw.clientKey, reason: `${channel}_not_enabled` }); continue; } // no indicator from a channel the policy (or an accommodation) switched off
        if (EVENTS[raw.type]?.category === 'ai') { const b = ctx.svc.processingBudget.admit(session.id, raw.type); if (!b.ok) { out.rejected.push({ clientKey: raw.clientKey, reason: b.reason }); continue; } }
        const screen = await ctx.svc.suspiciousRequests.screen(session, raw);
        if (!screen.ok) { out.rejected.push({ clientKey: raw.clientKey, reason: screen.reason }); continue; }
        const def = EVENTS[raw.type];
        const lateBy = raw.clientTs ? ctx.clock.now() - ms(raw.clientTs) : 0;
        const rec = await ctx.record(session.id, {
          type: raw.type, source: 'client', clientKey: raw.clientKey, clientTs: raw.clientTs ? ms(raw.clientTs) : null,
          occurredAt: raw.clientTs && lateBy < 6 * 3600000 ? Math.min(ctx.clock.now(), ms(raw.clientTs)) : ctx.clock.now(),
          payload: { ...(raw.payload || {}), ...(lateBy > 30000 ? { bufferedMs: lateBy } : {}) },
          confidence: def.category === 'ai' ? raw.confidence : null, modelRef: def.category === 'ai' ? ctx.svc.modelProvenance.validate(raw.modelRef) : null,
        });
        rec.duplicate ? out.duplicates++ : out.accepted++;
        if (!rec.duplicate && raw.type === 'network_change') await ctx.svc.networkChanges.observe(session, rec);
      }
      return out;
    },
  }),
);
