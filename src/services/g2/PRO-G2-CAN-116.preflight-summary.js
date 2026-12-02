import { defineService } from '../../kernel/define.js';
import {
  conflict,
  candSession,
  loadSession,
  policyOf,
  put,
  rows,
  one,
  nowIso,
  FINISHED,
  text,
  percentDone,
} from './_g2.js';

/** Where each requirement is fixed on the candidate pages. */
const FIX = {
  consent: { label: 'Confirm what is recorded', link: 'consent' },
  preflight: { label: 'Run the equipment check', link: 'devices' },
  identity: { label: 'Check your identity', link: 'identity' },
  step_up: { label: 'Extra verification', link: 'identity' },
  seb: { label: 'Open the exam in Safe Exam Browser', link: 'seb' },
  secondary_camera: { label: 'Connect your phone camera', link: 'pair' },
  device_ownership: { label: 'Confirm the phone is yours', link: 'pair' },
  camera_preview: { label: 'Look at your camera preview', link: 'devices' },
  placement_preview: { label: 'Check the phone placement', link: 'pair' },
  venue_attendance: { label: 'Check in at the supervised venue', link: 'help' },
};
/** Requirements that policy lets a candidate leave for the invigilator to confirm. Empty unless the policy says otherwise. */
const SKIPPABLE = new Set(['camera_preview']);

export default defineService(
  {
    code: 'PRO-G2-CAN-116',
    key: 'g2CanPreflight',
    name: 'Preflight Summary With Fix Links',
    status: 'ui_untested',
    limitations:
      'Combines existing readiness checks and was tested through the API. A skipped optional check is recorded and shown to staff; it does not change whether the waiting room admits the candidate, which still follows the existing policy.',
  },
  (ctx) => ({
    /** Every requirement with pass / fix / skipped, and a link that leads to the page that fixes it. */
    async summary(p, sessionId) {
      await candSession(ctx, p, sessionId);
      const s = await loadSession(ctx, sessionId);
      const req = await ctx.svc.waitingRoom.requirements(s);
      const skips = await rows(
        ctx,
        'SELECT check_key, reason, at FROM g2_preflight_skips WHERE session_id=$1',
        [sessionId],
      );
      const skipMap = new Map(skips.map((x) => [x.check_key, x]));
      const items = req.items.map((r) => {
        const skipped = !r.ok && skipMap.has(r.id);
        return {
          id: r.id,
          label: FIX[r.id]?.label || r.id,
          status: r.ok ? 'pass' : skipped ? 'skipped' : 'fix',
          detail: r.detail,
          fixPath: r.ok ? null : `/candidate/session/${sessionId}/${FIX[r.id]?.link || 'prepare'}`,
          canSkip: !r.ok && !skipped && SKIPPABLE.has(r.id),
          skippedReason: skipped ? skipMap.get(r.id).reason : null,
        };
      });
      const steps = items.map((i) => ({ done: i.status !== 'fix' }));
      return {
        sessionId,
        ready: items.every((i) => i.status !== 'fix'),
        percent: percentDone(steps),
        items,
        fixFirst: items.find((i) => i.status === 'fix') || null,
      };
    },

    /** Leaving one optional check for the invigilator, with a stated reason. Only checks named as skippable can be skipped. */
    async skip(p, sessionId, { checkKey, reason } = {}) {
      const s = await candSession(ctx, p, sessionId);
      if (FINISHED.includes(s.state)) throw conflict('Your session has ended.', 'session_finished');
      if (!SKIPPABLE.has(checkKey))
        throw conflict('That check cannot be skipped.', 'not_skippable');
      const why = text(reason, 'reason', { min: 5, max: 300 });
      const prior = await one(
        ctx,
        'SELECT id FROM g2_preflight_skips WHERE session_id=$1 AND check_key=$2',
        [sessionId, checkKey],
      );
      if (!prior)
        await put(ctx, 'g2_preflight_skips', {
          session_id: sessionId,
          check_key: checkKey,
          reason: why,
          at: nowIso(ctx),
        });
      await ctx
        .record(sessionId, { type: 'preflight_check_skipped', payload: { check: checkKey } })
        .catch(() => {});
      return this.summary(p, sessionId);
    },

    skippable: () => [...SKIPPABLE],
    policyNeeds: (s) => Object.keys(policyOf(s)).length,
  }),
);
