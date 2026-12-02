import { defineService } from '../../kernel/define.js';
import { conflict, candSession, text, oneOfList, FINISHED } from './_g2.js';

/** Things that go wrong, what the candidate can try first, and who gets told if that fails. */
const CATALOGUE = [
  {
    key: 'camera',
    title: 'My camera stopped',
    self: [
      'Check the cable or that no other program uses the camera.',
      'Reload the exam page once; your answers are kept.',
    ],
    supportKind: 'camera',
  },
  {
    key: 'microphone',
    title: 'My microphone stopped',
    self: [
      'Check it is not muted in your system settings.',
      'Choose it again in the equipment list.',
    ],
    supportKind: 'microphone',
  },
  {
    key: 'screen',
    title: 'Screen sharing stopped',
    self: ['Press "Share screen again" and choose your whole screen.'],
    supportKind: 'screen',
  },
  {
    key: 'network',
    title: 'My internet is slow or dropped',
    self: [
      'Move closer to the router or use a cable.',
      'Keep the page open; it reconnects by itself.',
    ],
    supportKind: 'network',
  },
  {
    key: 'browser',
    title: 'The browser or exam page froze',
    self: ['Wait 20 seconds, then reload the page. You return to the same question.'],
    supportKind: 'browser',
  },
  {
    key: 'power',
    title: 'My computer is about to lose power',
    self: ['Plug in your charger now.'],
    supportKind: 'other',
  },
  { key: 'question', title: 'Something is wrong with a question', self: [], supportKind: 'other' },
  { key: 'other', title: 'Something else', self: [], supportKind: 'other' },
];

export default defineService(
  {
    code: 'PRO-G2-CAN-133',
    key: 'g2CanProblemSheet',
    name: 'I Have a Problem Sheet',
    status: 'ui_untested',
    limitations:
      'The self-help steps are written guidance. The service files the report with the existing technical support queue; how fast a person answers depends on staff on duty.',
  },
  (ctx) => ({
    catalogue: () => CATALOGUE.map(({ key, title, self }) => ({ key, title, self })),

    async report(p, sessionId, { category, detail } = {}) {
      const s = await candSession(ctx, p, sessionId);
      if (FINISHED.includes(s.state)) throw conflict('Your session has ended.', 'session_finished');
      const c = CATALOGUE.find((x) => x.key === category);
      oneOfList(
        category,
        CATALOGUE.map((x) => x.key),
        'category',
      );
      const body = text(detail, 'detail', { min: 10, max: 600 });
      const r = await ctx.svc.b8CanSupport.ask(p, sessionId, {
        kind: c.supportKind,
        detail: `[${c.title}] ${body}`,
      });
      const thread = await ctx.svc.g2CanThreads.open(p, sessionId, {
        kind: 'problem',
        subject: c.title,
        body,
      });
      return {
        requestId: r?.id || null,
        threadId: thread.id,
        message:
          'Your problem was sent. Keep this page open; a reply will appear in your messages.',
      };
    },
  }),
);
