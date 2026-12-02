import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';
import { minUplinkKbps } from '../core/PRO-CORE-006.readiness-checklist.js';

export default defineService(
  { code: 'PRO-ACC-007', key: 'lowBandwidth', name: 'Low-Bandwidth Mode', status: 'blackbox',
    limitations: 'BATCH 3: the browser-side code that completes this feature (public/proctor-probe.js, public/proctor-client.js) is now written but has NOT been run in any real browser, camera, phone or throttled network, so the whole feature is untested end to end. Earlier note: The server decides when low-bandwidth mode applies and tells the client how to behave (longer snapshot interval, no optional streams, fewer metrics). It records the switch as an event, but honouring the instruction (actually lowering bitrate/resolution) happens in the browser client, which is not part of this batch.' },
  (ctx) => ({
    /** Pure decision from policy + measured uplink. Required evidence channels stay on; optional ones are suspended first. */
    decide(session, uplinkKbps) {
      const s = pj(session.policy_snapshot);
      const need = minUplinkKbps(s);
      const forced = s.lowBandwidth.forced === true;
      const poor = Number.isFinite(uplinkKbps) && uplinkKbps < need;
      const active = s.lowBandwidth.allowed && (forced || poor);
      return { active, reason: forced ? 'forced_by_accommodation_or_policy' : poor ? 'uplink_below_requirement' : null, requiredKbps: need, measuredKbps: uplinkKbps ?? null,
        suspendOptional: active ? ['live_view', 'secondary_camera_stream_if_optional', 'audio_if_optional'] : [], keep: ['heartbeat', 'event_telemetry', 'required_snapshots', 'answer_autosave'] };
    },
    /** Called from the heartbeat: records a switch into/out of the mode once per change. */
    async observe(session, uplinkKbps) {
      const d = this.decide(session, uplinkKbps);
      const recent = (await ctx.db.query("SELECT payload FROM proctoring_events WHERE session_id=$1 AND type='stream_quality_poor' ORDER BY seq DESC LIMIT 20", [session.id])).rows;
      const cur = recent.find((r) => pj(r.payload)?.lowBandwidthMode !== undefined);
      const was = cur ? pj(cur.payload).lowBandwidthMode === true : false;
      if (d.active !== was && (d.active || cur)) await ctx.record(session.id, { type: 'stream_quality_poor', payload: { lowBandwidthMode: d.active, reason: d.reason, measuredKbps: uplinkKbps ?? null } });
      return d;
    },
  }),
);
