import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { ms } from '../../kernel/util.js';
import { attest, latest } from '../../kernel/attest.js';

const MOBILE_UA = /(android|iphone|ipad|ipod)/i;

export default defineService(
  { code: 'PRO-2CAM-004', key: 'smartphoneCamera', name: 'Smartphone Secondary Camera', status: 'blackbox',
    limitations: 'Server workflow is tested with synthetic reports: pairing via PRO-2CAM-005, a phone-only check (mobile user agent, wake-lock, battery, orientation, rear camera), periodic phone telemetry with low-battery and unplugged warnings, and a readiness verdict. The phone web page (public/companion.js) has NOT been run on a real Android or iOS device; wake-lock support, camera permission persistence and background throttling differ by phone and browser and are unverified.' },
  (ctx) => ({
    evaluate({ userAgent = '', wakeLock, rearCamera, batteryPct, charging, orientation }) {
      const issues = []; const add = (code, advice, blocking = true) => issues.push({ code, advice, blocking });
      if (!MOBILE_UA.test(userAgent)) add('not_a_phone', 'Open the pairing link on the phone you are using as the second camera.');
      if (wakeLock !== true) add('no_wake_lock', 'This browser cannot keep the screen awake; change the phone\'s auto-lock to "Never" for the exam.', false);
      if (rearCamera === false) add('no_rear_camera', 'No rear camera was found; use a phone with a rear camera.', false);
      if (typeof batteryPct === 'number' && batteryPct < 30 && charging !== true) add('battery_low', 'Plug the phone in before starting.');
      if (orientation && orientation !== 'landscape') add('portrait', 'Turn the phone to landscape.', false);
      return { ready: !issues.some((i) => i.blocking), issues };
    },
    async prepare(session, deviceId, report) {
      if (!report || typeof report !== 'object') throw badRequest('report required');
      const r = this.evaluate(report);
      await attest(ctx, session.id, 'phone_check', session.student_ref, r, deviceId);
      return r;
    },
    /** Telemetry from the phone while the exam runs. Warnings are technical events, never accusations. */
    async telemetry(session, deviceId, { batteryPct, charging, orientation }) {
      if (batteryPct !== undefined && (!Number.isFinite(batteryPct) || batteryPct < 0 || batteryPct > 100)) throw badRequest('batteryPct must be 0-100');
      const prev = await latest(ctx, session.id, 'phone_telemetry', deviceId);
      await attest(ctx, session.id, 'phone_telemetry', session.student_ref, { batteryPct, charging, orientation }, deviceId);
      const warnings = [];
      if (typeof batteryPct === 'number' && batteryPct < 15 && charging !== true) warnings.push('battery_critical');
      if (prev && prev.payload.charging === true && charging === false) warnings.push('unplugged');
      if (orientation === 'portrait' && prev?.payload.orientation === 'landscape') warnings.push('orientation_changed');
      for (const w of warnings) await ctx.record(session.id, { type: 'stream_quality_poor', source: 'server:phone-telemetry', payload: { kind: 'secondary_cam', reason: w, batteryPct }, clientKey: `phone:${deviceId}:${w}:${Math.floor(ctx.clock.now() / 300000)}` });
      return { warnings, advice: warnings.includes('battery_critical') ? 'Plug the phone in now.' : null, previous: prev ? { at: ms(prev.at) } : null };
    },
    async readiness(session) {
      const dev = (await ctx.db.query("SELECT id FROM proctoring_devices WHERE session_id=$1 AND role='secondary_camera' AND kind='phone' AND status='active' LIMIT 1", [session.id])).rows[0];
      if (!dev) return { paired: false, ready: false };
      const check = await latest(ctx, session.id, 'phone_check', dev.id);
      return { paired: true, deviceId: dev.id, checked: !!check, ready: !!check && check.payload.ready };
    },
  }),
);
