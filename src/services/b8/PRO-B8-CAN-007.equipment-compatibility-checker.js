import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-007', key: 'b8CanEquipment', name: "Equipment Compatibility Checker", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    /** Takes what the browser reports about itself and says, item by item, whether it will do. Nothing here is stored. */
    async check(p, sessionId, report) {
      const s = await candSession(ctx, p, sessionId); if (!report || typeof report !== 'object') throw badRequest('report required'); const pol = policyOf(s); const on = (m) => m && m !== 'off'; const items = []; const add = (id, ok, msg, blocking = true) => items.push({ id, ok, blocking: blocking && !ok, message: msg });
      const rule = await ctx.svc.b8AdmDeviceRules.evaluate(String(report.userAgent || '').slice(0, 400)); add('browser', rule.verdict !== 'blocked', rule.verdict === 'blocked' ? rule.message : `Browser: ${rule.browser} ${rule.version ?? ''} (${rule.verdict})`, true);
      if (on(pol.webcam?.mode)) add('camera', report.hasCamera === true, report.hasCamera ? 'A camera was found' : 'No camera was found: connect one or try another device', pol.webcam.mode === 'required'); if (on(pol.audio?.mode)) add('microphone', report.hasMic === true, report.hasMic ? 'A microphone was found' : 'No microphone was found', pol.audio.mode === 'required'); if (on(pol.screen?.mode)) add('screen_share', report.canShareScreen === true, report.canShareScreen ? 'Screen sharing is available' : 'This browser cannot share the whole screen: use a computer, not a phone or tablet', pol.screen.mode === 'required');
      const w = Number(report.screenWidth || 0); add('screen_size', w >= 1024, w >= 1024 ? 'Screen is large enough' : 'The screen is small; a laptop or desktop is needed', false); const mem = Number(report.memoryGb || 0); if (mem) add('memory', mem >= 2, mem >= 2 ? 'Enough memory' : 'Low memory: close other programs', false); add('fullscreen', report.canFullscreen !== false, report.canFullscreen === false ? 'Full-screen is blocked by this browser' : 'Full-screen is available', false);
      const blocking = items.filter((i) => i.blocking); return { sessionId, ok: blocking.length === 0, items, blocking: blocking.map((i) => i.id), advice: blocking.length ? 'Fix the items marked as blocking, or ask for help before the exam starts.' : 'Your equipment will do.' };
    },
  }),
);
