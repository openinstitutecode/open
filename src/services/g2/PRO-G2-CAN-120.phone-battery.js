import { defineService } from '../../kernel/define.js';
import { badRequest, candSession, put, rows, nowIso, ms } from './_g2.js';

export default defineService(
  {
    code: 'PRO-G2-CAN-120',
    key: 'g2CanPhoneHealth',
    name: 'Second Camera Phone Battery and Health',
    status: 'ui_untested',
    limitations:
      "Battery level comes from the phone's browser (navigator.getBattery), which Safari and Firefox do not offer. No real phone was used; tested by posting readings. Where the phone cannot report a level the page says so rather than guessing.",
  },
  (ctx) => ({
    /** A reading from the paired phone (companion token). */
    async report(session, deviceId, { level, charging } = {}) {
      const n = Number(level);
      if (!Number.isFinite(n) || n < 0 || n > 1)
        throw badRequest('level must be between 0 and 1', { fields: ['level'] }, 'field_invalid');
      const id = await put(ctx, 'g2_device_battery', {
        session_id: session.id,
        device_id: String(
          (deviceId && typeof deviceId === 'object'
            ? deviceId.deviceId || deviceId.id
            : deviceId) || 'unknown',
        ).slice(0, 64),
        level: n,
        charging: charging ? 1 : 0,
        at: nowIso(ctx),
      });
      if (n < 0.2 && !charging)
        await ctx
          .record(session.id, {
            type: 'secondary_battery_low',
            payload: { level: Math.round(n * 100) },
          })
          .catch(() => {});
      return { id, accepted: true };
    },

    /** What the candidate sees: the latest reading, its age, and a plain message. */
    async status(p, sessionId) {
      await candSession(ctx, p, sessionId);
      const last = (
        await rows(
          ctx,
          'SELECT level, charging, at FROM g2_device_battery WHERE session_id=$1 ORDER BY at DESC',
          [sessionId],
        )
      )[0];
      if (!last)
        return {
          known: false,
          message: 'Your phone has not reported its battery. Plug it in to be safe.',
          level: null,
          charging: null,
        };
      const age = ctx.clock.now() - ms(last.at);
      const pct = Math.round(Number(last.level) * 100);
      const charging = !!Number(last.charging);
      let level = 'ok';
      let message = `Phone battery ${pct}%${charging ? ' and charging' : ''}.`;
      if (!charging && pct < 20) {
        level = 'low';
        message = `Phone battery is ${pct}%. Plug it in now or the second camera may stop.`;
      } else if (!charging && pct < 40) {
        level = 'watch';
        message = `Phone battery is ${pct}%. Plugging it in is a good idea.`;
      }
      if (age > 120000) {
        level = 'stale';
        message =
          'The phone has not sent a battery reading for over two minutes. Check it is still connected.';
      }
      return { known: true, level: pct, charging, state: level, ageMs: age, message, at: last.at };
    },
  }),
);
