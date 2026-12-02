import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { median, recent, store } from './_detector.js';

const FRAME_MS = 100, MIN_RUN = 3, WINDOW_FRAMES = 100, ACTIVE_RATIO = 0.5;

export default defineService(
  { code: 'PRO-AI-005', key: 'audioActivityModel', name: 'Audio Activity Model', status: 'built' },
  (ctx) => ({
    /**
     * Energy-based voice-activity detection over RMS frames (0..1, 100 ms each) measured in the browser: no audio is uploaded.
     * Noise floor = the lowest of this window's quiet-half median and the session's earlier windows (so continuous speech is not mistaken for silence); a frame is active above max(0.02, 3 x floor); runs shorter than 3 frames are ignored.
     */
    analyse(frames, baselineFloor = null) {
      if (!Array.isArray(frames) || frames.length < 10 || frames.length > 600 || frames.some((v) => !Number.isFinite(v) || v < 0 || v > 1)) throw badRequest('frames must be 10-600 RMS values between 0 and 1');
      const sorted = [...frames].sort((a, b) => a - b);
      const windowFloor = median(sorted.slice(0, Math.ceil(sorted.length / 2)));
      const floor = baselineFloor === null ? windowFloor : Math.min(windowFloor, baselineFloor); // a long loud stretch must not become its own "silence"
      const threshold = Math.max(0.02, floor * 3);
      const segments = []; let start = -1;
      frames.forEach((v, i) => { if (v > threshold && start < 0) start = i; if ((v <= threshold || i === frames.length - 1) && start >= 0) { const end = v > threshold ? i + 1 : i; if (end - start >= MIN_RUN) segments.push({ startMs: start * FRAME_MS, endMs: end * FRAME_MS }); start = -1; } });
      const activeFrames = segments.reduce((s, g) => s + (g.endMs - g.startMs) / FRAME_MS, 0);
      return { windowFloor: +windowFloor.toFixed(4), noiseFloor: +floor.toFixed(4), threshold: +threshold.toFixed(4), segments, activeRatio: +(activeFrames / frames.length).toFixed(3), frames: frames.length };
    },
    async observe(session, { frames }) {
      const s = pj(session.policy_snapshot);
      const ex = await ctx.svc.audioExceptions.status(session.id);
      if (s.microphone.mode === 'off' || ex.exempt) return { accepted: false, reason: 'audio_not_monitored' };
      const floors = await recent(ctx, session.id, 'audio_floor', { limit: 20 });
      const res = this.analyse(frames, floors.length ? Math.min(...floors.map((f) => f.floor)) : null);
      await store(ctx, session.id, 'audio_floor', { floor: res.windowFloor });
      await store(ctx, session.id, 'audio_activity', { activeRatio: res.activeRatio, segments: res.segments.length });
      const recentWin = await recent(ctx, session.id, 'audio_activity', { limit: Math.ceil(WINDOW_FRAMES / 10) });
      const sustained = recentWin.length >= 3 && recentWin.slice(-3).every((w) => w.activeRatio >= ACTIVE_RATIO);
      let flagged = false;
      if (sustained) {
        flagged = true;
        await ctx.record(session.id, { type: 'indicator_audio_activity', source: 'server:energy-vad', confidence: Math.min(0.85, 0.5 + res.activeRatio / 3), modelRef: { name: 'energy-vad', version: '1', threshold: ACTIVE_RATIO }, payload: { activeRatio: res.activeRatio, noiseFloor: res.noiseFloor, note: 'activity only; no speech content or speaker identity' }, clientKey: `ai5:${Math.floor(ctx.clock.now() / 30000)}` });
      }
      return { accepted: true, flagged, ...res };
    },
  }),
);
