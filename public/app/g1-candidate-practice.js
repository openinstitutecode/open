// MEASUR Proctoring frontend, Batch G1: a practice exam for candidates. It uses the same layout as a real exam (question list,
// timer, flags, review screen) with sample questions, so nothing on exam day is new. It is entirely in the browser: no camera,
// no recording, no marks sent anywhere.
import { h, route, local, fmt } from './g1-core.js';
import { pageHead, card, chip, banner, button, progress, empty, stat, confirmDialog, toast } from './g1-ui.js';

const CAN = ['candidate'];
const KEY = 'g1.candidate.practice';
const QUESTIONS = [
  { id: 1, text: 'A shop buys an item for 800 and sells it for 1,000. What is the profit as a percentage of the cost price?', options: ['20%', '25%', '80%', '12.5%'], answer: 1, why: 'Profit is 200. 200 ÷ 800 = 25%.' },
  { id: 2, text: 'Which of these is a current asset?', options: ['A delivery van', 'Cash at bank', 'A loan to be paid in five years', 'Shop fittings'], answer: 1, why: 'Cash is held to be used within the year, so it is current.' },
  { id: 3, text: 'In the exam, what should you do first if your connection drops?', options: ['Close the page and reopen it later', 'Restart the computer', 'Stay on the page and let it reconnect', 'Message a friend'], answer: 2, why: 'The exam reconnects by itself, and your answers are kept.' },
  { id: 4, text: 'If revenue is 5,000 and costs are 3,800, what is the net result?', options: ['A loss of 1,200', 'A profit of 1,200', 'A profit of 8,800', 'A loss of 8,800'], answer: 1, why: '5,000 − 3,800 = 1,200 profit.' },
  { id: 5, text: 'Which button do you press if something goes wrong during an exam?', options: ['“Submit”', '“I have a problem”', '“Next”', 'None. Wait.'], answer: 1, why: 'It tells staff, who can help and protect your time.' },
];
const LIMIT = 5 * 60;

const fresh = () => ({ at: Date.now(), answers: {}, flags: {}, current: 0, done: false });
const load = () => { const s = local.get(KEY, null); return s && Date.now() - s.at < LIMIT * 1000 * 4 ? s : null; };

/* ───── FE-CAN-060 practice exam ───── */
route('/candidate/practice', {
  title: 'Practice exam', roles: CAN, code: 'FE-CAN-060',
  nav: { group: 'Prepare', label: 'Practice exam', icon: 'edit', order: 24 },
  render(ctx) {
    let st = load();
    const root = h('div', { class: 'stack stack-5' });
    const save = () => local.set(KEY, st);
    let timer = null;
    ctx.onCleanup(() => clearInterval(timer));

    const intro = () => {
      clearInterval(timer);
      root.replaceChildren(
        pageHead({ title: 'Practice exam', lede: 'Five sample questions in the real exam layout. Nothing is recorded or marked for credit.' }),
        banner({ kind: 'info', title: 'What you will practise', body: 'Moving between questions, flagging a question to come back to, the timer, and the review screen before you submit.' }),
        h('div', { class: 'row gap-2' }, button({ label: st && !st.done ? 'Continue practice' : 'Start practice', variant: 'primary', onClick: () => { if (!st || st.done) { st = fresh(); save(); } run(); } }),
          st && !st.done ? button({ label: 'Start again', variant: 'ghost', onClick: () => { st = fresh(); save(); run(); } }) : null));
    };

    const remaining = () => Math.max(0, LIMIT - Math.floor((Date.now() - st.at) / 1000));

    const run = () => {
      const clock = h('span', { class: 'practice-clock', role: 'timer' }, '');
      const body = h('div', { class: 'stack stack-4' });
      const nav = h('div', { class: 'practice-nav', role: 'group', 'aria-label': 'Questions' });
      const paintClock = () => {
        const r = remaining(); clock.textContent = `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`;
        clock.dataset.low = r < 60 ? 'true' : 'false';
        if (r === 0) finish();
      };
      const paintNav = () => nav.replaceChildren(...QUESTIONS.map((q, i) => {
        const b = h('button', { type: 'button', class: 'practice-dot', 'aria-label': `Question ${q.id}${st.answers[q.id] !== undefined ? ', answered' : ''}${st.flags[q.id] ? ', flagged' : ''}`, 'aria-current': i === st.current ? 'step' : 'false', onClick: () => { st.current = i; save(); paintQ(); } }, String(q.id));
        b.dataset.state = st.flags[q.id] ? 'flag' : st.answers[q.id] !== undefined ? 'done' : 'todo';
        return b;
      }));
      const paintQ = () => {
        const q = QUESTIONS[st.current];
        paintNav();
        body.replaceChildren(card({ title: `Question ${q.id} of ${QUESTIONS.length}`, actions: [button({ label: st.flags[q.id] ? 'Remove flag' : 'Flag for later', variant: 'ghost', onClick: () => { st.flags[q.id] = !st.flags[q.id]; save(); paintQ(); } })],
          body: h('fieldset', { class: 'stack stack-3 practice-q' }, h('legend', {}, q.text),
            q.options.map((o, i) => { const id = `pq-${q.id}-${i}`; return h('label', { class: 'practice-option', for: id }, h('input', { type: 'radio', 'aria-label': String(o), name: `q${q.id}`, id, checked: st.answers[q.id] === i, onChange: () => { st.answers[q.id] = i; save(); paintNav(); } }), h('span', {}, o)); })) }),
          h('div', { class: 'row-between' },
            button({ label: 'Back', variant: 'ghost', disabled: st.current === 0, onClick: () => { st.current -= 1; save(); paintQ(); } }),
            st.current < QUESTIONS.length - 1 ? button({ label: 'Next', variant: 'primary', onClick: () => { st.current += 1; save(); paintQ(); } }) : button({ label: 'Review and finish', variant: 'primary', onClick: review })));
      };
      root.replaceChildren(pageHead({ title: 'Practice exam', lede: 'Your answers save as you choose them.', actions: [clock] }), nav, body);
      paintClock(); paintQ();
      clearInterval(timer); timer = setInterval(paintClock, 1000);
    };

    const review = () => {
      const unanswered = QUESTIONS.filter((q) => st.answers[q.id] === undefined);
      const flagged = QUESTIONS.filter((q) => st.flags[q.id]);
      root.replaceChildren(pageHead({ title: 'Review your answers', lede: 'Check anything unanswered or flagged before you finish.' }),
        h('div', { class: 'grid grid-3' }, stat({ label: 'Answered', value: QUESTIONS.length - unanswered.length }), stat({ label: 'Not answered', value: unanswered.length, tone: unanswered.length ? 'warn' : 'ok' }), stat({ label: 'Flagged', value: flagged.length })),
        card({ body: h('ul', { class: 'stack stack-2' }, QUESTIONS.map((q, i) => h('li', { class: 'row-between' }, h('span', {}, `Question ${q.id}`),
          h('span', { class: 'row gap-2' }, st.flags[q.id] ? chip('warn', 'Flagged') : null, st.answers[q.id] === undefined ? chip('bad', 'Not answered') : chip('ok', 'Answered'), button({ label: 'Go to', variant: 'ghost', onClick: () => { st.current = i; save(); run(); } }))))) }),
        h('div', { class: 'row gap-2' }, button({ label: 'Keep going', variant: 'ghost', onClick: run }), button({ label: 'Finish practice', variant: 'primary', onClick: async () => { if (!unanswered.length || await confirmDialog({ title: 'Finish with unanswered questions?', consequence: `${unanswered.length} question${unanswered.length > 1 ? 's' : ''} will count as not answered.`, confirmLabel: 'Finish' })) finish(); } })));
    };

    const finish = () => {
      clearInterval(timer); st.done = true; save();
      const right = QUESTIONS.filter((q) => st.answers[q.id] === q.answer).length;
      root.replaceChildren(pageHead({ title: 'Practice finished', lede: 'This was only practice. Nothing was recorded.' }),
        card({ title: 'Your result', body: progress({ value: right, max: QUESTIONS.length, label: `${right} of ${QUESTIONS.length} right`, tone: right >= 4 ? 'ok' : 'info' }) }),
        ...QUESTIONS.map((q) => card({ title: `Question ${q.id}`, actions: [chip(st.answers[q.id] === q.answer ? 'ok' : 'bad', st.answers[q.id] === q.answer ? 'Right' : st.answers[q.id] === undefined ? 'Not answered' : 'Not right')],
          body: h('div', { class: 'stack stack-2' }, h('p', {}, q.text), h('p', {}, h('strong', {}, 'Answer: '), q.options[q.answer]), h('p', { class: 'muted' }, q.why)) })),
        h('div', { class: 'row gap-2' }, button({ label: 'Practise again', variant: 'primary', onClick: () => { st = fresh(); save(); run(); } }), button({ label: 'Back to the checklist', variant: 'ghost', onClick: () => { location.hash = '#/candidate/checklist'; } })));
    };

    if (st && st.done) finish(); else intro();
    return root;
  },
});
