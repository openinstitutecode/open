import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-AUD-002', key: 'audioMonitoring', name: 'Configurable Audio Monitoring', status: 'built' },
  (ctx) => ({
    /**
     * Audio is collected only if ALL hold: the microphone is part of the exam, the policy gives a written justification, the candidate acknowledged the
     * notice, and no approved audio exemption applies. Every stream report for the microphone passes through this gate.
     */
    async collectable(session) {
      const s = pj(session.policy_snapshot); const reasons = [];
      if (s.microphone.mode === 'off') reasons.push('microphone_off');
      if (!String(s.privacy.justifications?.microphone || '').trim()) reasons.push('no_justification');
      if (!(await ctx.svc.consents.has(session.id))) reasons.push('notice_not_acknowledged');
      if ((await ctx.svc.audioExceptions.status(session.id)).exempt) reasons.push('audio_exempt');
      return { collect: reasons.length === 0, reasons, mode: s.microphone.mode, liveListening: s.microphone.liveMonitoring === true, disclosed: reasons.every((r) => r !== 'notice_not_acknowledged') };
    },
    /** What the candidate is told, built from the same policy that gates collection. */
    disclosure(session) {
      const s = pj(session.policy_snapshot);
      if (s.microphone.mode === 'off') return null;
      return { purpose: s.privacy.justifications?.microphone || null, whatIsCollected: 'Sound level and speech-activity indicators' + (s.evidence.retentionDays.audio ? ' and, where policy records audio, short audio clips' : ''), liveListening: s.microphone.liveMonitoring === true, retentionDays: s.evidence.retentionDays.audio, required: s.microphone.mode === 'required' };
    },
  }),
);
