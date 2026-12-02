import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  put,
  nowIso,
  text,
  oneOfList,
  notFound,
  assertCalm,
  audit,
} from './_g3.js';

export const ANSWERS = [
  {
    key: 'clock_server',
    topic: 'Time',
    question: 'Which clock counts?',
    en: 'The clock on your exam screen follows the server. That is the one that counts, even if your own device shows something different.',
    sw: 'Saa kwenye skrini ya mtihani inafuata seva. Hiyo ndiyo inayohesabiwa, hata kama kifaa chako kinaonyesha tofauti.',
  },
  {
    key: 'extra_time',
    topic: 'Time',
    question: 'Do I have extra time?',
    en: 'If you have an arrangement for extra time it is already added to your clock. The time left on your screen already includes it.',
    sw: 'Ikiwa una mpango wa muda wa ziada, umeshaongezwa kwenye saa yako. Muda unaoonyeshwa tayari unaujumuisha.',
  },
  {
    key: 'restart_browser',
    topic: 'Technical',
    question: 'Can I restart my browser?',
    en: 'Please do not close the exam. If the page has frozen, wait one minute. If nothing changes, tell me here and I will help you reconnect.',
    sw: 'Tafadhali usifunge mtihani. Ikiwa ukurasa umegandana, subiri dakika moja. Kama hakuna mabadiliko, niambie hapa nitakusaidia kuunganisha tena.',
  },
  {
    key: 'camera_moved',
    topic: 'Technical',
    question: 'My camera moved. What should I do?',
    en: 'Please put your camera back so your face and desk can be seen, then tell me when it is done.',
    sw: 'Tafadhali rudisha kamera mahali pake ili uso na meza yako vionekane, kisha uniambie ukimaliza.',
  },
  {
    key: 'toilet',
    topic: 'Welfare',
    question: 'Can I leave the room?',
    en: 'Use the break button if this exam allows breaks. If it does not, tell me what you need and I will check with my supervisor.',
    sw: 'Tumia kitufe cha mapumziko ikiwa mtihani huu unaruhusu. Kama haukuruhusu, niambie unachohitaji nitaangalia na msimamizi wangu.',
  },
  {
    key: 'question_unclear',
    topic: 'Questions',
    question: 'I do not understand a question.',
    en: 'I cannot explain or interpret exam questions. Answer as best you can from what is written, and note any assumption you make.',
    sw: 'Siwezi kueleza wala kutafsiri maswali ya mtihani. Jibu kadri uwezavyo kutokana na yaliyoandikwa, na uandike dhana yoyote unayoifanya.',
  },
  {
    key: 'notes_allowed',
    topic: 'Rules',
    question: 'May I use my notes or a calculator?',
    en: 'Only what the exam instructions list is allowed. Please read the instructions page again. If it is not listed, it is not allowed.',
    sw: 'Ni kile tu kilichoorodheshwa kwenye maelekezo ya mtihani kinachoruhusiwa. Tafadhali soma tena ukurasa wa maelekezo. Kisipoorodheshwa, hakiruhusiwi.',
  },
  {
    key: 'save_answers',
    topic: 'Technical',
    question: 'Are my answers saved?',
    en: 'Yes. Your answers save as you type. If you see a "waiting to save" note, keep the page open and it will catch up when your connection returns.',
    sw: 'Ndiyo. Majibu yako huhifadhiwa unapoandika. Ukiona ujumbe wa "inasubiri kuhifadhi", acha ukurasa wazi na yatahifadhiwa mtandao ukirudi.',
  },
  {
    key: 'submit_how',
    topic: 'Finishing',
    question: 'How do I finish?',
    en: 'Use the Review button, check each question, then submit. Once you submit you cannot go back in.',
    sw: 'Tumia kitufe cha Kagua, angalia kila swali, kisha wasilisha. Ukishawasilisha huwezi kurudi ndani.',
  },
  {
    key: 'noise',
    topic: 'Environment',
    question: 'There is noise where I am.',
    en: 'Thank you for telling me. If you can move somewhere quieter without leaving the camera view, please do. Otherwise carry on and I will note it.',
    sw: 'Asante kwa kuniambia. Ukiweza kuhamia mahali tulivu bila kutoka kwenye mwonekano wa kamera, tafadhali fanya hivyo. Vinginevyo endelea nami nitaandika.',
  },
];

export default defineService(
  {
    code: 'PRO-G3-DSK-238',
    key: 'g3DskAnswerTemplates',
    name: 'Answer Templates for Candidate Questions',
    status: 'ui_untested',
    limitations:
      'The English wording is the official text. The Kiswahili wording was written by the developers and has not been reviewed by a translator; the response says so (`swahiliReviewed: false`). A template fills the answer box; the person can edit it before sending.',
  },
  (ctx) => ({
    list(p, { lang = 'en', topic = null } = {}) {
      need(ctx, p, 'live.board.view');
      oneOfList(lang, ['en', 'sw'], 'lang');
      const items = ANSWERS.filter((a) => !topic || a.topic === topic).map((a) => ({
        key: a.key,
        topic: a.topic,
        question: a.question,
        text: a[lang],
        lang,
      }));
      return { items, topics: [...new Set(ANSWERS.map((a) => a.topic))], swahiliReviewed: false };
    },

    /** Suggests templates for a thread by words in the candidate's question. */
    async suggest(p, threadId) {
      need(ctx, p, 'live.board.view');
      const t = await one(ctx, 'SELECT * FROM g2_threads WHERE id=$1', [threadId]);
      if (!t) throw notFound('No such thread');
      const first = await rows(
        ctx,
        "SELECT body FROM g2_thread_messages WHERE thread_id=$1 AND author_role='candidate' ORDER BY at",
        [threadId],
      );
      const hay = `${t.subject} ${first.map((m) => m.body).join(' ')}`.toLowerCase();
      const score = (a) =>
        `${a.question} ${a.topic} ${a.key.replace(/_/g, ' ')}`
          .toLowerCase()
          .split(/\W+/)
          .filter((w) => w.length > 3 && hay.includes(w)).length;
      const ranked = ANSWERS.map((a) => ({ a, s: score(a) }))
        .filter((x) => x.s > 0)
        .sort((x, y) => y.s - x.s)
        .slice(0, 3);
      const prefs = await one(
        ctx,
        'SELECT p.lang FROM g2_cand_prefs p JOIN proctoring_sessions s ON s.student_ref=p.student_ref WHERE s.id=$1',
        [t.session_id],
      );
      const lang = prefs?.lang === 'sw' ? 'sw' : 'en';
      return {
        threadId,
        lang,
        items: ranked.map((x) => ({ key: x.a.key, question: x.a.question, text: x.a[lang] })),
      };
    },

    /** Answers a thread using a template, optionally edited. Records that the template was used and whether it was changed. */
    async answer(p, threadId, { templateKey, lang = 'en', body = null, close = false } = {}) {
      need(ctx, p, 'live.board.view');
      oneOfList(lang, ['en', 'sw'], 'lang');
      const tpl = ANSWERS.find((a) => a.key === templateKey);
      if (!tpl) throw notFound('No such answer template');
      const original = tpl[lang];
      const final = body === null ? original : text(body, 'body', { min: 3, max: 1500 });
      assertCalm(final, 'Your answer');
      const out = await ctx.svc.g2CanThreads.answer(p, threadId, { body: final, close });
      await put(ctx, 'g3_answer_uses', {
        template_key: tpl.key,
        thread_id: threadId,
        actor: p.userRef,
        lang,
        edited: final === original ? 0 : 1,
        at: nowIso(ctx),
      });
      await audit(ctx, p, 'desk.answer_template', 'thread', threadId, {
        template: tpl.key,
        edited: final !== original,
      });
      return out;
    },

    /** Which templates are used most, and how often they are edited first. Supervisors only. */
    async usage(p) {
      need(ctx, p, 'oversight.view');
      const list = await rows(
        ctx,
        'SELECT template_key, COUNT(*) AS n, SUM(edited) AS edited FROM g3_answer_uses GROUP BY template_key ORDER BY n DESC',
      );
      return {
        items: list.map((r) => ({
          key: r.template_key,
          uses: Number(r.n),
          edited: Number(r.edited || 0),
          question: ANSWERS.find((a) => a.key === r.template_key)?.question || r.template_key,
        })),
      };
    },
  }),
);
