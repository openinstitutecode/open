import { defineService } from '../../kernel/define.js';
import { conflict, forbidden } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-CAM-013', key: 'snapshots', name: 'Authorized Snapshot Capture', status: 'built', },
  (ctx) => ({
    /** What the client is told to do: interval comes only from the frozen policy (0 = no stills). */
    plan(session) {
      const w = pj(session.policy_snapshot).webcam;
      return { enabled: w.mode !== 'off' && w.snapshotIntervalSec > 0, intervalSec: w.snapshotIntervalSec, noticeRequired: true };
    },
    /**
     * Server enforcement, independent of the client: stills are accepted only if policy enables them, the privacy
     * notice was acknowledged, and uploads are not more frequent than half the policy interval (stops a client or
     * attacker from harvesting more imagery than the notice promised).
     */
    async authorize(session) {
      const p = this.plan(session);
      if (!p.enabled) throw forbidden('Snapshots are not enabled for this examination', 'collection_not_permitted');
      if (!(await ctx.svc.consents.has(session.id))) throw forbidden('Privacy notice must be acknowledged before snapshots are collected', 'consent_required');
      const last = (await ctx.db.query("SELECT captured_at FROM proctoring_evidence WHERE session_id=$1 AND kind='snapshot' AND state <> 'deleted' ORDER BY captured_at DESC LIMIT 1", [session.id])).rows[0];
      if (last && ctx.clock.now() - ms(last.captured_at) < (p.intervalSec * 1000) / 2) throw conflict('Snapshot uploaded too soon after the previous one', 'snapshot_too_frequent');
      return p;
    },
  }),
);
