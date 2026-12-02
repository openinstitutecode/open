import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';
import { median, recent, store } from './_detector.js';

const BINS = 16, BASELINE_N = 5, SUSTAINED = 3;
const norm = (h) => { const t = h.reduce((a, b) => a + b, 0); if (!t) throw badRequest('histogram is empty'); return h.map((v) => v / t); };
const hellinger = (p, q) => Math.sqrt(0.5 * p.reduce((s, v, i) => s + (Math.sqrt(v) - Math.sqrt(q[i])) ** 2, 0));

export default defineService(
  { code: 'PRO-AI-003', key: 'obstructionModel', name: 'Camera Obstruction Model', status: 'built' },
  (ctx) => ({
    /**
     * Pure analysis of a 16-bin luma histogram (computed in the browser from a downscaled frame; no image leaves the device):
     * dark fraction, normalised entropy, and Hellinger distance to the session's own baseline view.
     */
    analyse(histogram, baseline = null) {
      if (!Array.isArray(histogram) || histogram.length !== BINS || histogram.some((v) => !Number.isFinite(v) || v < 0)) throw badRequest(`histogram must be ${BINS} non-negative numbers`);
      const p = norm(histogram);
      const dark = p.slice(0, 2).reduce((a, b) => a + b, 0);
      const entropy = -p.reduce((s, v) => s + (v > 0 ? v * Math.log2(v) : 0), 0) / Math.log2(BINS);
      const shift = baseline ? hellinger(p, baseline) : 0;
      let state = 'clear', score = 0;
      if (dark >= 0.9) { state = 'dark'; score = 0.95; }
      else if (entropy < 0.15) { state = 'flat'; score = 0.8; }
      else if (baseline && shift > 0.55) { state = 'view_changed'; score = Math.min(0.85, 0.5 + shift / 2); }
      return { state, score: Math.round(score * 100) / 100, features: { darkFraction: +dark.toFixed(3), entropy: +entropy.toFixed(3), baselineShift: +shift.toFixed(3) } };
    },
    async observe(session, { histogram }) {
      const settings = pj(session.policy_snapshot);
      if (settings.webcam.mode === 'off') return { accepted: false, reason: 'webcam_off' };
      const cal = await recent(ctx, session.id, 'obstruction_baseline', { limit: BASELINE_N });
      let baseline = null;
      if (cal.length >= BASELINE_N) baseline = Array.from({ length: BINS }, (_, i) => median(cal.map((c) => c.h[i])));
      const res = this.analyse(histogram, baseline);
      if (!baseline && res.state === 'clear') { await store(ctx, session.id, 'obstruction_baseline', { h: norm(histogram) }); return { accepted: true, calibrating: true, ...res }; }
      const ref = { name: 'luma-histogram-obstruction', version: '1', threshold: res.score }; const pin = ctx.svc.b9ModelPinEnforcement ? await ctx.svc.b9ModelPinEnforcement.enforce(session, 'obstruction', ref) : { ok: true, stamped: ref };
      if (!pin.ok) return { accepted: false, reason: 'model_not_pinned', detail: pin.reason };
      await store(ctx, session.id, 'obstruction', { state: res.state, score: res.score }, res.score, pin.stamped);
      const last = await recent(ctx, session.id, 'obstruction', { limit: SUSTAINED });
      const sustained = last.length === SUSTAINED && last.every((s) => s.state !== 'clear');
      let flagged = false;
      if (sustained && res.state !== 'clear') {
        flagged = true;
        await ctx.record(session.id, { type: 'indicator_camera_obstructed', source: 'server:luma-histogram', confidence: Math.min(...last.map((s) => s.score)), modelRef: { name: 'luma-histogram-obstruction', version: '1', threshold: SUSTAINED }, payload: { states: last.map((s) => s.state), features: res.features }, clientKey: `ai3:${Math.floor(ctx.clock.now() / 30000)}` });
      }
      return { accepted: true, calibrating: false, flagged, ...res };
    },
  }),
);
