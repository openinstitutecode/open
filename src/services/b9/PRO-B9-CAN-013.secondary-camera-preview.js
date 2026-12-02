import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, candSession, policyOf, put, rows, one, nowIso, ms, assertNotFinished, round, loadSession } from './_b9.js';

const FRESH_MS = 180000; const GRID = 144;
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };
const num = (v, name, lo, hi) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw badRequest(`${name} must be a number from ${lo} to ${hi}`, null, 'bad_metric'); return v; };

/** Pure judgement of one measured frame. Exported so tests can exercise every rule without a server. */
export function judgeFrame(m) {
  const problems = []; const side = Math.min(m.width, m.height);
  if (side < 480) problems.push({ code: 'resolution_low', advice: 'The picture is small. Use the phone’s back camera and close other camera apps.' });
  if (m.fps < 10) problems.push({ code: 'fps_low', advice: 'The picture is updating slowly. Move closer to your Wi-Fi router and close other apps on the phone.' });
  if (m.brightness < 45) problems.push({ code: 'too_dark', advice: 'It is too dark. Switch on a light so the desk is clearly lit.' });
  if (m.brightness > 215) problems.push({ code: 'too_bright', advice: 'It is too bright. Move the phone so a window or lamp is not pointing into the lens.' });
  if (m.contrast < 12) problems.push({ code: 'flat_image', advice: 'The picture looks blank. Check nothing is covering the lens and the phone is not face down.' });
  if (m.sharpness < 40) problems.push({ code: 'blurry', advice: 'The picture is blurry. Wipe the lens and let the phone focus on the desk.' });
  if (m.gridDarkFraction > 0.6) problems.push({ code: 'mostly_dark', advice: 'Most of the picture is dark. Point the phone so the desk surface fills the view.' });
  return { ok: problems.length === 0, problems };
}

export default defineService(
  { code: 'PRO-B9-CAN-013', key: 'b9CanPreview', name: 'Secondary-Camera Preview', status: 'built',
    limitations: 'The measurements are judged by the server and the page is tested in headless Chromium with a fake camera (it measures brightness, contrast and sharpness of real fake-camera frames). Not tried with a real phone, so the thresholds (for example “too dark” below 45 of 255) are reasonable defaults, not values tuned on real phone footage.' },
  (ctx) => ({
    judge: judgeFrame,
    /** Companion side: the phone reports what its camera sees as numbers (plus a 16×9 brightness grid, 144 values). No picture ever leaves the phone through this path. */
    async report(session, device, body) {
      if (!device || device.role !== 'secondary_camera') throw forbidden('Only the paired second camera may report its view', 'device_role');
      const w = num(Number(body.width), 'width', 16, 8192), h = num(Number(body.height), 'height', 16, 8192), fps = num(Number(body.fps), 'fps', 0, 240), frames = num(Number(body.frames), 'frames', 0, 1e6);
      const grid = body.grid; if (!Array.isArray(grid) || grid.length !== GRID || !grid.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 255)) throw badRequest(`grid must be ${GRID} numbers from 0 to 255 (16 by 9)`, null, 'bad_grid');
      const sharpness = num(Number(body.sharpness), 'sharpness', 0, 1e6); const reportedBrightness = num(Number(body.brightness), 'brightness', 0, 255);
      const gridMean = mean(grid); const contrast = sd(grid); const gridDarkFraction = grid.filter((v) => v < 40).length / GRID;
      const consistent = Math.abs(gridMean - reportedBrightness) <= 20; const m = { width: w, height: h, fps, frames, brightness: gridMean, contrast, sharpness, gridDarkFraction };
      const verdict = judgeFrame(m); if (!consistent) verdict.problems.push({ code: 'inconsistent_report', advice: 'The numbers from the phone do not agree with each other. Reload the pairing page on the phone.' }); verdict.ok = verdict.problems.length === 0;
      await put(ctx, 'b9_preview_checks', { session_id: session.id, device_id: device.id, metrics: { ...m, brightness: round(gridMean, 1), contrast: round(contrast, 1), gridDarkFraction: round(gridDarkFraction, 2), grid }, verdict, ok: verdict.ok ? 1 : 0, at: nowIso(ctx) });
      return { ok: verdict.ok, problems: verdict.problems };
    },
    /** Candidate side: the newest measurement for the connected phone, with advice, the placement guide and who has confirmed. */
    async status(p, sessionId) {
      const s = await candSession(ctx, p, sessionId); const sec = policyOf(s).secondaryCamera || { mode: 'off' };
      if (sec.mode === 'off') return { sessionId, mode: 'off', message: 'This exam does not use a second camera.' };
      const dev = await ctx.svc.placementPreview.activeDevice(sessionId);
      if (!dev) return { sessionId, mode: sec.mode, device: null, message: 'No phone is connected yet. Connect it on the pairing page first.', guide: ctx.svc.placementGuide.forSession(s) };
      const last = await one(ctx, 'SELECT * FROM b9_preview_checks WHERE session_id=$1 AND device_id=$2 ORDER BY at DESC', [sessionId, dev.id]); const age = last ? ctx.clock.now() - ms(last.at) : null; const fresh = age !== null && age <= FRESH_MS;
      const verdict = last ? (typeof last.verdict === 'string' ? JSON.parse(last.verdict) : last.verdict) : null; const metrics = last ? (typeof last.metrics === 'string' ? JSON.parse(last.metrics) : last.metrics) : null;
      const pl = await ctx.svc.placementPreview.status(sessionId); const guide = ctx.svc.placementGuide.forSession(s);
      return { sessionId, mode: sec.mode, device: { id: dev.id, label: dev.label }, measurement: last ? { ageSec: Math.round(age / 1000), fresh, ok: !!Number(last.ok), problems: verdict.problems, width: metrics.width, height: metrics.height, fps: metrics.fps, brightness: metrics.brightness, miniPreview: { columns: 16, rows: 9, values: metrics.grid } } : null,
        confirmation: { you: pl.candidate, staff: pl.invigilator, rejectedByStaff: !!pl.rejected, complete: pl.complete }, approvedArea: guide?.approvedArea || null, guide: guide?.guide || null, diagramSvg: guide?.diagramSvg || null,
        canConfirm: !!last && fresh && !!Number(last.ok), message: !last ? 'Waiting for the phone to send its first picture. Keep the pairing page open on the phone.' : !fresh ? 'The phone has stopped sending. Wake the phone screen and keep its page open.' : Number(last.ok) ? 'The phone’s view looks good. If you can see your approved area on the phone screen, confirm below.' : verdict.problems[0].advice };
    },
    /** The candidate says the approved area is in view. Allowed only while the phone’s own measurements are good and recent, so a click cannot stand in for a working camera. */
    async confirm(p, sessionId, { areaVisible } = {}) {
      const s = await candSession(ctx, p, sessionId); assertNotFinished(s, 'Confirming the view');
      const dev = await ctx.svc.placementPreview.activeDevice(sessionId); if (!dev) throw conflict('No phone is connected', 'no_secondary_device');
      if (areaVisible !== true) throw badRequest('Move the phone until your approved area is in view, then confirm with areaVisible true', null, 'area_not_visible');
      const last = await one(ctx, 'SELECT * FROM b9_preview_checks WHERE session_id=$1 AND device_id=$2 ORDER BY at DESC', [sessionId, dev.id]);
      if (!last) throw conflict('The phone has not sent a picture yet', 'no_measurement'); if (ctx.clock.now() - ms(last.at) > FRESH_MS) throw conflict('The phone’s last picture is too old. Wake the phone and wait for a new one.', 'measurement_stale'); if (!Number(last.ok)) throw conflict('The phone’s view still has a problem. Fix it first.', 'measurement_not_ok');
      const metrics = typeof last.metrics === 'string' ? JSON.parse(last.metrics) : last.metrics; if (!(Number(metrics.frames) >= 5)) throw conflict('The phone has shown fewer than 5 pictures so far. Wait a moment.', 'not_enough_frames'); const r = await ctx.svc.placementPreview.candidateConfirm(s, { areaVisible: true, framesShown: Math.min(Number(metrics.frames), 100000) });
      return { ...r, status: await this.status(p, sessionId).then((x) => x.confirmation) };
    },
  }),
);
