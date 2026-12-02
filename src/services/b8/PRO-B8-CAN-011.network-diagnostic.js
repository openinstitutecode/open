import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-011', key: 'b8CanNetwork', name: "Network Diagnostic", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** What the exam needs from the connection depends on what is switched on for it. The upload figure is the one that matters, and the one candidates least often check. */
    requirement(pol) { const on = (m) => m && m !== 'off'; const parts = { heartbeat_and_answers: 30 }; if (on(pol?.webcam?.mode)) parts.camera = 300; if (on(pol?.screen?.mode)) parts.screen = 400; if (on(pol?.secondaryCamera?.mode)) parts.secondary_camera = 250; if (on(pol?.audio?.mode)) parts.audio = 40; return { upKbps: Object.values(parts).reduce((a, b) => a + b, 0) * 1.3, parts }; },
    async diagnose(p, sessionId, m) {
      const s = await candSession(ctx, p, sessionId); for (const k of ['rttMs', 'downKbps', 'upKbps', 'lossPct']) if (typeof m?.[k] !== 'number' || m[k] < 0 || !Number.isFinite(m[k])) throw badRequest(`${k} must be a non-negative number`); const req = this.requirement(policyOf(s)); const issues = []; if (m.upKbps < req.upKbps) issues.push({ id: 'upload', text: `Upload speed ${Math.round(m.upKbps)} kbps; about ${Math.round(req.upKbps)} kbps is needed.`, fix: 'Move closer to the router, pause other downloads and uploads, or use a cable.' }); if (m.downKbps < 1000) issues.push({ id: 'download', text: 'Download speed is low.', fix: 'Close other devices streaming video.' }); if (m.rttMs > 400) issues.push({ id: 'delay', text: `Delay is ${Math.round(m.rttMs)} ms.`, fix: 'Move closer to the router.' }); if (m.lossPct > 3) issues.push({ id: 'loss', text: `${m.lossPct}% of data is lost.`, fix: 'Use a cable if you can; avoid mobile hotspots.' }); if ((m.jitterMs ?? 0) > 60) issues.push({ id: 'jitter', text: 'The connection is unsteady.', fix: 'Stop other uses of the network.' });
      return { sessionId, required: req, ok: issues.length === 0, grade: issues.some((i) => i.id === 'upload' || i.id === 'loss') ? 'poor' : issues.length ? 'fair' : 'good', issues, reassurance: 'If your connection drops during the exam, your answers are kept and you can reconnect.' };
    },
  }),
);
