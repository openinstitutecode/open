// MEASUR Proctoring frontend, Batch G1: help for every signed-in person. A searchable glossary of the words used in the service,
// and a short guide for each role. Words are explained once, in plain language, and the same words are used everywhere.
import { h, route, auth, navigate, fmt, parseHash } from './g1-core.js';
import { pageHead, card, chip, banner, empty, searchBox, tabs, tag } from './g1-ui.js';
import { ROLE_LABEL } from './g1-shell.js';

const ALL_ROLES = ['candidate', 'invigilator', 'supervisor', 'reviewer', 'exam_officer', 'support', 'registrar', 'admin'];

export const GLOSSARY = [
  ['Alert', 'A moment a person may want to look at. An alert is not a finding and does not mean anyone did anything wrong.'],
  ['Indicator', 'A signal from a rule or a model, such as the camera losing sight of a face. Indicators advise. People decide.'],
  ['Finding', 'A decision by a reviewer, after reading the evidence and the candidate’s explanation, about what happened.'],
  ['Consequence', 'What follows from a finding, such as a warning or a referral. Only a person records one, and it can be appealed.'],
  ['Case', 'A record opened when something may need a fair look. It holds the evidence, the explanation, decisions and appeals.'],
  ['Explanation', 'The candidate’s own account of a concern. They are given time to write it before any finding is made.'],
  ['Appeal', 'A candidate’s request for a different reviewer to look again at a finding.'],
  ['Waiting room', 'Where a candidate waits after finishing checks, until staff let them in.'],
  ['Admit', 'Let a candidate in from the waiting room so their exam starts.'],
  ['Pause', 'The exam clock stops for a good reason, such as a power cut, and starts again when the problem is fixed.'],
  ['Time credit', 'Time given back after a technical problem so nobody loses time they did not cause.'],
  ['Extension', 'Extra time added to one candidate’s exam, with a reason on record.'],
  ['Arrangement', 'Support a candidate needs, such as extra time or a different way to show identity.'],
  ['Receipt code', 'A short code shown after submitting. Keep it as proof that your answers arrived.'],
  ['Heartbeat', 'A small message the exam page sends every few seconds to say it is still connected.'],
  ['Stream', 'Live camera, microphone or screen pictures sent during an exam.'],
  ['Second camera', 'A phone connected as an extra camera that watches the desk and hands.'],
  ['Evidence', 'Photos, clips and records kept from an exam. Opening evidence always asks for a reason and is logged.'],
  ['Quarantine', 'Evidence held back because something looked wrong with it, until a person decides.'],
  ['Retention', 'How long data is kept before it is removed.'],
  ['Legal hold', 'A reason to keep data past its normal date, such as an open case.'],
  ['Break-glass', 'Emergency access to something you would not normally see. It needs a reason and a second person’s approval.'],
  ['Typed confirmation', 'A dangerous action asks you to type a short phrase so it cannot be done by accident.'],
  ['Dead letter', 'A background job that failed too many times and was set aside for a person to look at.'],
  ['Drift', 'Where the running service differs from what is documented or planned.'],
  ['RPO', 'How much recent data we promise we could lose in a disaster, measured in minutes.'],
  ['RTO', 'How long we promise it would take to be running again after a disaster, measured in minutes.'],
  ['Safe Exam Browser', 'A locked-down browser some exams require. The service checks that it is the genuine one.'],
  ['Conflict of interest', 'A reason a person should not handle a case, such as knowing the candidate. It must be declared.'],
  ['Attempt', 'One go at an exam. Some exams allow more than one.'],
  ['Session', 'One candidate taking one exam once, from sign-in to submit.'],
  ['Roster', 'The list of candidates booked on an exam.'],
  ['Board', 'The desk screen showing every live session at a glance.'],
  ['Triage', 'A quick first look that decides who should handle something and how soon.'],
  ['Sign-off', 'A person confirming that a step was done properly.'],
  ['Reversal', 'Undoing a finding or action with a written reason. The earlier record stays.'],
  ['Provenance', 'The record of where a piece of evidence came from and who handled it.'],
  ['Checksum', 'A fingerprint of a file. If the file changes, the fingerprint changes.'],
  ['Idempotent', 'Safe to repeat. Doing it twice has the same effect as doing it once.'],
  ['Step-up', 'Being asked to prove who you are again before a sensitive action.'],
  ['Redaction', 'Hiding parts of a recording, such as other people or private details, before it is shared.'],
  ['Baseline', 'What normal looks like, used to notice when something changes.'],
  ['Allowlist', 'A list of the only things that are permitted. Everything else is refused.'],
  ['Escalation', 'Handing a problem to someone with more authority or different skills. It does not decide anything.'],
  ['Handover', 'Passing your open work to the next person at the end of a shift.'],
];

const GUIDES = {
  candidate: ['Open your exam from Home. We show the one next step.', 'Run the equipment check early. Fix problems before exam day.', 'During the exam, use “I have a problem” for anything that goes wrong.', 'After submitting, keep your receipt code.', 'If a concern is raised, you will be told and can explain in your own words.'],
  invigilator: ['Start at the board. Red tiles need you now.', 'Look at a session before you act. Ask the candidate first.', 'Use message templates so wording stays calm.', 'Hand up what you cannot decide. Hand over your open work at the end of a shift.'],
  supervisor: ['Watch the escalations inbox and workload page.', 'Take an escalation before you work on it, so nobody doubles up.', 'Check exam oversight for sessions nobody is watching.'],
  reviewer: ['Read the whole file. Check completeness first.', 'Declare any conflict before you decide.', 'Look at the fairness checks, then record a finding with reasons.', 'Appeals go to a different reviewer.'],
  exam_officer: ['Work from the risk queue. Scores point, they never decide.', 'Offer a chance to explain before any finding.', 'Every consequence needs reasons and can be appealed.', 'Use exam emergency only when everyone is affected.'],
  support: ['Say why you are looking before you open a session.', 'Diagnose connection, devices and uploads. You never see answers or identity images.', 'Ask for recovery approval; a second person approves.', 'Keep notes so the next person does not start from nothing.'],
  registrar: ['Outcomes show that a session ended, how, and whether the portal has the result.', 'Monitoring, alerts and cases are not part of an outcome.'],
  admin: ['Check the overview, then dependencies and operational alerts.', 'Change rules through drafts and typed confirmation.', 'Approve what someone else asked for. Never approve your own request.', 'Practise recovery. A drill you never ran is a promise you cannot keep.'],
};

route('/help/glossary', {
  title: 'Glossary', roles: ALL_ROLES, code: 'FE-HLP-001',
  nav: { group: 'Account', label: 'Glossary', icon: 'book', order: 91 },
  render() {
    const list = h('div', { class: 'stack stack-3 help-article' });
    const draw = (needle) => {
      const n = (needle || '').trim().toLowerCase();
      const rows = GLOSSARY.filter(([t, d]) => !n || t.toLowerCase().includes(n) || d.toLowerCase().includes(n));
      list.replaceChildren(...(rows.length
        ? rows.map(([t, d]) => h('div', { class: 'card card-pad stack stack-2', id: `term-${t.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` }, h('h3', {}, t), h('p', {}, d)))
        : [empty({ icon: 'search', title: 'No match', message: 'Try a shorter word.' })]));
    };
    const search = searchBox({ label: 'Search the glossary', placeholder: 'Search words', onInput: draw });
    draw(parseHash().query.q);
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Glossary', lede: 'The words used in this service, in plain language.' }), h('div', { class: 'help-search' }, search), list);
  },
});

route('/help/guide', {
  title: 'Guide for my role', roles: ALL_ROLES, code: 'FE-HLP-002',
  nav: { group: 'Account', label: 'Guide for my role', icon: 'book', order: 92 },
  render() {
    const roles = auth.roles();
    const blocks = roles.filter((r) => GUIDES[r]).map((r) => card({ title: ROLE_LABEL[r] || fmt.words(r), body: h('ol', { class: 'stack stack-3 help-article' }, GUIDES[r].map((s) => h('li', {}, s))) }));
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Guide for my role', lede: 'The few things that matter most in your work.' }), blocks.length ? blocks : empty({ icon: 'book', title: 'No guide for this role yet' }), card({ body: h('p', {}, 'Unsure of a word? See the ', h('a', { href: '#/help/glossary' }, 'glossary'), '.') }));
  },
});
import './g1-sitemap.js';
