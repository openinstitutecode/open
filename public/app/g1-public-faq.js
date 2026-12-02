// MEASUR Proctoring frontend, Batch G1: questions people ask, with answers in plain words. Searchable, grouped by topic, and open
// to everyone without signing in. Each answer is short and says what to do next.
import { h, route, parseHash, setQuery } from './g1-core.js';
import { pageHead, card, banner, empty, searchBox, segmented, chip } from './g1-ui.js';

const TOPICS = [
  ['before', 'Before the exam'], ['during', 'During the exam'], ['problems', 'When something goes wrong'], ['after', 'After the exam'], ['privacy', 'Privacy and fairness'],
];
const FAQ = [
  ['before', 'How early should I sign in?', 'Ten minutes before the start. That leaves time for the checks and to fix anything small.'],
  ['before', 'What do I need on exam day?', 'A laptop or desktop, a working camera and microphone, a steady connection, a charger, your photo ID, and a quiet room.'],
  ['before', 'Can I use a phone as my main device?', 'No. Use a laptop or desktop. A phone can be used only as a second camera, if your exam asks for one.'],
  ['before', 'Which browser should I use?', 'The latest Chrome, Edge or Firefox. Turn off extensions that block cameras or pop-ups.'],
  ['before', 'How do I test my equipment?', 'Open the browser check, or the device check once you are signed in. Do it a day early so there is time to fix problems.'],
  ['before', 'I need extra time or another arrangement. What do I do?', 'Ask in good time from your candidate home. Staff decide, and you are told the outcome before exam day.'],
  ['before', 'What is the second camera?', 'A phone connected as an extra camera, to show your desk. Your exam page shows a code to connect it.'],
  ['during', 'Will my answers be saved?', 'Yes, as you type. If the page loses connection it keeps them and sends them when it reconnects.'],
  ['during', 'Can I leave the exam window?', 'Only if your instructions say so. Leaving can be noted. A short accidental switch is not treated as cheating.'],
  ['during', 'Can I take a break?', 'Only if the exam allows it. If you must leave, press “I have a problem” first and say why.'],
  ['during', 'What does the waiting room mean?', 'You have finished the checks and staff will let you in at the start time. Stay on the page.'],
  ['during', 'Why did I get a message from staff?', 'Staff send calm reminders, such as keeping your face in view. It is not a finding.'],
  ['during', 'Will the timer stop if something breaks?', 'Staff can pause it for a fault that is not yours and give time back afterwards.'],
  ['problems', 'My connection dropped. What now?', 'Stay on the page. It reconnects by itself and your place is kept. If it does not return in two minutes, press “I have a problem” when you can.'],
  ['problems', 'My camera or microphone stopped.', 'Check the browser’s permission icon in the address bar, close other programs that use the camera, then reload once.'],
  ['problems', 'The power went out.', 'Come back as soon as you can and sign in again. Tell staff what happened. Time lost to a fault is looked after.'],
  ['problems', 'My link says it has expired.', 'Links expire for safety. Ask your examinations office for a new one.'],
  ['problems', 'Who do I contact?', 'Press “I have a problem” during an exam. Before an exam, use the contact page.'],
  ['after', 'How do I know my answers arrived?', 'After you submit you get a receipt code. Keep it. It is proof that your answers were received.'],
  ['after', 'When do I get my result?', 'Results come from your institution’s portal, not from this service.'],
  ['after', 'A concern was raised about my exam. What happens?', 'You are told, shown what was noticed, and asked to explain in your own words. A person decides, never software alone.'],
  ['after', 'Can I appeal?', 'Yes. A different reviewer looks again. Use the appeal button on the case page.'],
  ['privacy', 'What is recorded?', 'Camera, microphone and screen during the exam, your answers, and technical details like browser and connection quality.'],
  ['privacy', 'Who can see my recording?', 'Only authorised staff with a reason. Every viewing is logged, and you can ask who looked.'],
  ['privacy', 'Does software decide if I cheated?', 'No. Software can point at a moment. A trained person reads the evidence and decides.'],
  ['privacy', 'How long is it kept?', 'It depends on the exam and the law. The privacy notice lists each period.'],
  ['privacy', 'What are my rights?', 'To see what is held about you, ask for corrections, object, ask for human review, and complain to the data protection regulator.'],
];

/* ───── FE-PUB-008 questions and answers ───── */
route('/faq', {
  title: 'Questions and answers', public: true, code: 'FE-PUB-008',
  render() {
    const q0 = parseHash().query;
    let topic = q0.topic || 'all'; let needle = q0.q || '';
    const list = h('div', { class: 'stack stack-3 help-article' });
    const count = h('p', { class: 'small muted', 'aria-live': 'polite' }, '');
    const draw = () => {
      const n = needle.trim().toLowerCase();
      const rows = FAQ.filter(([t, q, a]) => (topic === 'all' || t === topic) && (!n || q.toLowerCase().includes(n) || a.toLowerCase().includes(n)));
      count.textContent = `${rows.length} answer${rows.length === 1 ? '' : 's'}`;
      list.replaceChildren(...(rows.length ? rows.map(([t, q, a]) => h('details', { class: 'card card-pad faq-item' }, h('summary', {}, h('strong', {}, q)), h('p', {}, a), chip('info', TOPICS.find(([k]) => k === t)[1]))) : [empty({ icon: 'search', title: 'No answer matches', message: 'Try fewer words, or see the contact page.' })]));
    };
    const search = searchBox({ label: 'Search questions', placeholder: 'Search questions', value: needle, onInput: (v) => { needle = v || ''; draw(); } });
    const pick = segmented({ label: 'Topic', value: topic, options: [{ value: 'all', label: 'All' }, ...TOPICS.map(([value, label]) => ({ value, label }))], onChange: (v) => { topic = v; draw(); } });
    draw();
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Questions and answers', lede: 'Short answers to what people ask most.' }), h('div', { class: 'help-search' }, search), pick, count, list,
      card({ body: h('p', {}, 'Still stuck? See ', h('a', { href: '#/contact' }, 'who to ask'), '.') }));
  },
});

/* ───── FE-PUB-009 what to expect on exam day, in order ───── */
const STAGES = [
  ['Sign in', 'Open the link from your examinations office. You land on your candidate home with one next step.'],
  ['Read the instructions', 'You see what is allowed, what is recorded and why. You confirm you have read them.'],
  ['Check your equipment', 'The page tests your camera, microphone and connection and helps fix what fails.'],
  ['Show who you are', 'You show your photo ID to the camera. If it does not work first time, you can try again or ask for help.'],
  ['Wait to start', 'You wait in a waiting room until staff let you in. Stay on the page.'],
  ['Take the exam', 'Answer the questions. Answers save as you go. The timer is always visible.'],
  ['Submit', 'Review your answers, then submit. You get a receipt code.'],
  ['Afterwards', 'You can see your receipt, and if a concern is raised you are told and can explain.'],
];

route('/exam-day', {
  title: 'What to expect', public: true, code: 'FE-PUB-009',
  render() {
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'What to expect', lede: 'Exam day in eight steps.' }),
      h('ol', { class: 'stack stack-3 expect-list' }, STAGES.map(([t, b], i) => h('li', {}, card({ title: `${i + 1}. ${t}`, body: h('p', {}, b) })))),
      banner({ kind: 'info', title: 'Practise first', body: h('span', {}, 'Signed-in candidates can try a ', h('a', { href: '#/candidate/practice' }, 'practice exam'), ' in the real layout.') }));
  },
});
