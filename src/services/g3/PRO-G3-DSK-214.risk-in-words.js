import { defineService } from '../../kernel/define.js';
import { need } from './_g3.js';

/**
 * Plain-language guidance per kind of indicator. Matching is on the indicator title or rule, in order; the first match wins.
 * `means` says what it may mean, `doesNotMean` says what it does not, `firstStep` is what to do first.
 */
export const GUIDE = [
  {
    match: /gaze|look(ing)? away|eye/i,
    topic: 'Looking away from the screen',
    means: 'The candidate looked away from the screen for longer than usual.',
    doesNotMean:
      'People think, read the question aloud or rest their eyes. Looking away is not evidence of anything on its own.',
    firstStep: 'Watch the live view or the last minute of the timeline before deciding anything.',
  },
  {
    match: /face.*(absent|missing|not)|no face/i,
    topic: 'No face in view',
    means: 'The camera did not see a face for a while.',
    doesNotMean:
      'Bad light, a moved camera or leaning out of frame look the same. It does not mean the candidate left.',
    firstStep: 'Send the standard message asking them to check their camera, then look again.',
  },
  {
    match: /multiple faces|second person|another person/i,
    topic: 'More than one face',
    means: 'The camera saw more than one face at some point.',
    doesNotMean:
      'A poster, a reflection or someone walking past can be picked up. It does not mean help was given.',
    firstStep: 'Open the snapshot, then ask the candidate calmly who else is in the room and why.',
  },
  {
    match: /focus|tab|window|visibility/i,
    topic: 'Left the exam window',
    means:
      'The exam window lost focus, for example when another window or a notification took over.',
    doesNotMean:
      'System pop-ups and accidental clicks do this. It is not proof the candidate looked something up.',
    firstStep: 'Check how often and for how long on the timeline before you say anything.',
  },
  {
    match: /fullscreen|full screen/i,
    topic: 'Left full screen',
    means: 'The candidate left full-screen mode.',
    doesNotMean:
      'It is easy to do by accident with a key press. It does not mean they did something else.',
    firstStep: 'Send the standard message asking them to return to full screen.',
  },
  {
    match: /paste|clipboard/i,
    topic: 'Pasted text',
    means: 'Text was pasted into an answer box.',
    doesNotMean:
      'Candidates sometimes paste their own text from earlier in the exam. It is not proof of outside help.',
    firstStep: 'Look at what was pasted and where it came from in the timeline.',
  },
  {
    match: /audio|voice|speech|noise|sound/i,
    topic: 'Voices or noise',
    means: 'The microphone picked up speech or loud noise.',
    doesNotMean: 'Households, traffic and the candidate reading aloud all do this.',
    firstStep: 'Listen only if your role allows it, and ask the candidate if they need quiet.',
  },
  {
    match: /connection|heartbeat|stream|network|offline|lost/i,
    topic: 'Connection trouble',
    means: 'A feed or the connection stopped for a while.',
    doesNotMean: 'This is a technical problem, not a conduct problem.',
    firstStep: 'Help them reconnect. Record it as an interruption so time is not lost.',
  },
  {
    match: /clock|time.*(skew|drift)/i,
    topic: 'Device clock differs',
    means: "The candidate's device clock disagrees with the server.",
    doesNotMean: 'Phones and laptops drift. It matters only for timing, not for conduct.',
    firstStep: 'Nothing to do unless the gap is large. The server clock decides the deadline.',
  },
];
const GENERIC = {
  topic: 'An indicator was raised',
  means: 'The system noticed something it was set up to point out.',
  doesNotMean: 'An indicator is a prompt to look. It is never a finding.',
  firstStep: 'Open the session and look before you act.',
};

export function guideFor(i) {
  return GUIDE.find((g) => g.match.test(`${i.title || ''} ${i.rule || ''}`)) || GENERIC;
}

const HIGH = ['high', 'critical'];

export default defineService(
  {
    code: 'PRO-G3-DSK-214',
    key: 'g3DskRiskWords',
    name: 'Session Risk in Words',
    status: 'ui_untested',
    limitations:
      'Turns the stored indicators into plain sentences with what they do and do not mean. The wording for each kind is written here and is not a legal or policy statement. No number, score or percentage is ever returned.',
  },
  (ctx) => ({
    async explain(p, sessionId) {
      need(ctx, p, 'live.board.view');
      const panel = await ctx.svc.b8InvRisk.panel(p, sessionId);
      const open = [];
      const known = [];
      for (const i of panel.indicators) {
        const g = guideFor(i);
        const item = {
          id: i.id,
          topic: g.topic,
          sentence: `${g.means} (${i.title})`,
          doesNotMean: g.doesNotMean,
          firstStep: g.firstStep,
          source: i.source,
          needsLook:
            i.status === 'open' &&
            (HIGH.includes(i.severity) || i.source !== 'automated indicator'),
          status: i.status,
          at: i.at,
          facts: (i.observed || []).map((o) => `${o.factor}: ${o.value}`),
        };
        (i.status === 'open' ? open : known).push(item);
      }
      const look = open.filter((i) => i.needsLook);
      const headline = !panel.indicators.length
        ? 'Nothing has been flagged in this session.'
        : look.length
          ? `${look.length === 1 ? 'One thing is' : `${look.length} things are`} worth a look now.`
          : open.length
            ? `${open.length === 1 ? 'One indicator is' : `${open.length} indicators are`} open, none urgent.`
            : 'Every indicator has been looked at.';
      return {
        sessionId,
        headline,
        needsLook: look,
        alsoOpen: open.filter((i) => !i.needsLook),
        alreadyLookedAt: known,
        reminder:
          'These are prompts for a person to look. Only a human review can reach a finding.',
        numbersShown: false,
      };
    },
  }),
);
