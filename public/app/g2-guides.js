// Batch G2: practice and guides. FE-CAN-168, 169 and 171 to 175.
// A practice exam in Kiswahili with extra-time simulation, an equipment guide, a framing tool, desk examples, the first-sign-in tour and FAQ search.
import { h, route, api, navigate, fmt, mount, local, svg, debounce } from './g1-core.js';
import { icon } from './g1-icons.js';
import {
  button,
  banner,
  card,
  chip,
  toast,
  announce,
  progress,
  confirmDialog,
  countdown,
} from './g1-ui.js';
import {
  G2,
  candidatePrefs,
  loadCandidatePrefs,
  saveCandidatePrefs,
  withLoading,
  sectionCard,
  openStream,
  stopStream,
  mediaProblem,
  mediaSupported,
  meter,
  minutesWords,
  clockText,
  bilingual,
} from './g2-kit.js';

const heading = (eyebrow, title, lede) =>
  h(
    'header',
    { class: 'page-head' },
    h(
      'div',
      {},
      h('p', { class: 'eyebrow' }, eyebrow),
      h('h1', { id: 'g1-page-title', class: 'display focus-target', tabindex: '-1' }, title),
      lede ? h('p', { class: 'lede' }, lede) : null,
    ),
  );
const wrap = (...kids) => h('div', { class: 'stack stack-5' }, ...kids);

/* ───────────── FE-CAN-168, 169: practice exam with Kiswahili and extra time ───────────── */
const QUESTIONS = [
  {
    id: 1,
    answer: 1,
    en: {
      text: 'A shop buys an item for 800 and sells it for 1,000. What is the profit as a percentage of the cost price?',
      options: ['20%', '25%', '80%', '12.5%'],
      why: 'Profit is 200. 200 ÷ 800 = 25%.',
    },
    sw: {
      text: 'Duka linanunua bidhaa kwa 800 na kuiuza kwa 1,000. Faida ni asilimia ngapi ya bei ya kununulia?',
      options: ['20%', '25%', '80%', '12.5%'],
      why: 'Faida ni 200. 200 ÷ 800 = 25%.',
    },
  },
  {
    id: 2,
    answer: 1,
    en: {
      text: 'Which of these is a current asset?',
      options: [
        'A delivery van',
        'Cash at bank',
        'A loan to be paid in five years',
        'Shop fittings',
      ],
      why: 'Cash is held to be used within the year, so it is current.',
    },
    sw: {
      text: 'Ni ipi kati ya hizi ni mali ya sasa?',
      options: [
        'Gari la kusambaza',
        'Pesa benki',
        'Mkopo utakaolipwa baada ya miaka mitano',
        'Vifaa vya duka',
      ],
      why: 'Pesa taslimu hutumika ndani ya mwaka, kwa hivyo ni mali ya sasa.',
    },
  },
  {
    id: 3,
    answer: 2,
    en: {
      text: 'In the exam, what should you do first if your connection drops?',
      options: [
        'Close the page and reopen it later',
        'Restart the computer',
        'Stay on the page and let it reconnect',
        'Message a friend',
      ],
      why: 'The exam reconnects by itself and keeps your answers.',
    },
    sw: {
      text: 'Katika mtihani, unapaswa kufanya nini kwanza ikiwa muunganisho wako utakatika?',
      options: [
        'Funga ukurasa na ufungue tena baadaye',
        'Anzisha upya kompyuta',
        'Baki kwenye ukurasa na uuache uunganishwe tena',
        'Mtumie rafiki ujumbe',
      ],
      why: 'Mtihani huunganishwa tena wenyewe na kuweka majibu yako.',
    },
  },
  {
    id: 4,
    answer: 1,
    en: {
      text: 'If revenue is 5,000 and costs are 3,800, what is the net result?',
      options: ['A loss of 1,200', 'A profit of 1,200', 'A profit of 8,800', 'A loss of 8,800'],
      why: '5,000 − 3,800 = 1,200 profit.',
    },
    sw: {
      text: 'Ikiwa mapato ni 5,000 na gharama ni 3,800, matokeo halisi ni yapi?',
      options: ['Hasara ya 1,200', 'Faida ya 1,200', 'Faida ya 8,800', 'Hasara ya 8,800'],
      why: '5,000 − 3,800 = faida ya 1,200.',
    },
  },
  {
    id: 5,
    answer: 1,
    en: {
      text: 'Which button do you press if something goes wrong during an exam?',
      options: ['“Submit”', '“I have a problem”', '“Next”', 'None. Wait.'],
      why: 'It tells staff, who can help and protect your time.',
    },
    sw: {
      text: 'Ni kitufe gani unabonyeza ikiwa kitu kitaenda vibaya wakati wa mtihani?',
      options: ['“Wasilisha”', '“Nina tatizo”', '“Endelea”', 'Hakuna. Subiri.'],
      why: 'Kinawaarifu wafanyakazi, wanaoweza kusaidia na kulinda muda wako.',
    },
  },
];
const BASE_SECONDS = 5 * 60;
const EXTRA = [
  [0, 'No extra time'],
  [25, '25% more'],
  [50, '50% more'],
  [100, 'Double time'],
];
const PKEY = 'g2.candidate.practice';
const T = {
  en: {
    start: 'Start practice',
    cont: 'Continue practice',
    again: 'Start again',
    next: 'Next',
    back: 'Back',
    flag: 'Flag for later',
    unflag: 'Remove flag',
    review: 'Review and finish',
    finish: 'Finish practice',
    right: 'Right',
    wrong: 'Not right',
    none: 'Not answered',
    timeLeft: 'Time left',
  },
  sw: {
    start: 'Anza mazoezi',
    cont: 'Endelea na mazoezi',
    again: 'Anza upya',
    next: 'Mbele',
    back: 'Nyuma',
    flag: 'Weka alama',
    unflag: 'Ondoa alama',
    review: 'Hakiki na maliza',
    finish: 'Maliza mazoezi',
    right: 'Sahihi',
    wrong: 'Si sahihi',
    none: 'Haijajibiwa',
    timeLeft: 'Muda uliobaki',
  },
};

route('/candidate/practice', {
  title: 'Practice exam',
  roles: ['candidate'],
  code: 'FE-CAN-167',
  replaces: true,
  nav: { group: 'Prepare', label: 'Practice exam', icon: 'edit', order: 24 },
  render(ctx) {
    const root = h('div', { class: 'stack stack-5' });
    let timer = null;
    loadCandidatePrefs({ signal: ctx.signal }).catch(() => {});
    const fresh = () => ({
      at: Date.now(),
      answers: {},
      flags: {},
      current: 0,
      done: false,
      extra: local.get(PKEY, {})?.extra ?? 0,
      lang: candidatePrefs.get('lang'),
    });
    let st = (() => {
      const s = local.get(PKEY, null);
      return s && s.at && Date.now() - s.at < 3 * 3600e3 ? s : null;
    })();
    const save = () => local.set(PKEY, st);
    const lang = () => (st?.lang === 'sw' ? 'sw' : 'en');
    const t = (k) => T[lang()][k];
    const limit = () => Math.round(BASE_SECONDS * (1 + (st.extra || 0) / 100));
    const left = () => Math.max(0, limit() - Math.floor((Date.now() - st.at) / 1000));
    ctx.onCleanup?.(() => clearInterval(timer));

    const picker = () => {
      const l = st?.lang || candidatePrefs.get('lang');
      return h(
        'div',
        { class: 'cluster wrap' },
        h(
          'div',
          { class: 'seg', role: 'group', 'aria-label': 'Language' },
          [
            ['en', 'English'],
            ['sw', 'Kiswahili'],
          ].map(([v, label]) =>
            h(
              'button',
              {
                type: 'button',
                class: `seg-btn ${l === v ? 'is-on' : ''}`,
                'aria-pressed': String(l === v),
                lang: v,
                onClick: () => {
                  st = st || fresh();
                  st.lang = v;
                  save();
                  st.done ? finish() : st.started ? run() : intro();
                },
              },
              label,
            ),
          ),
        ),
        h(
          'label',
          { class: 'field-label inline' },
          'Extra time',
          h(
            'select',
            {
              class: 'select',
              'aria-label': 'Extra time simulation',
              onChange: (e) => {
                st = st || fresh();
                st.extra = Number(e.target.value);
                save();
                intro();
              },
            },
            EXTRA.map(([v, label]) =>
              h('option', { value: v, selected: (st?.extra || 0) === v }, label),
            ),
          ),
        ),
      );
    };

    const intro = () => {
      clearInterval(timer);
      st = st || fresh();
      mount(
        root,
        heading(
          'Prepare',
          lang() === 'sw' ? 'Mtihani wa mazoezi' : 'Practice exam',
          lang() === 'sw'
            ? 'Maswali matano ya mfano katika muundo halisi wa mtihani. Hakuna kinachorekodiwa wala kupewa alama.'
            : 'Five sample questions in the real exam layout. Nothing is recorded or marked for credit.',
        ),
        picker(),
        banner({
          kind: 'info',
          title: 'Extra-time simulation',
          body: `With your setting the practice lasts ${minutesWords(limit() / 60)}. In a real exam your arranged extra time is added the same way and the end time is shown on the time panel.`,
          live: false,
        }),
        h(
          'div',
          { class: 'cluster' },
          button({
            label: st.started && !st.done ? t('cont') : t('start'),
            variant: 'primary',
            onClick: () => {
              if (st.done) {
                st = { ...fresh(), lang: st.lang, extra: st.extra };
              }
              st.started = true;
              if (!st.startedAt) st.at = Date.now();
              save();
              run();
            },
          }),
          st.started && !st.done
            ? button({
                label: t('again'),
                onClick: () => {
                  st = { ...fresh(), lang: st.lang, extra: st.extra };
                  st.started = true;
                  save();
                  run();
                },
              })
            : null,
        ),
      );
    };

    const run = () => {
      const clock = h('span', { class: 'practice-clock', role: 'timer' }, '');
      const body = h('div', { class: 'stack stack-4' });
      const nav = h('div', { class: 'practice-nav', role: 'group', 'aria-label': 'Questions' });
      const paintClock = () => {
        const r = left();
        clock.textContent = clockText(r * 1000);
        clock.dataset.low = String(r < 60);
        if (r === 0) finish();
      };
      const paintNav = () =>
        mount(
          nav,
          QUESTIONS.map((q, i) =>
            h(
              'button',
              {
                type: 'button',
                class: `practice-dot ${i === st.current ? 'is-current' : ''}`,
                'data-state': st.flags[q.id]
                  ? 'flag'
                  : st.answers[q.id] !== undefined
                    ? 'done'
                    : 'todo',
                'aria-label': `Question ${q.id}${st.answers[q.id] !== undefined ? ', answered' : ''}${st.flags[q.id] ? ', flagged' : ''}`,
                'aria-current': i === st.current ? 'step' : 'false',
                onClick: () => {
                  st.current = i;
                  save();
                  paintQ();
                },
              },
              String(q.id),
            ),
          ),
        );
      const paintQ = () => {
        const q = QUESTIONS[st.current];
        const c = q[lang()];
        paintNav();
        mount(
          body,
          card({
            title: `${lang() === 'sw' ? 'Swali' : 'Question'} ${q.id} / ${QUESTIONS.length}`,
            actions: [
              button({
                label: st.flags[q.id] ? t('unflag') : t('flag'),
                icon: 'flag',
                size: 'sm',
                onClick: () => {
                  st.flags[q.id] = !st.flags[q.id];
                  save();
                  paintQ();
                },
              }),
            ],
            body: h(
              'fieldset',
              { class: 'stack stack-3 practice-q', lang: lang() },
              h('legend', {}, c.text),
              c.options.map((o, i) => {
                const id = `pq-${q.id}-${i}`;
                return h(
                  'label',
                  { class: 'practice-option', for: id },
                  h('input', {
                    type: 'radio',
                    'aria-label': o,
                    name: `q${q.id}`,
                    id,
                    checked: st.answers[q.id] === i,
                    onChange: () => {
                      st.answers[q.id] = i;
                      save();
                      paintNav();
                    },
                  }),
                  h('span', {}, o),
                );
              }),
            ),
            footer: h(
              'div',
              { class: 'cluster between' },
              button({
                label: t('back'),
                icon: 'arrow-left',
                disabled: st.current === 0,
                onClick: () => {
                  st.current -= 1;
                  save();
                  paintQ();
                },
              }),
              st.current < QUESTIONS.length - 1
                ? button({
                    label: t('next'),
                    iconRight: 'arrow-right',
                    variant: 'primary',
                    onClick: () => {
                      st.current += 1;
                      save();
                      paintQ();
                    },
                  })
                : button({ label: t('review'), variant: 'primary', onClick: review }),
            ),
          }),
        );
      };
      mount(
        root,
        heading('Prepare', lang() === 'sw' ? 'Mtihani wa mazoezi' : 'Practice exam', null),
        h('div', { class: 'cluster between' }, h('span', { class: 'muted' }, t('timeLeft')), clock),
        nav,
        body,
      );
      paintClock();
      paintQ();
      clearInterval(timer);
      timer = setInterval(paintClock, 1000);
    };

    const review = () => {
      const un = QUESTIONS.filter((q) => st.answers[q.id] === undefined);
      const fl = QUESTIONS.filter((q) => st.flags[q.id]);
      mount(
        root,
        heading(
          'Prepare',
          lang() === 'sw' ? 'Hakiki majibu yako' : 'Review your answers',
          lang() === 'sw'
            ? 'Angalia ambayo hayajajibiwa au yenye alama.'
            : 'Check anything unanswered or flagged before you finish.',
        ),
        h(
          'dl',
          { class: 'kv kv-4' },
          h('dt', {}, lang() === 'sw' ? 'Yaliyojibiwa' : 'Answered'),
          h('dd', {}, String(QUESTIONS.length - un.length)),
          h('dt', {}, lang() === 'sw' ? 'Hayajajibiwa' : 'Not answered'),
          h('dd', {}, String(un.length)),
          h('dt', {}, lang() === 'sw' ? 'Yenye alama' : 'Flagged'),
          h('dd', {}, String(fl.length)),
        ),
        card({
          body: h(
            'ul',
            { class: 'stack stack-2' },
            QUESTIONS.map((q, i) =>
              h(
                'li',
                { class: 'cluster between' },
                h('span', {}, `${lang() === 'sw' ? 'Swali' : 'Question'} ${q.id}`),
                h(
                  'span',
                  { class: 'cluster' },
                  st.flags[q.id] ? chip('warn', 'Flag') : null,
                  st.answers[q.id] === undefined ? chip('bad', t('none')) : chip('ok', 'OK'),
                  button({
                    label: lang() === 'sw' ? 'Nenda' : 'Go to',
                    size: 'sm',
                    onClick: () => {
                      st.current = i;
                      save();
                      run();
                    },
                  }),
                ),
              ),
            ),
          ),
        }),
        h(
          'div',
          { class: 'cluster' },
          button({ label: t('back'), onClick: run }),
          button({
            label: t('finish'),
            variant: 'primary',
            onClick: async () => {
              if (
                !un.length ||
                (await confirmDialog({
                  title:
                    lang() === 'sw'
                      ? 'Maliza bila kujibu yote?'
                      : 'Finish with unanswered questions?',
                  consequence:
                    lang() === 'sw' ? 'Haya hayatapata alama.' : 'These would get no marks.',
                  confirmLabel: t('finish'),
                }))
              )
                finish();
            },
          }),
        ),
      );
    };

    const finish = () => {
      clearInterval(timer);
      st.done = true;
      st.started = true;
      save();
      const right = QUESTIONS.filter((q) => st.answers[q.id] === q.answer).length;
      mount(
        root,
        heading(
          'Prepare',
          lang() === 'sw' ? 'Mazoezi yamekwisha' : 'Practice finished',
          lang() === 'sw'
            ? 'Haya yalikuwa mazoezi tu. Hakuna kilichorekodiwa.'
            : 'This was only practice. Nothing was recorded.',
        ),
        card({
          title: lang() === 'sw' ? 'Matokeo yako' : 'Your result',
          body: progress({
            value: right,
            max: QUESTIONS.length,
            label: `${right} / ${QUESTIONS.length}`,
            tone: right >= 4 ? 'ok' : 'info',
          }),
        }),
        QUESTIONS.map((q) => {
          const c = q[lang()];
          const ok = st.answers[q.id] === q.answer;
          return card({
            title: `${lang() === 'sw' ? 'Swali' : 'Question'} ${q.id}`,
            actions: [
              chip(
                ok ? 'ok' : 'bad',
                ok ? t('right') : st.answers[q.id] === undefined ? t('none') : t('wrong'),
              ),
            ],
            body: h(
              'div',
              { class: 'stack stack-2', lang: lang() },
              h('p', {}, c.text),
              h(
                'p',
                {},
                h('strong', {}, lang() === 'sw' ? 'Jibu: ' : 'Answer: '),
                c.options[q.answer],
              ),
              h('p', { class: 'muted' }, c.why),
            ),
          });
        }),
        h(
          'div',
          { class: 'cluster' },
          button({
            label: lang() === 'sw' ? 'Fanya tena' : 'Practise again',
            variant: 'primary',
            onClick: () => {
              st = { ...fresh(), lang: st.lang, extra: st.extra, started: true };
              save();
              run();
            },
          }),
          h('a', { class: 'btn btn-secondary', href: '#/candidate/checklist' }, 'Checklist'),
        ),
      );
    };

    if (st?.done) finish();
    else if (st?.started) run();
    else intro();
    return root;
  },
});

/* ───────────── FE-CAN-171: equipment guide ───────────── */
const NEEDS = [
  {
    id: 'computer',
    title: 'A laptop or desktop computer',
    why: 'Phones and tablets cannot run the exam. A computer from the last six or seven years is usually fine.',
    alt: 'No computer? Ask the examinations office about a supervised venue with computers.',
  },
  {
    id: 'camera',
    title: 'A camera that shows your face',
    why: 'Most laptops have one built in. A cheap USB webcam works too.',
    alt: 'Camera broken? A phone can stand in only if the exam says so. Ask first.',
  },
  {
    id: 'mic',
    title: 'A microphone',
    why: 'The one built into the laptop is enough. A headset is not needed unless the exam says so.',
    alt: null,
  },
  {
    id: 'internet',
    title: 'Steady internet',
    why: 'Uploading needs a steady link more than a fast one. A cable or sitting near the router helps most.',
    alt: 'Using phone data? Turn the phone into a hotspot, keep it plugged in, and run the connection test first.',
  },
  {
    id: 'power',
    title: 'Power',
    why: 'Plug the computer in. If power cuts are common, a charged power bank for the phone camera is a good idea.',
    alt: 'Tell the examinations office if power is unreliable where you live.',
  },
  {
    id: 'light',
    title: 'Light in front of you',
    why: 'A desk lamp pointing at the wall in front of you works as well as a window.',
    alt: null,
  },
  {
    id: 'phone-stand',
    title: 'Something to hold the phone steady',
    why: 'If a second camera is needed: a stack of books, a mug, or a small tripod. It only needs to stay still.',
    alt: 'No stand? Lean the phone against books and check the framing tool.',
  },
  {
    id: 'quiet',
    title: 'A quiet place on your own',
    why: 'A closed door, and people told not to come in.',
    alt: 'No quiet room? Ask about a supervised venue.',
  },
];

route('/candidate/equipment-guide', {
  title: 'Equipment guide',
  roles: ['candidate'],
  code: 'FE-CAN-171',
  nav: { group: 'Prepare', label: 'Equipment guide', icon: 'tool', order: 29 },
  render() {
    const KEY = 'g2.equipment.have';
    let have = new Set(local.get(KEY, []));
    const out = h('div', { class: 'stack stack-3' });
    const draw = () => {
      const missing = NEEDS.filter((n) => !have.has(n.id));
      mount(
        out,
        missing.length
          ? banner({
              kind: 'info',
              title: `${missing.length} thing${missing.length === 1 ? '' : 's'} to sort out`,
              body: 'Start from the top. Most of these cost nothing.',
              live: false,
            })
          : banner({
              kind: 'ok',
              title: 'You have everything',
              body: 'Run the equipment check to be sure.',
              actions: [
                h(
                  'a',
                  { class: 'btn btn-primary btn-sm', href: '#/candidate/device-check' },
                  'Device check',
                ),
              ],
            }),
        NEEDS.map((n) => {
          const input = h('input', {
            type: 'checkbox',
            id: `eq-${n.id}`,
            checked: have.has(n.id),
            onChange: () => {
              if (input.checked) have.add(n.id);
              else have.delete(n.id);
              local.set(KEY, [...have]);
              draw();
            },
          });
          return h(
            'div',
            { class: `card card-pad stack stack-2 ${have.has(n.id) ? 'is-have' : ''}` },
            h('label', { class: 'check-row', for: `eq-${n.id}` }, input, h('strong', {}, n.title)),
            h('p', {}, n.why),
            !have.has(n.id) && n.alt
              ? h('p', { class: 'small' }, h('strong', {}, 'If you do not have it: '), n.alt)
              : null,
          );
        }),
      );
    };
    draw();
    return wrap(
      heading(
        'Prepare',
        'What you need, and cheaper ways to get it',
        'Tick what you already have. Nothing here needs to be expensive.',
      ),
      out,
    );
  },
});

/* ───────────── FE-CAN-172: lighting and framing preview ───────────── */
route('/candidate/framing-tool', {
  title: 'Lighting and framing',
  roles: ['candidate'],
  code: 'FE-CAN-172',
  nav: { group: 'Prepare', label: 'Framing tool', icon: 'camera', order: 30 },
  render(ctx) {
    const host = h('div', { class: 'stack stack-5' });
    let stream = null;
    let timer = null;
    const video = h('video', {
      class: 'g2-cam-video',
      autoplay: true,
      muted: true,
      playsinline: true,
      'aria-label': 'Your camera preview. It stays on your computer.',
    });
    const guide = h('div', { class: 'cam-outline cam-oval', 'aria-hidden': 'true' });
    const frame = h('div', { class: 'g2-cam-frame cam-guided' }, video, guide);
    const tips = h('ul', { class: 'check-list', role: 'status', 'aria-live': 'polite' });
    const canvas = document.createElement('canvas');
    function analyse() {
      const w = video.videoWidth;
      const hh = video.videoHeight;
      if (!w) return;
      canvas.width = 80;
      canvas.height = Math.max(1, Math.round((hh / w) * 80));
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(video, 0, 0, canvas.width, canvas.height);
      const px = g.getImageData(0, 0, canvas.width, canvas.height).data;
      const W = canvas.width;
      const H = canvas.height;
      const lum = (x, y) => {
        const i = (y * W + x) * 4;
        return 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      };
      const avg = (x0, y0, x1, y1) => {
        let s = 0;
        let n = 0;
        for (let y = y0; y < y1; y += 1)
          for (let x = x0; x < x1; x += 1) {
            s += lum(x, y);
            n += 1;
          }
        return n ? s / n : 0;
      };
      const centre = avg(
        Math.floor(W * 0.3),
        Math.floor(H * 0.2),
        Math.floor(W * 0.7),
        Math.floor(H * 0.8),
      );
      const top = avg(0, 0, W, Math.floor(H * 0.2));
      const left = avg(0, 0, Math.floor(W * 0.2), H);
      const right = avg(Math.floor(W * 0.8), 0, W, H);
      const all = avg(0, 0, W, H);
      const rows = [];
      const add = (ok, good, bad) =>
        rows.push(
          h(
            'li',
            { class: ok ? 'ok-text' : 'warn-text' },
            icon(ok ? 'check-circle' : 'alert-triangle', { size: 16 }),
            ' ',
            ok ? good : bad,
          ),
        );
      add(all >= 70, 'There is enough light.', 'It is too dark. Put a lamp in front of you.');
      add(all <= 205, 'It is not too bright.', 'It is too bright. Move away from direct light.');
      add(
        !(top - centre > 45),
        'The light is not behind your head.',
        'The light is behind you. Turn so a window or lamp is in front of you.',
      );
      add(
        Math.abs(left - right) < 40,
        'The light is even on both sides.',
        left > right
          ? 'More light on the left. Move the lamp towards the middle.'
          : 'More light on the right. Move the lamp towards the middle.',
      );
      mount(tips, rows);
    }
    const start = button({
      label: 'Turn on camera',
      variant: 'primary',
      icon: 'video',
      onClick: async () => {
        try {
          stream = await openStream({ video: true, audio: false });
          video.srcObject = stream;
          await video.play().catch(() => {});
          start.hidden = true;
          timer = setInterval(analyse, 700);
        } catch (e) {
          const p = mediaProblem(e);
          mount(tips, banner({ kind: 'warn', title: p.title, body: p.advice }));
        }
      },
    });
    mount(
      host,
      mediaSupported()
        ? h(
            'div',
            { class: 'scan-layout' },
            h('div', { class: 'stack stack-3' }, frame, start),
            sectionCard(
              'What to change',
              tips,
              h(
                'ul',
                { class: 'bullets small' },
                h('li', {}, 'Keep your head inside the oval.'),
                h('li', {}, 'Your eyes should be about a third of the way down the picture.'),
                h('li', {}, 'Nothing is recorded or sent here.'),
              ),
            ),
          )
        : banner({
            kind: 'bad',
            title: 'This browser cannot use a camera',
            body: 'Use Chrome, Edge or Firefox on a computer.',
          }),
    );
    ctx.onCleanup?.(() => {
      clearInterval(timer);
      stopStream(stream);
    });
    return wrap(
      heading(
        'Prepare',
        'Check your lighting and framing',
        'See what the invigilator will see, and fix it before the exam.',
      ),
      host,
    );
  },
});

/* ───────────── FE-CAN-173: desk and room examples, drawn ───────────── */
const deskDiagram = (good) =>
  svg(
    'svg',
    {
      class: 'diagram',
      viewBox: '0 0 240 160',
      role: 'img',
      'aria-label': good
        ? 'A tidy desk with a laptop, a phone on a stand and a lamp'
        : 'A cluttered desk with papers, a second phone and a screen',
    },
    svg('rect', { x: 8, y: 8, width: 224, height: 144, rx: 8, class: 'dg-desk' }),
    svg('rect', { x: 70, y: 70, width: 100, height: 60, rx: 4, class: 'dg-laptop' }),
    svg('rect', { x: 78, y: 40, width: 84, height: 30, rx: 3, class: 'dg-screen' }),
    good
      ? [
          svg('circle', { cx: 200, cy: 40, r: 12, class: 'dg-lamp' }),
          svg('rect', { x: 24, y: 52, width: 22, height: 40, rx: 3, class: 'dg-phone' }),
          svg('text', { x: 35, y: 108, 'text-anchor': 'middle', class: 'dg-text' }, 'phone'),
        ]
      : [
          svg('rect', { x: 20, y: 20, width: 36, height: 28, class: 'dg-paper' }),
          svg('rect', { x: 26, y: 56, width: 36, height: 28, class: 'dg-paper' }),
          svg('rect', { x: 180, y: 24, width: 40, height: 56, rx: 3, class: 'dg-extra' }),
          svg('rect', { x: 190, y: 100, width: 20, height: 36, rx: 3, class: 'dg-phone' }),
          svg('text', { x: 200, y: 92, 'text-anchor': 'middle', class: 'dg-text' }, 'other screen'),
        ],
  );

route('/candidate/setup-guide', {
  title: 'Set up your desk',
  roles: ['candidate'],
  code: 'FE-CAN-173',
  nav: { group: 'Prepare', label: 'Desk and room', icon: 'home', order: 31 },
  render() {
    const pair = (good, title, items) =>
      card({
        class: good ? 'card-good' : 'card-avoid',
        title: h('span', {}, icon(good ? 'check-circle' : 'x', { size: 18 }), ' ', title),
        body: h(
          'div',
          { class: 'stack stack-3' },
          deskDiagram(good),
          h(
            'ul',
            { class: 'bullets' },
            items.map((i) => h('li', {}, i)),
          ),
        ),
      });
    return wrap(
      heading(
        'Prepare',
        'A desk and a room that work',
        'Pictures of what is expected, and what to avoid.',
      ),
      h(
        'div',
        { class: 'grid grid-2' },
        pair(true, 'Good', [
          'Only the laptop, a lamp and what the exam allows.',
          'Phone, if needed, on a stand showing your desk and hands.',
          'Light in front of you, door closed.',
        ]),
        pair(false, 'Avoid', [
          'Papers, books and notes that are not allowed.',
          'A second screen switched on near you.',
          'A phone lying on the desk that you could use.',
        ]),
      ),
      sectionCard(
        'The room',
        h(
          'ul',
          { class: 'bullets' },
          h('li', {}, 'Sit alone. Tell people in the house not to come in.'),
          h('li', {}, 'Switch off radios and televisions.'),
          h('li', {}, 'Sit with a plain wall or curtain behind you if you can.'),
          h(
            'li',
            {},
            'If you cannot find a quiet place, ask about a supervised venue before the exam.',
          ),
        ),
      ),
      h(
        'div',
        { class: 'cluster' },
        h('a', { class: 'btn btn-primary', href: '#/candidate/framing-tool' }, 'Check my framing'),
        h('a', { class: 'btn btn-secondary', href: '#/candidate/checklist' }, 'Exam-day checklist'),
      ),
    );
  },
});

/* ───────────── FE-CAN-174: first-sign-in tour ───────────── */
const TOUR = [
  {
    title: 'Home',
    text: 'Home shows each exam with a ring that fills as you get ready, and the one thing to do next.',
    link: '/candidate',
    label: 'Open Home',
  },
  {
    title: 'Getting ready',
    text: 'Each exam has a short list: instructions, what is recorded, identity, equipment, connection, and the waiting room. You can leave and come back.',
    link: '/candidate',
    label: 'See an exam',
  },
  {
    title: 'Practice',
    text: 'The practice exam looks like the real one, in English or Kiswahili, with extra time if you need it. Nothing is recorded.',
    link: '/candidate/practice',
    label: 'Try it',
  },
  {
    title: 'In the exam',
    text: 'A question list shows what is answered or flagged. Your answers save as you type, even if the internet drops. “I have a problem” is always there.',
    link: '/candidate/help',
    label: 'See the help page',
  },
  {
    title: 'Your rights',
    text: 'You can see who looked at your recordings, ask for your data, explain a concern and appeal a finding. Software never decides on its own.',
    link: '/candidate/privacy',
    label: 'Open My privacy',
  },
  {
    title: 'Looking after you',
    text: 'Name a trusted person for emergencies, choose how we contact you, and turn on large print or Kiswahili at any time.',
    link: '/candidate/contact-preferences',
    label: 'Open settings',
  },
];

route('/candidate/tour', {
  title: 'Tour',
  roles: ['candidate'],
  code: 'FE-CAN-174',
  nav: { group: 'Support', label: 'Take the tour', icon: 'map-pin', order: 16 },
  render(ctx) {
    const host = h('div', { class: 'stack stack-5' });
    let step = 0;
    loadCandidatePrefs({ signal: ctx.signal })
      .then(() => {
        step = Math.min(TOUR.length - 1, Number(candidatePrefs.get('tourStep')) || 0);
        draw();
      })
      .catch(() => draw());
    function draw() {
      const s = TOUR[step];
      mount(
        host,
        progress({
          value: step + 1,
          max: TOUR.length,
          label: `Step ${step + 1} of ${TOUR.length}`,
          thin: true,
        }),
        card({
          title: `${step + 1}. ${s.title}`,
          body: h(
            'div',
            { class: 'stack stack-3' },
            h('p', { class: 'tour-text' }, s.text),
            h('a', { class: 'btn btn-secondary', href: `#${s.link}` }, s.label),
          ),
          footer: h(
            'div',
            { class: 'cluster between' },
            button({
              label: 'Back',
              icon: 'arrow-left',
              disabled: step === 0,
              onClick: () => go(step - 1),
            }),
            step < TOUR.length - 1
              ? button({
                  label: 'Next',
                  iconRight: 'arrow-right',
                  variant: 'primary',
                  onClick: () => go(step + 1),
                })
              : button({
                  label: 'Finish the tour',
                  icon: 'check',
                  variant: 'primary',
                  onClick: async () => {
                    try {
                      await api.post(`${G2}/tour`, { step, done: true });
                      candidatePrefs.set('tourDone', true);
                      toast('That is the tour.');
                      navigate('/candidate');
                    } catch (e) {
                      toast('Could not save, but you are done.', { kind: 'warn' });
                      navigate('/candidate');
                    }
                  },
                }),
          ),
        }),
        button({
          label: 'Skip the tour',
          variant: 'tertiary',
          onClick: async () => {
            try {
              await api.post(`${G2}/tour`, { step, done: true });
            } catch {
              /* skipping still works */
            }
            navigate('/candidate');
          },
        }),
      );
    }
    async function go(n) {
      step = n;
      draw();
      announce(`Step ${n + 1} of ${TOUR.length}: ${TOUR[n].title}`);
      api.post(`${G2}/tour`, { step: n, done: false }, { quiet: true }).catch(() => {});
    }
    draw();
    return wrap(
      heading('Welcome', 'A two-minute tour', 'Six things worth knowing before your first exam.'),
      host,
    );
  },
});

/* ───────────── FE-CAN-175: FAQ search ───────────── */
route('/candidate/faq', {
  title: 'Questions and answers',
  roles: ['candidate'],
  code: 'FE-CAN-175',
  nav: { group: 'Support', label: 'Questions and answers', icon: 'help', order: 17 },
  render(ctx) {
    const results = h('div', { class: 'stack stack-3', 'aria-live': 'polite' });
    let category = null;
    const q = h('input', {
      class: 'input',
      type: 'search',
      id: 'faq-q',
      placeholder: 'Search, for example “internet dropped”',
      autocomplete: 'off',
    });
    const cats = h('div', { class: 'seg seg-small', role: 'group', 'aria-label': 'Topic' });
    const CACHE = 'g2.faq.cache';
    const fetchFaq = async () => {
      const lang = candidatePrefs.get('lang');
      const r = await api.get(
        `${G2}/faq?q=${encodeURIComponent(q.value)}&lang=${lang}${category ? `&category=${category}` : ''}`,
        { quiet: true, signal: ctx.signal },
      );
      local.set(CACHE, r.items);
      return r;
    };
    async function search() {
      try {
        const r = await fetchFaq();
        drawItems(r.items, r.query);
      } catch {
        drawItems(local.get(CACHE, []), q.value, true);
      }
    }
    function drawItems(items, query, offline) {
      mount(
        results,
        offline
          ? banner({
              kind: 'info',
              title: 'You are offline',
              body: 'Showing the answers saved on this computer.',
              live: false,
            })
          : null,
        items.length
          ? items.map((f) =>
              h(
                'details',
                { class: 'card card-pad faq' },
                h(
                  'summary',
                  { class: 'strong' },
                  f.question,
                  f.translated ? h('span', { class: 'chip chip-info' }, 'Kiswahili') : null,
                ),
                h('p', { lang: f.translated ? 'sw' : 'en' }, f.answer),
                h('p', { class: 'small muted' }, fmt.words(f.category)),
              ),
            )
          : h(
              'p',
              { class: 'muted' },
              query ? 'No match. Try other words, or ask a person.' : 'Nothing here yet.',
            ),
        h(
          'div',
          { class: 'cluster' },
          h('a', { class: 'btn btn-secondary', href: '#/candidate/help' }, 'Ask a person'),
        ),
      );
    }
    const onInput = debounce(search, 250);
    q.addEventListener('input', onInput);
    api
      .get(`${G2}/faq/categories`, { quiet: true, signal: ctx.signal })
      .then((c) => {
        mount(
          cats,
          [[null, 'All'], ...c.items.map((x) => [x, fmt.words(x)])].map(([v, label]) =>
            h(
              'button',
              {
                type: 'button',
                class: `seg-btn ${category === v ? 'is-on' : ''}`,
                'aria-pressed': String(category === v),
                onClick: (e) => {
                  category = v;
                  cats.querySelectorAll('button').forEach((b) => {
                    b.classList.toggle('is-on', b === e.currentTarget);
                    b.setAttribute('aria-pressed', String(b === e.currentTarget));
                  });
                  search();
                },
              },
              label,
            ),
          ),
        );
      })
      .catch(() => {});
    withLoading(
      results,
      () => fetchFaq().catch(() => ({ items: local.get(CACHE, []), query: '', offline: true })),
      (r) => {
        queueMicrotask(() => drawItems(r.items, r.query, r.offline));
        return h('span', {});
      },
      { signal: ctx.signal },
    );
    return wrap(
      heading('Support', 'Questions and answers', 'Type what is wrong in your own words.'),
      h('label', { class: 'field-label', for: 'faq-q' }, 'Search', q),
      cats,
      results,
    );
  },
});

void bilingual;
void meter;
void countdown;
void chip;
void sectionCard;
