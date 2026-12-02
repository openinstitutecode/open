import { defineService } from '../../kernel/define.js';
import { need, rows, put, nowIso, notFound, badRequest, oneOfList, ownerOf } from './_g3.js';

/**
 * Each scenario is a situation, a few decisions and, for each option, how many points it earns and why.
 * Points are practice feedback only; they are never shown to anyone but the person practising and are not part of any appraisal.
 */
export const SCENARIOS = [
  {
    key: 'mass_dropout',
    title: 'Twenty candidates drop out at once',
    situation:
      'Twenty minutes into the exam, 22 of 60 candidates lose their connection within the same minute. The platform status page shows no problem.',
    steps: [
      {
        id: 'first',
        prompt: 'What do you do first?',
        options: [
          {
            id: 'a',
            text: 'Open the connection heat strip and check whether the drops share a time.',
            points: 3,
            why: 'A shared time points to a shared cause, which changes everything that follows.',
          },
          {
            id: 'b',
            text: 'Message each candidate to ask what happened.',
            points: 0,
            why: 'They cannot read it while offline, and it spends your time on 22 separate conversations.',
          },
          {
            id: 'c',
            text: 'Open an incident for each candidate.',
            points: 0,
            why: 'This is not a conduct matter. It would create 22 cases for a technical event.',
          },
        ],
      },
      {
        id: 'record',
        prompt: 'You think it is a shared cause. How do you record it?',
        options: [
          {
            id: 'a',
            text: 'Open one group interruption with the cause and add every affected candidate.',
            points: 3,
            why: 'One event, many candidates, one cause: the record stays honest and time credit can be decided once.',
          },
          {
            id: 'b',
            text: 'Do nothing; the system records the drops.',
            points: 1,
            why: 'The drops are recorded, but nobody has said why, and credit decisions will be made one by one.',
          },
          {
            id: 'c',
            text: 'Write a note on each session.',
            points: 1,
            why: 'It works but takes long and invites differing wording.',
          },
        ],
      },
      {
        id: 'tell',
        prompt: 'How do you tell the candidates?',
        options: [
          {
            id: 'a',
            text: 'Send a broadcast saying the problem is known, answers are saved and they should not refresh.',
            points: 3,
            why: 'Calm, factual and tells them what to do and not do.',
          },
          {
            id: 'b',
            text: 'Wait until everyone is back, then explain.',
            points: 0,
            why: 'Candidates who are back have no information and may refresh and lose work.',
          },
        ],
      },
    ],
  },
  {
    key: 'tired_invigilator',
    title: 'An invigilator is overloaded',
    situation:
      'One invigilator has 34 sessions and four open alerts older than 20 minutes. Another has 9 sessions.',
    steps: [
      {
        id: 'see',
        prompt: 'How do you confirm what is happening?',
        options: [
          {
            id: 'a',
            text: 'Look at the workload page and the escalation ageing chart.',
            points: 3,
            why: 'Numbers first, so the conversation is about facts.',
          },
          {
            id: 'b',
            text: 'Tell the invigilator to work faster.',
            points: 0,
            why: 'It does not change the load and costs you their goodwill.',
          },
        ],
      },
      {
        id: 'move',
        prompt: 'What do you do about the load?',
        options: [
          {
            id: 'a',
            text: 'Preview a move of about ten sessions to the lighter invigilator, and say why in the reason.',
            points: 3,
            why: 'A preview shows the load after the move; the reason keeps a record.',
          },
          {
            id: 'b',
            text: 'Move all the sessions with alerts.',
            points: 0,
            why: 'It hands the hardest ones to someone with the least context.',
          },
        ],
      },
      {
        id: 'talk',
        prompt: 'And then?',
        options: [
          {
            id: 'a',
            text: 'Speak to both people before they find the change on their screens.',
            points: 3,
            why: 'The system does not tell them. A short conversation avoids a missed session.',
          },
          {
            id: 'b',
            text: 'Leave them to notice.',
            points: 0,
            why: 'A session can sit unwatched while each assumes the other has it.',
          },
        ],
      },
    ],
  },
  {
    key: 'conduct_claim',
    title: 'An invigilator wants to end an attempt',
    situation:
      'An invigilator asks you to terminate an attempt because the candidate "keeps looking away". There are two low-severity indicators and no message was sent.',
    steps: [
      {
        id: 'look',
        prompt: 'What do you do?',
        options: [
          {
            id: 'a',
            text: 'Ask them to send the standard message, watch the live view and add a factual note first.',
            points: 3,
            why: 'Ending an attempt is the strongest step. The record supports a message, not a termination.',
          },
          {
            id: 'b',
            text: 'Approve it; the invigilator is there and you are not.',
            points: 0,
            why: 'A review of proportionality would later flag this as stronger than the record supports.',
          },
        ],
      },
      {
        id: 'route',
        prompt: 'The candidate keeps looking away after the message. What next?',
        options: [
          {
            id: 'a',
            text: 'Open an incident from the timeline moments so a reviewer can decide, and let the attempt continue.',
            points: 3,
            why: "A reviewer decides, with the candidate's explanation, after the exam.",
          },
          {
            id: 'b',
            text: 'Tell the candidate they are being investigated for cheating.',
            points: 0,
            why: 'It accuses and prejudges, and it distresses the candidate during the exam.',
          },
        ],
      },
    ],
  },
];

export default defineService(
  {
    code: 'PRO-G3-DSK-268',
    key: 'g3SupLeadScenarios',
    name: 'Team-Lead Practice Scenarios',
    status: 'ui_untested',
    limitations:
      'Three written scenarios authored by the developers, not by the College. Marks are practice feedback only. They have not been reviewed by an experienced supervisor, which should happen before use in training.',
  },
  (ctx) => ({
    list(p) {
      need(ctx, p, 'oversight.view');
      return {
        items: SCENARIOS.map((s) => ({
          key: s.key,
          title: s.title,
          steps: s.steps.length,
          maxScore: s.steps.reduce((a, st) => a + Math.max(...st.options.map((o) => o.points)), 0),
        })),
      };
    },

    /** The scenario without the points or the explanations, so the answers are not given away. */
    get(p, key) {
      need(ctx, p, 'oversight.view');
      const s = SCENARIOS.find((x) => x.key === key);
      if (!s) throw notFound('No such scenario');
      return {
        key: s.key,
        title: s.title,
        situation: s.situation,
        steps: s.steps.map((st) => ({
          id: st.id,
          prompt: st.prompt,
          options: st.options.map((o) => ({ id: o.id, text: o.text })),
        })),
      };
    },

    async submit(p, key, { answers } = {}) {
      need(ctx, p, 'oversight.view');
      const s = SCENARIOS.find((x) => x.key === key);
      if (!s) throw notFound('No such scenario');
      if (!answers || typeof answers !== 'object')
        throw badRequest('answers must be an object', { fields: ['answers'] });
      let score = 0;
      const feedback = [];
      for (const st of s.steps) {
        const chosen = oneOfList(
          answers[st.id],
          st.options.map((o) => o.id),
          `answers.${st.id}`,
        );
        const o = st.options.find((x) => x.id === chosen);
        const best = st.options.reduce((m, x) => (x.points > m.points ? x : m), st.options[0]);
        score += o.points;
        feedback.push({
          step: st.id,
          prompt: st.prompt,
          chose: o.text,
          points: o.points,
          why: o.why,
          better: o.points < best.points ? { text: best.text, why: best.why } : null,
        });
      }
      const max = s.steps.reduce((a, st) => a + Math.max(...st.options.map((o) => o.points)), 0);
      await put(ctx, 'g3_scenario_attempts', {
        owner: ownerOf(p),
        scenario_key: key,
        answers,
        score,
        max_score: max,
        at: nowIso(ctx),
      });
      return {
        key,
        score,
        maxScore: max,
        feedback,
        note: 'Practice feedback only. It is private to you.',
      };
    },

    async mine(p) {
      need(ctx, p, 'oversight.view');
      const list = await rows(
        ctx,
        'SELECT scenario_key, score, max_score, at FROM g3_scenario_attempts WHERE owner=$1 ORDER BY at DESC LIMIT 50',
        [ownerOf(p)],
      );
      return {
        items: list.map((r) => ({
          key: r.scenario_key,
          score: r.score,
          maxScore: r.max_score,
          at: r.at,
        })),
      };
    },
  }),
);
