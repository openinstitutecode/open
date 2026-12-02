import { defineService } from '../../kernel/define.js';
import { badRequest, candSession, policyOf, put, rows, nowIso, text } from './_g2.js';

const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const on = (m) => m && m !== 'off';

export default defineService(
  {
    code: 'PRO-G2-CAN-115',
    key: 'g2CanNetwork',
    name: 'Network Test With Speed and Stability',
    status: 'ui_untested',
    limitations:
      "The page measures round trips and transfer speed against this server from the candidate's browser; this service judges those numbers. It cannot know about the connection later in the exam, and the bandwidth needs are estimates, not measured with real streams.",
  },
  (ctx) => {
    /** Upload speed the monitoring will need, from the policy: rough, rounded up. */
    function needs(pol) {
      let up = 40;
      if (on(pol.webcam?.mode)) up += 350;
      if (on(pol.screen?.mode)) up += 250;
      if (on(pol.microphone?.mode)) up += 40;
      return { upKbps: up, downKbps: 500 };
    }
    return {
      /** Takes the page's samples and returns a verdict in plain words. */
      async record(p, sessionId, { samples, downKbps = null, upKbps = null } = {}) {
        const s = await candSession(ctx, p, sessionId);
        if (!Array.isArray(samples) || samples.length < 5 || samples.length > 100)
          throw badRequest(
            'Send between 5 and 100 samples',
            { fields: ['samples'] },
            'field_invalid',
          );
        const good = [];
        let lost = 0;
        for (const x of samples) {
          if (!x || typeof x !== 'object')
            throw badRequest(
              'Each sample must be an object',
              { fields: ['samples'] },
              'field_invalid',
            );
          if (x.ok === false) {
            lost += 1;
            continue;
          }
          const v = Number(x.ms);
          if (!Number.isFinite(v) || v < 0 || v > 60000)
            throw badRequest(
              'Sample times must be between 0 and 60000 ms',
              { fields: ['samples'] },
              'field_invalid',
            );
          good.push(v);
        }
        const lossPct = Math.round((1000 * lost) / samples.length) / 10;
        const med = good.length ? median(good) : null;
        let jitter = null;
        if (good.length > 1) {
          let t = 0;
          for (let i = 1; i < good.length; i += 1) t += Math.abs(good[i] - good[i - 1]);
          jitter = Math.round((10 * t) / (good.length - 1)) / 10;
        }
        const down = downKbps === null ? null : Number(downKbps);
        const up = upKbps === null ? null : Number(upKbps);
        for (const [k, v] of [
          ['downKbps', down],
          ['upKbps', up],
        ])
          if (v !== null && (!Number.isFinite(v) || v < 0 || v > 1e7))
            throw badRequest(`${k} must be a number`, { fields: [k] }, 'field_invalid');
        const need = needs(policyOf(s));
        const advice = [];
        let verdict = 'good';
        const worse = (v) => {
          const order = ['good', 'fair', 'poor', 'unusable'];
          if (order.indexOf(v) > order.indexOf(verdict)) verdict = v;
        };
        if (lossPct > 3) {
          worse('fair');
          advice.push('Some test messages were lost. Move closer to your router or use a cable.');
        }
        if (lossPct > 8) worse('poor');
        if (lossPct > 20 || good.length === 0) worse('unusable');
        if (med !== null && med > 200) {
          worse('fair');
          advice.push(
            'Your connection is slow to respond. Close video calls, downloads and other devices.',
          );
        }
        if (med !== null && med > 400) worse('poor');
        if (jitter !== null && jitter > 60) {
          worse('fair');
          advice.push('Your connection is unsteady. Stay near the router and avoid moving around.');
        }
        if (jitter !== null && jitter > 120) worse('poor');
        if (up !== null && up < need.upKbps) {
          worse('poor');
          advice.push(`Your upload speed is low. This exam needs about ${need.upKbps} kbps.`);
        }
        if (up !== null && up < need.upKbps * 0.5) worse('unusable');
        if (down !== null && down < need.downKbps) {
          worse('fair');
          advice.push(`Your download speed is low. About ${need.downKbps} kbps is needed.`);
        }
        if (!advice.length && verdict === 'good')
          advice.push('Your connection looks steady enough for this exam.');
        if (verdict === 'unusable')
          advice.push(
            'This connection is not suitable. Try another place or network, or ask the examinations office about the supervised venue.',
          );
        const detail = { needs: need, lostSamples: lost };
        const id = await put(ctx, 'g2_network_tests', {
          session_id: sessionId,
          samples: samples.length,
          median_ms: med,
          jitter_ms: jitter,
          loss_pct: lossPct,
          down_kbps: down,
          up_kbps: up,
          verdict,
          detail,
          at: nowIso(ctx),
        });
        await ctx
          .record(sessionId, { type: 'network_test_recorded', payload: { verdict } })
          .catch(() => {});
        return {
          id,
          verdict,
          medianMs: med,
          jitterMs: jitter,
          lossPct,
          downKbps: down,
          upKbps: up,
          needs: need,
          advice,
          canTryAgain: true,
        };
      },

      async history(p, sessionId) {
        await candSession(ctx, p, sessionId);
        const list = await rows(
          ctx,
          'SELECT id, verdict, median_ms, jitter_ms, loss_pct, down_kbps, up_kbps, at FROM g2_network_tests WHERE session_id=$1 ORDER BY at DESC',
          [sessionId],
        );
        return {
          items: list.map((r) => ({
            id: r.id,
            verdict: r.verdict,
            medianMs: r.median_ms,
            jitterMs: r.jitter_ms,
            lossPct: r.loss_pct,
            downKbps: r.down_kbps,
            upKbps: r.up_kbps,
            at: r.at,
          })),
        };
      },

      async latest(p, sessionId) {
        const h = await this.history(p, sessionId);
        return h.items[0] || null;
      },
      note: (v) => text(v, 'note', { required: false, max: 200 }),
    };
  },
);
