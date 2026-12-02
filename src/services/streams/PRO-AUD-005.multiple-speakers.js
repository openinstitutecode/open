import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';

const NEED = 3, WINDOW_MS = 120000;

export default defineService(
  { code: 'PRO-AUD-005', key: 'multipleSpeakers', name: 'Multiple Speaker Indicators', status: 'blackbox',
    limitations: 'Speech-segment aggregation is tested with simulated frames. Speaker separation needs a model that is not part of this build; the energy-based segments are not evidence of a second person.', },
  (ctx) => ({
    async report(session, { speakers, confidence = 0.5 }) {
      const s = pj(session.policy_snapshot);
      if (s.microphone.mode === 'off') throw badRequest('The microphone is not part of this examination', null, 'microphone_off');
      if (!s.ai.acceptClientIndicators) return { accepted: false, reason: 'client_indicators_not_accepted' };
      if (!Number.isInteger(speakers) || speakers < 0 || speakers > 10) throw badRequest('speakers must be an integer 0-10');
      if (!(confidence >= 0 && confidence <= 1)) throw badRequest('confidence must be between 0 and 1');
      const map = (ctx._multiSpk ||= new Map());
      const st = map.get(session.id) || { hits: [], flagged: false };
      const now = ctx.clock.now();
      if (speakers >= 2) st.hits.push(now); else { st.hits = []; st.flagged = false; }
      st.hits = st.hits.filter((t) => now - t <= WINDOW_MS);
      let flagged = false;
      if (st.hits.length >= NEED && !st.flagged) {
        st.flagged = true; flagged = true;
        await ctx.record(session.id, { type: 'multiple_speakers_sustained', source: 'server:speaker-rule', confidence: Math.min(0.6, confidence), modelRef: { name: 'client-speaker-count', version: '1', rule: `${NEED} reports / ${WINDOW_MS / 1000}s` }, payload: { reports: st.hits.length } });
      }
      map.set(session.id, st);
      return { accepted: true, flagged };
    },
  }),
);
