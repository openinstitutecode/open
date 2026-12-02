// MEASUR Proctoring frontend, Batch G1: two plain-language guides for candidates. What you can expect and ask for, and what kinds of
// arrangement exist and how to ask for one. Written to be read once, calmly, well before an exam.
import { h, route } from './g1-core.js';
import { pageHead, card, banner, button } from './g1-ui.js';

const CAN = ['candidate'];

const RIGHTS = [
  ['To know what is recorded', 'Before every exam you are told what is recorded and why. Read it. If something is unclear, ask.'],
  ['To fair treatment', 'No decision about you is made by software alone. A trained person reads the evidence.'],
  ['To explain', 'If a concern is raised, you are shown what was noticed and given time to explain in your own words.'],
  ['To appeal', 'A different reviewer looks again at any finding. You can ask for this from the case page.'],
  ['To arrangements', 'If you have a need, such as extra time or a different way to show identity, you can ask. You do not have to share a diagnosis with invigilators.'],
  ['To be protected from technical faults', 'If a fault that was not yours costs you time, staff can give the time back.'],
  ['To know who looked', 'You can ask who opened your recording and why. Every viewing is logged.'],
  ['To ask what is held about you', 'You can ask for your data, ask for corrections, and complain to the data protection regulator.'],
];

route('/candidate/rights', {
  title: 'Your rights', roles: CAN, code: 'FE-CAN-070',
  nav: { group: 'Prepare', label: 'Your rights', icon: 'shield', order: 25 },
  render() {
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Your rights', lede: 'What you can expect, and what you can ask for.' }),
      h('div', { class: 'stack stack-3 help-article' }, RIGHTS.map(([t, b]) => card({ title: t, body: h('p', {}, b) }))),
      card({ body: h('p', {}, 'Read the ', h('a', { href: '#/candidate/privacy' }, 'privacy page for your exams'), ' or the ', h('a', { href: '#/privacy/notice' }, 'full privacy notice'), '.') }));
  },
});

const ARRANGEMENTS = [
  ['Extra time', 'Added to the exam clock automatically. You see your own end time on the exam screen.'],
  ['Rest breaks', 'Agreed breaks that do not count against you. Tell staff when you take one.'],
  ['Another way to show identity', 'If a photo ID is hard to show, staff can offer a different route.'],
  ['Screen reader or magnifier', 'Allowed assistive tools. Tell us which, so the checks do not flag them.'],
  ['Reader, scribe or other helper', 'Agreed in advance. The helper is named in your arrangement.'],
  ['A different room set-up', 'For example standing, or a larger desk for equipment.'],
  ['Medical items', 'Water, medicine or snacks that you may need within reach.'],
  ['Religious or cultural needs', 'For example head coverings, which do not stop identity checks.'],
];

route('/candidate/arrangements-guide', {
  title: 'Arrangements guide', roles: CAN, code: 'FE-CAN-071',
  nav: { group: 'Prepare', label: 'Arrangements guide', icon: 'book', order: 26 },
  render() {
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Arrangements guide', lede: 'Support is normal. Ask early, so everything is ready before exam day.', actions: [button({ label: 'Ask for an arrangement', variant: 'primary', onClick: () => { location.hash = '#/candidate/accessibility'; } })] }),
      h('div', { class: 'grid grid-2' }, ARRANGEMENTS.map(([t, b]) => card({ title: t, body: h('p', {}, b) }))),
      banner({ kind: 'info', title: 'How to ask', body: 'Use the accessibility page. Say what you need and, if you want, why. You are told the decision before exam day. You can ask again if your needs change.' }));
  },
});

const AFTER = [
  ['Right after you submit', 'You see a receipt code. Keep it. It proves your answers arrived. You can find it again in your history.'],
  ['Within a few days', 'Staff check that every session ended properly and that recordings are complete. Most exams need nothing more.'],
  ['If a moment needs a look', 'A person looks at the evidence. You are told if a case is opened, and what was noticed, in plain words.'],
  ['Your chance to explain', 'You are given time, usually several days, to explain in your own words. You can save a draft and come back.'],
  ['The decision', 'A reviewer writes a finding with reasons. If there is a consequence, it is in proportion and written down.'],
  ['If you disagree', 'You can appeal. A different reviewer reads everything again. The outcome of the appeal is final within this service.'],
  ['Your result', 'Marks and results come from your institution’s portal, not from this service.'],
];

route('/candidate/after-exam', {
  title: 'After your exam', roles: CAN, code: 'FE-CAN-072',
  nav: { group: 'Prepare', label: 'After your exam', icon: 'clock', order: 27 },
  render() {
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'After your exam', lede: 'What happens, in order, so there are no surprises.' }),
      h('ol', { class: 'stack stack-3 expect-list' }, AFTER.map(([t, b], i) => h('li', {}, card({ title: `${i + 1}. ${t}`, body: h('p', {}, b) })))),
      card({ body: h('p', {}, 'Looking for a past exam? Open your ', h('a', { href: '#/candidate/history' }, 'history'), '.') }));
  },
});

const CONCERN_STEPS = [
  ['You are told', 'A message says a case was opened. It is not a decision. It says what was noticed.'],
  ['You see what was noticed', 'Open the case to see the moments and the evidence you are allowed to view.'],
  ['You explain', 'Write what happened in your own words. Add detail that helps. You can save a draft.'],
  ['A person decides', 'Nobody decides before you have had your say. The reviewer writes reasons.'],
  ['You can appeal', 'If the finding seems wrong, appeal. Say why in your own words.'],
];

route('/candidate/concern-guide', {
  title: 'If a concern is raised', roles: CAN, code: 'FE-CAN-073',
  nav: { group: 'Prepare', label: 'If a concern is raised', icon: 'info', order: 28 },
  render() {
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'If a concern is raised', lede: 'It happens, and it is usually nothing. Here is how it works.' }),
      banner({ kind: 'info', title: 'A concern is not an accusation', body: 'Many concerns come from a poor connection or a noisy room, and end with no action.' }),
      h('ol', { class: 'stack stack-3 expect-list' }, CONCERN_STEPS.map(([t, b], i) => h('li', {}, card({ title: `${i + 1}. ${t}`, body: h('p', {}, b) })))));
  },
});
