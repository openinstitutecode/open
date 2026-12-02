import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-AUD-004', key: 'speechActivity', name: 'Speech Activity Events', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Stores when the client\'s voice-activity detector says speech-like sound began and ended (timestamps and level only; no audio, no words, no speaker identity). Detector accuracy is the client\'s and was not measured. Shown on the timeline as information; it never raises an alert by itself and is never a finding.' },
  (ctx) => ({
    async report(session, { segments }) {
      if (pj(session.policy_snapshot).microphone.mode === 'off') throw badRequest('The microphone is not part of this examination', null, 'microphone_off');
      if (!Array.isArray(segments) || !segments.length || segments.length > 50) throw badRequest('segments must list 1-50 items');
      let total = 0; const now = ctx.clock.now();
      const clean = segments.map((s) => {
        if (!Number.isFinite(s.startMs) || !Number.isFinite(s.endMs) || s.endMs <= s.startMs || s.endMs - s.startMs > 600000) throw badRequest('each segment needs startMs < endMs (max 10 minutes)');
        if (s.endMs > now + 30000) throw badRequest('segment ends in the future', null, 'implausible_timestamp');
        if (s.level !== undefined && !(s.level >= 0 && s.level <= 1)) throw badRequest('level must be between 0 and 1');
        total += s.endMs - s.startMs;
        return { startMs: Math.round(s.startMs), endMs: Math.round(s.endMs), level: s.level ?? null };
      });
      await ctx.record(session.id, { type: 'speech_activity_reported', source: 'client:vad', payload: { segments: clean, totalMs: total } });
      return { recorded: clean.length, totalMs: total };
    },
  }),
);
