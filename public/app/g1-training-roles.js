// MEASUR Proctoring frontend, Batch G1: practice scenarios for reviewers, exam officers and support staff, built on the shared kit.
import { scenarioPage } from './g1-training-kit.js';

scenarioPage({
  path: '/review/training', code: 'FE-REV-030', roles: ['reviewer'], title: 'Practice scenarios', group: 'Review', groupOrder: 2, order: 30, storeKey: 'g1.review.training',
  lede: 'Situations reviewers meet. Choose what you would do first.',
  scenarios: [
    { id: 'r1', title: 'You know the candidate', text: 'You open a case and realise the candidate is a neighbour’s child you have taught.', options: ['Review it carefully and say nothing', 'Declare a conflict and ask for another reviewer', 'Review it quickly to be done', 'Message the candidate'], right: 1, why: 'Declare early. It protects the candidate, the outcome and you.' },
    { id: 'r2', title: 'A clip is missing', text: 'The case file shows an alert at 10:14 but there is no clip around that time.', options: ['Decide from the alert text', 'Mark the file incomplete and ask for the clip', 'Assume the worst', 'Close the case'], right: 1, why: 'An alert is not evidence. Ask for what is missing before judging.' },
    { id: 'r3', title: 'The candidate has not replied', text: 'The candidate has not explained, and the time given is not yet over.', options: ['Record a finding now', 'Wait until the time is over', 'Call the candidate at home', 'Ask a colleague to decide'], right: 1, why: 'Give the full time to explain. Rushing makes any finding unsafe.' },
    { id: 'r4', title: 'A similar case ended differently', text: 'You find an earlier case, nearly the same, that was closed with no action. You were about to issue a warning.', options: ['Ignore the earlier case', 'Look at why the outcomes differ and justify yours in writing', 'Copy the old outcome without thinking', 'Issue a harsher outcome to be safe'], right: 1, why: 'Like cases should have like outcomes. If you differ, say why.' },
    { id: 'r5', title: 'An appeal arrives', text: 'You reviewed the first finding. The candidate has now appealed it.', options: ['Review the appeal yourself', 'Ask for a different reviewer', 'Reject it as repeat', 'Ask the candidate to withdraw'], right: 1, why: 'A different reviewer must look again. That is what makes an appeal fair.' },
  ],
});

scenarioPage({
  path: '/officer/training', code: 'FE-OFC-040', roles: ['exam_officer', 'admin'], title: 'Practice scenarios', group: 'Exam officer', groupOrder: 2, order: 40, storeKey: 'g1.officer.training',
  lede: 'Decisions exam officers make. Choose the better first step.',
  scenarios: [
    { id: 'o1', title: 'A high risk score', text: 'A session has a very high risk score but the reviewer’s first look shows only a noisy room.', options: ['Open a case because of the score', 'Treat the score as a prompt and follow the evidence', 'Close it without looking', 'Warn the candidate'], right: 1, why: 'Scores point at moments. They never decide. Follow what was actually seen.' },
    { id: 'o2', title: 'Whole-exam problem', text: 'A platform fault disturbed every candidate for twenty minutes.', options: ['Open a case per candidate', 'Use the exam emergency process and give time credit to all', 'Ignore it', 'Warn staff only'], right: 1, why: 'A shared fault is handled once, fairly, for everyone.' },
    { id: 'o3', title: 'Identity does not match', text: 'The photo on the ID looks different from the candidate on camera.', options: ['Decide it is a different person', 'Offer another way to show identity and let a second officer check', 'End the exam', 'Ask the candidate to retake the photo only'], right: 1, why: 'Lighting and age of photo matter. Give another route and a second pair of eyes.' },
    { id: 'o4', title: 'An arrangement was missed', text: 'A candidate with extra time was cut off at the normal time.', options: ['Tell them it is too late', 'Record the error, restore their time and tell them', 'Wait for them to ask', 'Remove the arrangement'], right: 1, why: 'Our mistake, our fix. Restore time and say so plainly.' },
  ],
});

scenarioPage({
  path: '/support/training', code: 'FE-SUP-020', roles: ['support', 'admin'], title: 'Practice scenarios', group: 'Support', groupOrder: 1, order: 20, storeKey: 'g1.support.training',
  lede: 'Calls support staff get. Choose what you would do first.',
  scenarios: [
    { id: 'p1', title: 'A candidate offers their answers', text: 'To help diagnose, a candidate offers to share their screen with their answers visible.', options: ['Accept to see the problem', 'Decline. You never need to see answers', 'Ask them to email a screenshot', 'Ask for their password'], right: 1, why: 'Support does not see answers or identity images. Diagnose from connection and device facts.' },
    { id: 'p2', title: 'Looking at a session', text: 'You want to open a session to look at the connection record.', options: ['Open it and look', 'Say why you are looking first; it is logged', 'Ask the candidate to do it', 'Ask a friend'], right: 1, why: 'Every look is logged with a reason, so people can trust that nobody browses.' },
    { id: 'p3', title: 'Repeated drops', text: 'A candidate’s camera drops three times in ten minutes on Wi-Fi.', options: ['Tell them to try later', 'Suggest a cable or moving closer and watch the next few minutes', 'End their exam', 'Raise a misconduct case'], right: 1, why: 'Fix the cause. Never treat a technical fault as a conduct matter.' },
    { id: 'p4', title: 'It needs more than you can do', text: 'The fix needs a recovery action that you cannot approve yourself.', options: ['Do it anyway', 'Ask for recovery approval from a second person', 'Tell the candidate it cannot be fixed', 'Wait'], right: 1, why: 'A second person approves sensitive actions. It protects the candidate and you.' },
  ],
});
