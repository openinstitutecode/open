import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { put, rows, one, nowIso, count } from './_util.js';

export const MAX_GUIDED = 3;
const GUIDE = {
  NotAllowedError: { cause: 'permission_denied', steps: { chrome: ['Select the camera icon at the right end of the address bar.', 'Choose “Always allow” for this site and select Done.', 'Reload this page.'], firefox: ['Select the permissions icon left of the address bar.', 'Remove the blocked camera setting and reload.', 'Choose Allow when asked.'], safari: ['Open Safari ▸ Settings ▸ Websites ▸ Camera.', 'Set this site to Allow.', 'Reload this page.'], other: ['Open this site’s permissions in your browser settings.', 'Allow the camera, then reload.'] } },
  NotFoundError: { cause: 'no_device', steps: { any: ['Check that a camera is built in or plugged in.', 'Unplug and reconnect an external camera.', 'Select Try again.'] } },
  NotReadableError: { cause: 'device_busy', steps: { any: ['Close other apps that may be using the camera (video calls, recorders).', 'Close other browser tabs that use the camera.', 'Select Try again.'] } },
  OverconstrainedError: { cause: 'constraints_unsupported', steps: { any: ['We will retry with a lower resolution automatically.'] }, autoRetry: { video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } } } },
  SecurityError: { cause: 'insecure_context', steps: { any: ['Open the exam from the official https:// link.'] } },
  AbortError: { cause: 'start_aborted', steps: { any: ['Select Try again; if it repeats, restart the browser.'] } },
};
const family = (b = '') => (/chrom|edge/i.test(b) ? 'chrome' : /firefox/i.test(b) ? 'firefox' : /safari/i.test(b) ? 'safari' : 'other');

export default defineService(
  { code: 'PRO-B7-MED-016', key: 'b7CameraPermissionRecovery', name: 'Camera Permission Recovery', status: 'built' },
  (ctx) => ({
    guide(errorName, browser) { const g = GUIDE[errorName]; if (!g) return null; const steps = g.steps[family(browser)] || g.steps.any || g.steps.other; return { cause: g.cause, steps, autoRetry: g.autoRetry || null }; },
    /** A candidate's getUserMedia failed. Returns plain-language steps; after MAX_GUIDED failed attempts for the same device the case is escalated so a person helps instead of the loop repeating. */
    async report(sessionId, { deviceKind = 'camera', errorName, browser = '' }) {
      if (!['camera', 'microphone', 'screen'].includes(deviceKind)) throw badRequest('deviceKind must be camera, microphone or screen'); const g = this.guide(errorName, browser); if (!g) throw badRequest(`unrecognised media error ${String(errorName).slice(0, 40)}`);
      const attempts = (await count(ctx, "SELECT COUNT(*) AS n FROM b7_perm_recovery WHERE session_id=$1 AND device_kind=$2 AND state<>'resolved'", [sessionId, deviceKind])) + 1; const escalate = attempts > MAX_GUIDED;
      await put(ctx, 'b7_perm_recovery', { session_id: sessionId, device_kind: deviceKind, error_name: errorName, attempts, state: escalate ? 'escalated' : 'guided', steps: g.steps, at: nowIso(ctx) });
      if (escalate) await ctx.svc.opsAlerts?.raise('media_permission_support_needed', `${sessionId}:${deviceKind}`, { sessionId, deviceKind, errorName }).catch(() => {});
      return { cause: g.cause, steps: g.steps, autoRetry: g.autoRetry, attempts, escalate, message: escalate ? 'We will ask a member of staff to help you. Your time is being protected.' : null };
    },
    async resolve(sessionId, deviceKind) { await ctx.db.query("UPDATE b7_perm_recovery SET state='resolved', resolved_at=$3 WHERE session_id=$1 AND device_kind=$2 AND state<>'resolved'", [sessionId, deviceKind, nowIso(ctx)]); return { resolved: true }; },
    async open(sessionId) { return rows(ctx, "SELECT device_kind,error_name,attempts,state,at FROM b7_perm_recovery WHERE session_id=$1 AND state<>'resolved' ORDER BY at", [sessionId]); },
    async latest(sessionId, deviceKind) { return one(ctx, 'SELECT * FROM b7_perm_recovery WHERE session_id=$1 AND device_kind=$2 ORDER BY at DESC LIMIT 1', [sessionId, deviceKind]); },
  }),
);
