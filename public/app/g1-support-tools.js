// MEASUR Proctoring frontend, Batch G1: tools for support staff. A symptom-led diagnostic guide that walks through what to ask and
// what to check, and reply wording that is calm, specific and safe to send. Support never sees answers or identity images.
import { h, route, copyText } from './g1-core.js';
import { pageHead, card, chip, banner, button, segmented, toast, empty, searchBox, table } from './g1-ui.js';

const SUPPORT = ['support', 'admin'];

const SYMPTOMS = {
  camera: { label: 'Camera does not start', ask: ['Which browser and device are you using?', 'Does the browser show a camera icon in the address bar?', 'Is another program using the camera, such as a video call?'], check: ['Camera permission is allowed for this site.', 'No other tab or app holds the camera.', 'The candidate is on a secure link (https).'], fix: 'Allow the camera in the address bar, close other programs, reload the page. If it still fails, try another browser.' },
  mic: { label: 'Microphone is silent', ask: ['Is the microphone muted on the device or headset?', 'Does the level bar move when you speak?', 'Are you using a headset with its own switch?'], check: ['The right microphone is chosen in the check page.', 'The level test passes.'], fix: 'Pick the right microphone, unmute it, speak at normal volume and run the level test again.' },
  screen: { label: 'Screen share fails', ask: ['Did you choose “Entire screen”, not a window or tab?', 'Do you have more than one screen?'], check: ['The browser can share the screen (desktop browsers only).', 'On a Mac, the browser is allowed to record the screen in system settings.'], fix: 'Choose “Entire screen”. On a Mac, allow screen recording for the browser and restart it.' },
  connection: { label: 'Connection keeps dropping', ask: ['Wi-Fi or cable?', 'Is anyone else using the connection?', 'How far from the router are you?'], check: ['Recent connection records show repeated drops.', 'Streams recover after each drop.'], fix: 'Move closer to the router or use a cable, pause other downloads, and stay on the exam page so it reconnects by itself.' },
  upload: { label: 'Answers or evidence not uploading', ask: ['Do you see a “saved” message after each answer?', 'Did the page show a warning about the connection?'], check: ['Upload status for this session shows what is waiting.', 'Storage on the device is not full.'], fix: 'Keep the page open and connected. Waiting items upload by themselves. Never close the page until it says everything is sent.' },
  link: { label: 'Link does not work', ask: ['Which link did you use and when did you receive it?', 'Did you open it on the same device as the exam?'], check: ['The link has not expired.', 'The candidate is on the exam’s allowed list.'], fix: 'Links expire for safety. Ask the examinations office to send a new one.' },
  seb: { label: 'Safe Exam Browser will not start', ask: ['Which version of Safe Exam Browser?', 'Did you open it from the exam’s own file?'], check: ['The configuration file is the one for this exam.', 'The version is on the allowed list.'], fix: 'Download the exam’s own file again and open it. Update Safe Exam Browser if the version is old.' },
};

/* ───── FE-SUP-010 diagnostic guide ───── */
route('/support/guide', {
  title: 'Diagnostic guide', roles: SUPPORT, code: 'FE-SUP-010',
  nav: { group: 'Support', label: 'Diagnostic guide', icon: 'book', order: 10, groupOrder: 1 },
  render() {
    const out = h('div', { class: 'stack stack-4' });
    const show = (id) => {
      const s = SYMPTOMS[id];
      out.replaceChildren(
        card({ title: 'Ask the candidate', body: h('ul', { class: 'stack stack-2 help-article' }, s.ask.map((q) => h('li', {}, q))) }),
        card({ title: 'Check on your side', body: h('ul', { class: 'stack stack-2 help-article' }, s.check.map((q) => h('li', {}, q))) }),
        card({ title: 'Usual fix', tone: 'ok', body: h('p', {}, s.fix) }),
        banner({ kind: 'info', title: 'Still stuck?', body: h('span', {}, 'Ask for ', h('a', { href: '#/support/escalations' }, 'an escalation'), '. Do not ask the candidate to share answers or ID images.') }));
    };
    const pick = segmented({ label: 'What is wrong', value: '', options: Object.entries(SYMPTOMS).map(([value, s]) => ({ value, label: s.label })), onChange: show });
    out.append(empty({ icon: 'search', title: 'Pick the symptom', message: 'The matching questions and checks appear here.' }));
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Diagnostic guide', lede: 'Start from what the candidate says is wrong.' }), pick, out);
  },
});

/* ───── FE-SUP-011 reply wording ───── */
const REPLIES = [
  ['Thanks, looking now', 'Thank you for telling us. I am looking at your session now. Please stay on the exam page and do not close it.'],
  ['Fixed, please continue', 'We have fixed the problem. You can carry on with your exam. Your time has been looked after.'],
  ['Please reload once', 'Please reload the exam page once. Your answers are saved and you will return to the same question.'],
  ['Try another browser', 'Please open your exam link in the latest Chrome or Edge, then sign in again. Your answers stay saved.'],
  ['Allow your camera', 'Please click the camera icon in the address bar, choose Allow, and reload the page.'],
  ['Escalated to a colleague', 'I have passed this to a colleague who can help further. You do not need to do anything. We will message you here.'],
  ['Cannot help with that here', 'I am sorry, I cannot help with that here. Please contact your examinations office. They can decide on that.'],
];

route('/support/replies', {
  title: 'Reply wording', roles: SUPPORT, code: 'FE-SUP-011',
  nav: { group: 'Support', label: 'Reply wording', icon: 'message', order: 11, groupOrder: 1 },
  render() {
    let needle = '';
    const host = h('div', {});
    const draw = () => {
      const n = needle.toLowerCase();
      const rows = REPLIES.filter(([t, b]) => !n || t.toLowerCase().includes(n) || b.toLowerCase().includes(n));
      host.replaceChildren(table({
        caption: 'Wording that is safe to send', columns: [
          { key: 't', label: 'Use when' }, { key: 'b', label: 'Says' },
          { key: 'c', label: '', render: (r) => button({ label: 'Copy', variant: 'ghost', onClick: async () => { (await copyText(r.b)) ? toast('Copied.') : toast('Select the text and copy it.'); } }) },
        ], rows: rows.map(([t, b]) => ({ t, b })),
      }));
    };
    draw();
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Reply wording', lede: 'Calm, specific and honest. Adjust it to the person.' }),
      searchBox({ label: 'Search wording', placeholder: 'Search wording', onInput: (v) => { needle = v || ''; draw(); } }), host);
  },
});
