import { defineService } from '../../kernel/define.js';
import { badRequest, candSession, rows, oneOfList } from './_g2.js';

/** Plain reasons a photo can be unusable, with the one thing to change. Staff use the same codes when they reject a photo. */
export const REASONS = {
  dark: {
    title: 'The picture is too dark',
    advice: 'Turn on a light in front of you, or face a window.',
  },
  bright: {
    title: 'The picture is too bright',
    advice: 'Move away from a strong light behind or beside you.',
  },
  glare: {
    title: 'There is glare on the card',
    advice: 'Tilt the card slightly so the light does not bounce into the camera.',
  },
  blur: {
    title: 'The picture is blurred',
    advice: 'Hold still, hold the card about 30 cm away, and wait a moment for focus.',
  },
  cropped: {
    title: 'Part of the card or face is cut off',
    advice:
      'Move back until all four corners of the card, or your whole face, fit inside the outline.',
  },
  too_small: { title: 'It is too far away', advice: 'Move closer so the outline is filled.' },
  too_close: { title: 'It is too close', advice: 'Move back a little so your whole face fits.' },
  off_centre: {
    title: 'It is off to one side',
    advice: 'Centre yourself or the card inside the outline.',
  },
  low_resolution: {
    title: 'The camera picture is very small',
    advice: 'Choose another camera if you have one, or close other programs using the camera.',
  },
};

export default defineService(
  {
    code: 'PRO-G2-CAN-106',
    key: 'g2CanIdentityGuide',
    name: 'Identity Capture Guide and Specific Retry Reasons',
    status: 'ui_untested',
    limitations:
      'The measurements (brightness, glare, sharpness, edges) are taken by the page from a real camera frame; this service only judges the numbers it is given and was tested with synthetic numbers. Thresholds were set by reasoning, not by trials with real candidates and real ID cards.',
  },
  (ctx) => ({
    reasons: () => REASONS,

    /** The outline to draw over the live camera, in percentages of the frame, and how many tries are left. */
    async guide(p, sessionId, { kind = 'face' } = {}) {
      oneOfList(kind, ['face', 'id'], 'kind');
      await candSession(ctx, p, sessionId);
      const checks = await rows(
        ctx,
        'SELECT status FROM identity_checks WHERE session_id=$1 ORDER BY created_at',
        [sessionId],
      );
      const failures = checks.filter((c) => c.status === 'failed').length;
      return {
        sessionId,
        kind,
        outline:
          kind === 'face'
            ? { shape: 'oval', widthPct: 44, heightPct: 68, centreXPct: 50, centreYPct: 48 }
            : {
                shape: 'card',
                widthPct: 72,
                heightPct: 46,
                centreXPct: 50,
                centreYPct: 52,
                aspect: 1.586,
              },
        tips:
          kind === 'face'
            ? [
                'Face the light',
                'Look straight at the camera',
                'Remove a cap or sunglasses',
                'Keep your whole face inside the oval',
              ]
            : [
                'Lay the card flat',
                'All four corners must show',
                'Tilt slightly to remove glare',
                'Hold still until the outline turns green',
              ],
        attemptsLeft: Math.max(0, 3 - failures),
      };
    },

    /** Judges numbers measured by the page. Returns every reason found, most important first. */
    assess(p, sessionId, { kind = 'face', metrics } = {}) {
      oneOfList(kind, ['face', 'id'], 'kind');
      if (!metrics || typeof metrics !== 'object')
        throw badRequest('metrics required', { fields: ['metrics'] }, 'field_required');
      const num = (k) => {
        const v = Number(metrics[k]);
        if (!Number.isFinite(v))
          throw badRequest(
            `metrics.${k} must be a number`,
            { fields: [`metrics.${k}`] },
            'field_invalid',
          );
        return v;
      };
      const brightness = num('brightness');
      const glare = num('glare');
      const sharpness = num('sharpness');
      const edgeTouch = num('edgeTouch');
      const area = num('areaPct');
      const cx = num('centreXPct');
      const width = num('width');
      const found = [];
      if (width < 480) found.push('low_resolution');
      if (brightness < 60) found.push('dark');
      if (brightness > 215) found.push('bright');
      if (kind === 'id' && glare > 0.06) found.push('glare');
      if (sharpness < 60) found.push('blur');
      if (edgeTouch > 0.3) found.push('cropped');
      if (area < (kind === 'face' ? 8 : 30)) found.push('too_small');
      if (area > (kind === 'face' ? 55 : 90)) found.push('too_close');
      if (Math.abs(cx - 50) > 18) found.push('off_centre');
      return {
        ok: found.length === 0,
        kind,
        reasons: found.map((code) => ({ code, ...REASONS[code] })),
      };
    },

    /** Reason codes staff attached to the last failed check (written as `reason:glare` tags in the note). */
    async lastFailureReasons(p, sessionId) {
      await candSession(ctx, p, sessionId);
      const last = (
        await rows(
          ctx,
          "SELECT notes FROM identity_checks WHERE session_id=$1 AND status IN ('failed','appealed') ORDER BY updated_at DESC",
          [sessionId],
        )
      )[0];
      if (!last) return { reasons: [], note: null };
      const tags = [...String(last.notes || '').matchAll(/reason:([a-z_]+)/g)]
        .map((m) => m[1])
        .filter((c) => REASONS[c]);
      const plain = String(last.notes || '')
        .replace(/reason:[a-z_]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      return {
        reasons: [...new Set(tags)].map((code) => ({ code, ...REASONS[code] })),
        note: plain || null,
      };
    },
  }),
);
