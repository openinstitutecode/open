// MEASUR Proctoring frontend, Batch G1: practice scenarios for desk staff. Each one describes a moment from a live exam and asks what
// you would do first. The answer explains why. Scores stay on this device and are for your own learning.
import { h, route, local, fmt } from './g1-core.js';
import { pageHead, card, chip, banner, button, progress, stat, empty, confirmDialog } from './g1-ui.js';

const DESK = ['invigilator', 'supervisor'];
const KEY = 'g1.desk.training';

const SCENARIOS = [
  { id: 's1', title: 'Face out of view', text: 'A candidate’s face has been out of view for forty seconds. Their connection score is low and the picture is freezing.', options: ['Raise an incident at once', 'Send a calm reminder and check the connection', 'Pause the exam for everyone', 'Ignore it until it happens again'], right: 1, why: 'A frozen picture is most likely a connection problem. Ask first and look at the connection before anything formal.' },
  { id: 's2', title: 'Voices in the room', text: 'You hear two voices from a candidate’s room. One sounds like a child.', options: ['Ask what is happening and note the answer', 'End the session', 'Tell other staff the candidate is cheating', 'Turn the microphone off'], right: 0, why: 'There are many ordinary reasons. Ask, listen, and write down what you heard. Do not decide on sound alone.' },
  { id: 's3', title: 'Power cut in one area', text: 'Eleven candidates from the same town lose connection within a minute.', options: ['Open eleven incidents', 'Treat it as one event and raise an emergency or interruption', 'Wait ten minutes', 'Message each candidate separately first'], right: 1, why: 'A shared cause is one event. Record it once so time credit can be given fairly to everyone.' },
  { id: 's4', title: 'Admitting a late candidate', text: 'A candidate is in the waiting room, checks passed, and the exam started three minutes ago.', options: ['Refuse them', 'Admit them and note the late start so time is handled fairly', 'Admit them without a note', 'Ask them to come tomorrow'], right: 1, why: 'Check the exam rules, then admit them with a note so the record shows what happened.' },
  { id: 's5', title: 'A candidate asks about a question', text: 'A candidate messages: “Question 4 does not make sense. Can you explain it?”', options: ['Explain what the question means', 'Say you cannot help with content and note the question for the lecturer', 'Ignore the message', 'Tell the candidate the answer'], right: 1, why: 'Staff never help with content. Be kind, say so clearly, and pass the note on.' },
  { id: 's6', title: 'Something you are unsure about', text: 'A moment on the screen looks odd but you cannot tell what it is.', options: ['Decide on your own', 'Add a note and escalate to a supervisor', 'Close the alert as nothing', 'Message the candidate it was suspicious'], right: 1, why: 'If you are unsure, hand it up with a note. You never have to decide alone.' },
];

const read = () => local.get(KEY, { done: {} });

/* ───── FE-DSK-050 practice scenarios ───── */
route('/desk/training', {
  title: 'Practice scenarios', roles: DESK, code: 'FE-DSK-050',
  nav: { group: 'Live desk', label: 'Practice scenarios', icon: 'book', order: 16 },
  render() {
    let state = read();
    const root = h('div', { class: 'stack stack-5' });
    const draw = () => {
      state = read();
      const done = SCENARIOS.filter((s) => state.done[s.id] !== undefined);
      const right = done.filter((s) => state.done[s.id] === s.right).length;
      root.replaceChildren(
        pageHead({ title: 'Practice scenarios', lede: 'Six moments from a live exam. Choose what you would do first.', actions: [done.length ? button({ label: 'Start again', variant: 'ghost', onClick: async () => { if (await confirmDialog({ title: 'Clear your answers?', consequence: 'Your scenario answers on this device are cleared.', confirmLabel: 'Clear' })) { local.set(KEY, { done: {} }); draw(); } } }) : null] }),
        h('div', { class: 'grid grid-3' }, stat({ label: 'Tried', value: `${done.length} of ${SCENARIOS.length}` }), stat({ label: 'Right first time', value: right, tone: 'ok' }), stat({ label: 'Worth another look', value: done.length - right, tone: done.length - right ? 'warn' : 'ok' })),
        ...SCENARIOS.map((s) => scenarioCard(s)));
    };
    const scenarioCard = (s) => {
      const chosen = state.done[s.id];
      const answered = chosen !== undefined;
      return card({
        title: s.title, actions: [answered ? chip(chosen === s.right ? 'ok' : 'warn', chosen === s.right ? 'Right' : 'Think again') : chip('info', 'Not tried')],
        body: h('div', { class: 'stack stack-3' }, h('p', {}, s.text),
          h('div', { class: 'stack stack-2', role: 'group', 'aria-label': `Options for ${s.title}` }, s.options.map((o, i) => {
            const b = button({ label: o, variant: 'ghost', disabled: answered, onClick: () => { state.done[s.id] = i; local.set(KEY, state); draw(); } });
            if (answered) { b.dataset.result = i === s.right ? 'right' : i === chosen ? 'wrong' : 'other'; b.classList.add('training-option'); } else b.classList.add('training-option');
            return b;
          })),
          answered ? banner({ kind: chosen === s.right ? 'ok' : 'info', title: chosen === s.right ? 'Good call' : 'The better first step', body: `${chosen === s.right ? '' : `${s.options[s.right]}. `}${s.why}` }) : null),
      });
    };
    draw();
    return root;
  },
});
