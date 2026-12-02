import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { attest } from '../../kernel/attest.js';

export default defineService(
  { code: 'PRO-AUD-001', key: 'micPreflight', name: 'Microphone Preflight', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: Judges level samples (0..1 RMS) the browser reports: permission, a live signal, clipping and background noise. Only levels are used; no audio is sent. Self-reported and not exercised on real microphones in this batch.' },
  (ctx) => ({
    evaluate(settings, { permission, levels = [], clipping = false }) {
      const required = settings.microphone.mode === 'required';
      const issues = []; const add = (code, advice, blocking = required) => issues.push({ code, advice, blocking });
      if (permission !== 'granted') add('permission_not_granted', 'Allow microphone access in the browser prompt or site settings, then run the check again.');
      else {
        if (levels.length < 10) add('too_few_samples', 'Keep the check running for a few seconds.');
        else {
          const sorted = [...levels].sort((a, b) => a - b);
          const peak = sorted[sorted.length - 1], median = sorted[Math.floor(sorted.length / 2)];
          if (peak < 0.02) add('no_signal', 'The microphone shows no signal. Check it is not muted and that the right one is selected.');
          if (new Set(levels.map((l) => l.toFixed(3))).size === 1) add('flat_signal', 'The microphone level never changes; it may be disconnected.');
          if (median > 0.3) add('noisy_room', 'The room is very noisy. Move somewhere quieter.', false);
        }
        if (clipping) add('clipping', 'The microphone is overloaded. Move back or lower the input volume.', false);
      }
      return { applicable: settings.microphone.mode !== 'off', ready: !issues.some((i) => i.blocking), issues };
    },
    async check(session, r) {
      if (!r || !['granted', 'denied', 'prompt'].includes(r.permission)) throw badRequest('permission must be granted, denied or prompt');
      if (r.levels !== undefined && (!Array.isArray(r.levels) || r.levels.length > 200 || r.levels.some((l) => !Number.isFinite(l) || l < 0 || l > 1))) throw badRequest('levels must be up to 200 numbers between 0 and 1');
      const res = this.evaluate(pj(session.policy_snapshot), r);
      await attest(ctx, session.id, 'mic_preflight', session.student_ref, res);
      return res;
    },
  }),
);
