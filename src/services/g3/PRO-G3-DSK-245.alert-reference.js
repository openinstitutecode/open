import { defineService } from '../../kernel/define.js';
import { need, rows, ms } from './_g3.js';
import { GUIDE } from './PRO-G3-DSK-214.risk-in-words.js';

export const ESCALATE_WHEN = {
  'Looking away from the screen': 'Only if it keeps happening and you saw something yourself.',
  'No face in view': 'If the candidate does not respond to your message within a few minutes.',
  'More than one face':
    'When you can see another person helping, or the candidate will not say who it is.',
  'Left the exam window': 'If it repeats after you asked them to stay in the exam.',
  'Left full screen': 'Rarely. Ask them to go back first.',
  'Pasted text': 'If a large amount was pasted and the timeline shows no source for it.',
  'Voices or noise': 'If you can hear someone giving answers.',
  'Connection trouble':
    'If it lasts more than a few minutes, or many candidates are affected at once.',
  'Device clock differs': 'Never for conduct. Tell support if the gap is large.',
};

export default defineService(
  {
    code: 'PRO-G3-DSK-245',
    key: 'g3DskAlertReference',
    name: 'Alert Quick-Reference Card',
    status: 'ui_untested',
    limitations:
      'The wording for each kind of indicator is written here, not taken from a detector manual. Indicators that have been raised but have no card are listed under `uncovered`, so a gap shows instead of hiding.',
  },
  (ctx) => ({
    async cards(p) {
      need(ctx, p, 'live.board.view');
      const since = new Date(ctx.clock.now() - 7 * 86400000).toISOString();
      const alerts = await rows(
        ctx,
        `SELECT a.rule_id, a.title, a.severity, a.created_at FROM proctoring_alerts a JOIN proctoring_sessions s ON s.id=a.session_id
         WHERE s.institution_id=$1 AND a.created_at>=$2`,
        [p.inst, since],
      );
      const seen = new Set();
      const cards = GUIDE.map((g) => {
        const mine = alerts.filter((a) => g.match.test(`${a.title} ${a.rule_id}`));
        mine.forEach((a) => seen.add(a));
        const worst = mine.reduce(
          (m, a) => (['high', 'critical'].includes(a.severity) ? a.severity : m),
          null,
        );
        return {
          topic: g.topic,
          means: g.means,
          doesNotMean: g.doesNotMean,
          firstStep: g.firstStep,
          escalateWhen: ESCALATE_WHEN[g.topic] || 'When you cannot resolve it yourself.',
          raisedLastWeek: mine.length,
          highestSeen: worst,
          lastRaisedAt: mine.reduce(
            (m, a) => (!m || ms(a.created_at) > ms(m) ? a.created_at : m),
            null,
          ),
        };
      });
      const uncovered = [...new Set(alerts.filter((a) => !seen.has(a)).map((a) => a.rule_id))];
      return {
        cards,
        uncovered,
        reminder:
          'An indicator is a prompt to look. It is never a finding, and the card never says what the candidate did.',
      };
    },
  }),
);
