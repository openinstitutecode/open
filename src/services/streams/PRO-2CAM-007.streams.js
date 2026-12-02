import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { iso, j, ms, pj, uuid } from '../../kernel/util.js';

export const KINDS = ['primary_cam', 'secondary_cam', 'mic', 'screen'];
const SETTING_OF = { primary_cam: 'webcam', secondary_cam: 'secondaryCamera', mic: 'microphone', screen: 'screen' };

export default defineService(
  {
    code: 'PRO-2CAM-007', key: 'streams', name: 'Independent Camera Streams', status: 'blackbox',
    limitations: 'Secondary stream registration, health and the invigilator console view are tested; the phone side ran only in a second Chromium context with a fake camera, not on a real phone.',
  },
  (ctx) => ({
    /** One row per stream the frozen policy enables (state "expected" until the first frames arrive). */
    async expect(sessionId, settings) {
      for (const kind of KINDS) {
        if (settings[SETTING_OF[kind]].mode === 'off') continue;
        await ctx.db.query("INSERT INTO proctoring_streams (id, session_id, kind, state, bytes_total) VALUES ($1,$2,$3,'expected',0)", [uuid(), sessionId, kind]);
      }
    },

    async get(sessionId, kind) {
      return (await ctx.db.query('SELECT * FROM proctoring_streams WHERE session_id=$1 AND kind=$2', [sessionId, kind])).rows[0] || null;
    },

    /**
     * Client metrics: { frames, bytes, width, height, fps, luma, lumaStdDev, level }.
     * A stream is "live" only when `frames` strictly grows between reports (a frozen counter is not a live feed).
     */
    async report(session, kind, m) {
      if (!KINDS.includes(kind)) throw badRequest('unknown stream kind');
      const st = await this.get(session.id, kind);
      if (!st) throw conflict(`Stream ${kind} is not enabled by this examination's policy`, 'stream_not_enabled');
      if (kind === 'mic') { const d = await ctx.svc.audioMonitoring.collectable(session); if (!d.collect) throw conflict(`Audio is not collected for this session: ${d.reasons[0]}`, 'audio_not_collected'); } // PRO-AUD-002
      if (kind === 'screen') await ctx.svc.screenConsent.assertGranted(session); // PRO-SCR-001 (only when the policy requires an explicit share grant)
      if (!Number.isFinite(m.frames) || m.frames < 0) throw badRequest('metrics.frames must be a non-negative number');
      const prev = pj(st.last_metrics, {});
      const grew = m.frames > (prev.frames ?? -1);
      const now = ctx.nowIso();
      const bytesDelta = Number.isFinite(m.bytes) && m.bytes >= (prev.bytes ?? 0) ? m.bytes - (prev.bytes ?? 0) : 0;
      const keep = { frames: m.frames, bytes: m.bytes ?? prev.bytes ?? 0, width: m.width, height: m.height, fps: m.fps, luma: m.luma, lumaStdDev: m.lumaStdDev, level: m.level, at: ctx.clock.now() };
      if (grew) {
        await ctx.db.query("UPDATE proctoring_streams SET state='live', last_frame_at=$1, lost_since=NULL, last_metrics=$2, bytes_total=bytes_total+$3, started_at=COALESCE(started_at,$1) WHERE id=$4", [now, j(keep), bytesDelta, st.id]);
      } else {
        await ctx.db.query('UPDATE proctoring_streams SET last_metrics=$1 WHERE id=$2', [j({ ...keep, frames: prev.frames ?? m.frames }), st.id]);
      }
      let recovered = false;
      if (grew && st.state === 'lost') {
        recovered = true;
        const lostFor = ms(st.lost_since) ? ctx.clock.now() - ms(st.lost_since) : null;
        await ctx.record(session.id, { type: 'stream_recovered', payload: { kind, lostMs: lostFor } });
        await ctx.svc.interruptions.close(session.id, `stream_${kind}`, { action: 'stream resumed' });
      }
      // downstream, independent per-kind analysers
      if (grew && (kind === 'primary_cam' || kind === 'secondary_cam')) {
        await ctx.svc.cameraQuality.assess(session, kind, keep);
        await ctx.svc.occlusion.observe(session, kind, keep);
      }
      if (grew && kind === 'mic') {
        await ctx.svc.audioQuality.assess(session, keep);
        if (typeof keep.level === 'number') await ctx.svc.audioActivity.observe(session, keep.level);
      }
      return { state: grew ? 'live' : st.state, recovered };
    },

    /**
     * Server-verified liveness: called when a hash-verified evidence item (snapshot / audio / screen clip) is sealed.
     * Unlike client counters this cannot be faked without uploading real bytes. Revives a lost stream.
     */
    async touch(sessionId, kind, bytes = 0) {
      const st = await this.get(sessionId, kind);
      if (!st) return false;
      await ctx.db.query("UPDATE proctoring_streams SET state='live', last_frame_at=$1, lost_since=NULL, bytes_total=bytes_total+$2, started_at=COALESCE(started_at,$1) WHERE id=$3", [ctx.nowIso(), bytes, st.id]);
      if (st.state === 'lost') {
        await ctx.record(sessionId, { type: 'stream_recovered', payload: { kind, via: 'evidence_upload', lostMs: st.lost_since ? ctx.clock.now() - ms(st.lost_since) : null } });
        await ctx.svc.interruptions.close(sessionId, `stream_${kind}`, { action: 'verified upload received' });
      }
      return true;
    },

    /** Marks live streams of `kinds` that stopped arriving as lost. Each feature service calls this for its own kind. */
    async sweepKinds(kinds, { eventType = 'stream_lost' } = {}) {
      const lost = [];
      const rows = (await ctx.db.query(
        `SELECT st.*, s.policy_snapshot FROM proctoring_streams st JOIN proctoring_sessions s ON s.id = st.session_id
         WHERE st.state = 'live' AND s.state IN ('active','paused') AND st.kind IN (${kinds.map((_, i) => `$${i + 1}`).join(',')})`, kinds)).rows;
      for (const r of rows) {
        const lossSec = pj(r.policy_snapshot).integrity.heartbeatLossSec;
        const silent = ctx.clock.now() - ms(r.last_frame_at);
        if (silent <= lossSec * 1000) continue;
        const u = await ctx.db.query("UPDATE proctoring_streams SET state='lost', lost_since=$1 WHERE id=$2 AND state='live'", [iso(ms(r.last_frame_at)), r.id]);
        if (!u.rowCount) continue;
        await ctx.record(r.session_id, { type: eventType, payload: { kind: r.kind, silentMs: silent, limitSec: lossSec } });
        await ctx.svc.interruptions.open(r.session_id, `stream_${r.kind}`, 'system');
        lost.push({ sessionId: r.session_id, kind: r.kind });
      }
      return lost;
    },

    async forSession(sessionId) {
      return (await ctx.db.query('SELECT * FROM proctoring_streams WHERE session_id=$1', [sessionId])).rows
        .map((r) => ({ kind: r.kind, state: r.state, lastFrameAt: ms(r.last_frame_at), lostSince: ms(r.lost_since), bytesTotal: Number(r.bytes_total), metrics: pj(r.last_metrics) }));
    },
  }),
);
