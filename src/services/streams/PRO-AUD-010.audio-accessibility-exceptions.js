import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-AUD-010', key: 'audioExceptions', name: 'Audio Accessibility Exceptions', status: 'built' },
  (ctx) => ({
    /**
     * Whether a candidate's session runs without audio monitoring because of an approved audio_exempt accommodation (PRO-ACC-001/CORE-005),
     * and which compensating controls the policy then carries. The exemption is read from the frozen snapshot, so it cannot be silently dropped.
     */
    async status(sessionId) {
      const s = (await ctx.db.query('SELECT policy_snapshot, policy_sources FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const settings = pj(s.policy_snapshot);
      const adj = (pj(s.policy_sources, {}).adjustments || []).filter((a) => a.kind === 'audio_exempt');
      const exempt = adj.length > 0;
      return {
        exempt, microphone: settings.microphone.mode, liveMonitoring: !!settings.microphone.liveMonitoring,
        compensatingControls: exempt ? { liveInvigilation: !!settings.liveInvigilation.enabled } : null,
        // an exempt candidate must never accumulate audio-derived indicators or audio evidence
        audioIndicatorsAccepted: !exempt,
        adjustments: adj.map((a) => a.change),
      };
    },
    /** Audio-derived events or evidence for an exempt session are a defect (the policy turned the microphone off); report them. */
    async violations(sessionId) {
      const st = await this.status(sessionId);
      if (!st.exempt) return [];
      const ev = (await ctx.db.query("SELECT id, type FROM proctoring_events WHERE session_id=$1 AND type IN ('audio_activity_sustained','indicator_audio_activity','multiple_speakers_sustained','speech_activity_reported')", [sessionId])).rows;
      const aud = (await ctx.db.query("SELECT id FROM proctoring_evidence WHERE session_id=$1 AND kind='audio'", [sessionId])).rows;
      return [...ev.map((e) => ({ kind: 'event', id: e.id, type: e.type })), ...aud.map((a) => ({ kind: 'evidence', id: a.id }))];
    },
  }),
);
