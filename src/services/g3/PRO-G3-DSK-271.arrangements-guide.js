import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, asJson, ms } from './_g3.js';

/**
 * What each kind of arrangement means for the person at the desk. The reason behind an arrangement is never shown: it can reveal
 * a disability or a health matter, and the desk only needs to know what to expect and what not to do.
 */
export const GUIDE = {
  extra_time: {
    label: 'Extra time',
    detail: (p) => `${Number(p.extraMinutes)} extra minutes are already added to their clock.`,
    expect: 'Their exam ends later than the others. This is correct.',
    doNot: 'Do not message them about running over time before their own clock ends.',
  },
  pause_allowance: {
    label: 'More pauses',
    detail: (p) =>
      `${Number(p.extraPauses)} extra pause${Number(p.extraPauses) === 1 ? '' : 's'} allowed.`,
    expect: 'They may ask for a pause more often than other candidates.',
    doNot: 'Do not decline a pause because it is "another one". Check the allowance first.',
  },
  audio_exempt: {
    label: 'No microphone',
    detail: () => 'The microphone is not required for them.',
    expect: 'No audio feed, and no audio alerts, are normal for them.',
    doNot: 'Do not ask them to turn the microphone on.',
  },
  camera_alternative_id: {
    label: 'Different way to check identity',
    detail: () => 'Identity is checked another way.',
    expect: 'The identity card may show a method other than the camera.',
    doNot: 'Do not ask them to repeat the camera identity check.',
  },
  assistive_tech: {
    label: 'Assistive technology',
    detail: (p) => `Allowed: ${(p.software || []).join(', ')}.`,
    expect:
      'That software may show up in the device information and may change how the screen looks.',
    doNot:
      'Do not treat the listed software, or unusual keyboard or screen behaviour from it, as a concern.',
  },
  vm_exception: {
    label: 'Virtual machine allowed',
    detail: () => 'A virtual machine or similar setup is allowed.',
    expect: 'A virtual-machine indicator is expected.',
    doNot: 'Do not raise a virtual-machine alert as a concern.',
  },
  low_bandwidth_forced: {
    label: 'Low-bandwidth mode',
    detail: () => 'Their video is sent at low quality on purpose.',
    expect: 'Blurry or slow video and a quiet second camera are normal.',
    doNot: 'Do not ask them to improve their connection because of picture quality alone.',
  },
  alternative_route: {
    label: 'Another way to sit the exam',
    detail: () => 'An agreed alternative route applies.',
    expect: 'Ask your supervisor what the route involves.',
    doNot: 'Do not apply the usual rules for the camera or room without asking.',
  },
  language: {
    label: 'Language',
    detail: (p) => (p.locale === 'sw' ? 'Kiswahili' : 'English'),
    expect: 'Their screens and messages may be in this language.',
    doNot: 'Do not assume they did not understand a message that was sent in English.',
  },
};

export default defineService(
  {
    code: 'PRO-G3-DSK-271',
    key: 'g3DskArrangementsGuide',
    name: 'Arrangements in Plain Words',
    status: 'ui_untested',
    limitations:
      'Covers the nine kinds of arrangement the system knows. The wording is written here. A kind this guide does not know is listed as "unknown arrangement" with a prompt to ask a supervisor. The private reason is never returned.',
  },
  (ctx) => ({
    async explain(p, sessionId) {
      need(ctx, p, 'live.board.view');
      const s = await oneScoped(ctx, p, sessionId);
      const now = ctx.clock.now();
      const list = await rows(
        ctx,
        `SELECT kind, params, valid_from, valid_to FROM proctoring_accommodations
         WHERE student_ref=$1 AND institution_id=$2 AND status='approved' AND (exam_id IS NULL OR exam_id=$3) ORDER BY kind`,
        [s.student_ref, p.inst, s.exam_id],
      );
      const live = list.filter(
        (a) => (!a.valid_from || ms(a.valid_from) <= now) && (!a.valid_to || ms(a.valid_to) >= now),
      );
      const items = live.map((a) => {
        const g = GUIDE[a.kind];
        const params = asJson(a.params, {});
        if (!g) {
          return {
            kind: a.kind,
            label: 'An arrangement this guide does not know',
            detail: 'Ask your supervisor what it means for this exam.',
            expect: null,
            doNot: null,
            known: false,
          };
        }
        return {
          kind: a.kind,
          label: g.label,
          detail: g.detail(params),
          expect: g.expect,
          doNot: g.doNot,
          known: true,
        };
      });
      return {
        sessionId,
        studentRef: s.student_ref,
        count: items.length,
        items,
        extraMinutesOnClock: Number(s.extra_minutes || 0),
        reminder:
          'You see what to expect, not why. The reason is private to the candidate and the examinations office.',
      };
    },
  }),
);
