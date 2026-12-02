import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';
import { candSession, policyOf } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-CAN-009', key: 'b8CanMicHelp', name: "Microphone Troubleshooting", status: 'ui_untested', limitations: "The candidate-side back end is tested through the API with a candidate principal; the candidate page (public/app/me.html) was NOT opened in a browser, and no real camera, microphone or screen share was used." },
  (ctx) => ({

    steps(error, os) {
      const ERR = { NotAllowedError: { cause: 'The browser was not given permission to use the microphone.', fix: ['Click the padlock or microphone icon in the address bar and choose Allow.', 'Reload this page.'] }, NotFoundError: { cause: 'No microphone was found.', fix: ['Check that a headset or microphone is plugged in.', 'Check that the microphone is not switched off on the device.'] }, NotReadableError: { cause: 'Another program is using the microphone.', fix: ['Close Zoom, Teams, Meet and recording programs.', 'Restart the browser.'] }, OverconstrainedError: { cause: 'The microphone cannot work the way the exam needs.', fix: ['Try a different microphone or the built-in one.'] } };
      const e = ERR[error] || { cause: 'The microphone could not be started.', fix: ['Reload the page and allow the microphone when asked.'] }; const os2 = { windows: 'Windows: Settings > Privacy > Microphone > allow desktop apps.', macos: 'Mac: System Settings > Privacy & Security > Microphone > tick your browser.', android: 'Android: Settings > Apps > your browser > Permissions > Microphone.', ios: 'iPhone: Settings > your browser > Microphone.' }[os]; return { kind: 'microphone', error: error || 'unknown', cause: e.cause, steps: [...e.fix, 'Speak normally and watch the level bar move; if it stays flat the microphone is not working.', ...(os2 ? [os2] : [])], escalate: 'If this does not work, press "I have a problem".' };
    },
    /** Judges a level reading taken while the candidate spoke: silence, clipping, or fine. */
    judgeLevel(samples) { if (!Array.isArray(samples) || samples.length < 5 || samples.length > 600) throw badRequest('send 5 to 600 level samples between 0 and 1'); if (samples.some((x) => typeof x !== 'number' || x < 0 || x > 1)) throw badRequest('samples must be numbers from 0 to 1'); const peak = Math.max(...samples); const avg = samples.reduce((a, b) => a + b, 0) / samples.length; return peak < 0.02 ? { verdict: 'silent', message: 'We hear nothing. Check the microphone is not muted.' } : peak > 0.98 && avg > 0.6 ? { verdict: 'too_loud', message: 'The sound is distorted. Move back or lower the microphone volume.' } : avg < 0.03 ? { verdict: 'too_quiet', message: 'Very quiet. Move closer or raise the microphone volume.' } : { verdict: 'ok', message: 'The microphone is working.' }; },
    async help(p, sessionId, { error, os = null }) { const s = await candSession(ctx, p, sessionId); const r = this.steps(String(error || '').slice(0, 40), os); await put(ctx, 'b7_perm_recovery', { session_id: s.id, device_kind: 'microphone', error_name: r.error, attempts: 1, state: 'guided', steps: r.steps, at: nowIso(ctx) }); return r; },
  }),
);
