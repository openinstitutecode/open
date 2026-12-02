import { defineService } from '../../kernel/define.js';
import { badRequest, LANGS } from './_g2.js';

const FAQ = [
  {
    id: 'camera-black',
    cat: 'equipment',
    q: 'My camera picture is black',
    a: 'Close other programs that use the camera (video calls, other tabs), unplug and replug a USB camera, then choose it again in the list. If you have a shutter on the lens, open it.',
    tags: ['camera', 'black', 'dark', 'blank'],
  },
  {
    id: 'camera-denied',
    cat: 'equipment',
    q: 'The browser says camera permission is blocked',
    a: 'Click the lock icon beside the address, set Camera to Allow, then reload this page. Your answers are kept.',
    tags: ['camera', 'permission', 'blocked', 'denied'],
  },
  {
    id: 'mic-silent',
    cat: 'equipment',
    q: 'The microphone shows no sound',
    a: 'Check that it is not muted in your system sound settings and that the right microphone is chosen. Speak while watching the level bar.',
    tags: ['microphone', 'sound', 'mute', 'audio'],
  },
  {
    id: 'screen-share',
    cat: 'equipment',
    q: 'It will not let me share my whole screen',
    a: 'Choose "Entire screen", not a window or tab. On a Mac, allow screen recording for your browser in System Settings, then restart the browser.',
    tags: ['screen', 'share', 'mac', 'window'],
  },
  {
    id: 'phone-camera',
    cat: 'equipment',
    q: 'How do I use my phone as the second camera?',
    a: 'Open the camera app on your phone, scan the code on the pairing page, allow the camera, then place the phone so it shows your desk and both hands. Keep it plugged in.',
    tags: ['phone', 'second', 'camera', 'pair', 'qr'],
  },
  {
    id: 'phone-battery',
    cat: 'equipment',
    q: 'My phone battery is low',
    a: 'Plug it in now. A phone camera that runs out of battery during the exam stops the second view and may be treated as an interruption.',
    tags: ['phone', 'battery', 'charge'],
  },
  {
    id: 'seb-open',
    cat: 'equipment',
    q: 'How do I open Safe Exam Browser?',
    a: 'Install Safe Exam Browser, then use the "Open in Safe Exam Browser" button on the exam browser page. Do not open the exam in an ordinary browser.',
    tags: ['seb', 'safe exam browser', 'lockdown'],
  },
  {
    id: 'wifi-drop',
    cat: 'connection',
    q: 'My internet dropped during the exam',
    a: 'Stay on the page; it reconnects by itself. Your answers up to the drop are saved. If it does not return within a minute, press "I have a problem". Your clock keeps running unless staff pause it.',
    tags: ['internet', 'wifi', 'disconnect', 'drop', 'network'],
  },
  {
    id: 'slow-net',
    cat: 'connection',
    q: 'The network test says my connection is poor',
    a: 'Move near the router, use a cable if you can, and close downloads and video calls on any device. Run the test again.',
    tags: ['network', 'slow', 'poor', 'speed'],
  },
  {
    id: 'answers-saved',
    cat: 'exam',
    q: 'How do I know my answers are saved?',
    a: 'Each question shows "Saved" with the time after you stop typing. If you are offline it says "Waiting to save" and sends the answers when the connection returns.',
    tags: ['save', 'autosave', 'lost'],
  },
  {
    id: 'extra-time',
    cat: 'exam',
    q: 'Where can I see my extra time?',
    a: 'The time panel in the exam shows your standard time, your extra time and the exact end time.',
    tags: ['time', 'extra', 'accommodation', 'clock'],
  },
  {
    id: 'clock-wrong',
    cat: 'exam',
    q: 'The clock on my computer is different',
    a: 'The exam uses the server clock. Your computer clock can be wrong without affecting your time.',
    tags: ['clock', 'time', 'timer'],
  },
  {
    id: 'toilet',
    cat: 'exam',
    q: 'Can I take a break?',
    a: 'Ask for a break in the exam. Staff decide, and tell you if the clock will stop. In an emergency use the emergency button instead.',
    tags: ['break', 'toilet', 'rest', 'pause'],
  },
  {
    id: 'warning',
    cat: 'exam',
    q: 'I got a warning. Am I in trouble?',
    a: 'A warning asks you to change something, such as staying in view of the camera. It is not a finding. Press OK and carry on.',
    tags: ['warning', 'trouble', 'invigilator'],
  },
  {
    id: 'emergency',
    cat: 'exam',
    q: 'What if there is an emergency at home?',
    a: 'Press the emergency button. Staff are told at once, your clock is stopped, and you will not be treated as having left without permission.',
    tags: ['emergency', 'urgent', 'fire', 'health'],
  },
  {
    id: 'submit-early',
    cat: 'exam',
    q: 'Can I finish early?',
    a: 'Yes. Review your answers, submit, and type the word shown if there is time left. You cannot go back after submitting.',
    tags: ['submit', 'finish', 'early'],
  },
  {
    id: 'receipt',
    cat: 'after',
    q: 'Where is my receipt?',
    a: 'After you submit, the receipt page shows a code. You can print it, save it, or have it emailed to you.',
    tags: ['receipt', 'proof', 'submitted'],
  },
  {
    id: 'concern',
    cat: 'after',
    q: 'I was told there is a concern about my attempt',
    a: 'Open the case. You can read what it is based on, explain in your own words, attach files, ask for more time, and appeal a finding. Nothing is decided before you can respond.',
    tags: ['concern', 'incident', 'misconduct', 'case', 'explain'],
  },
  {
    id: 'appeal',
    cat: 'after',
    q: 'How do I appeal?',
    a: 'Use the appeal button on the case. Give your reasons. An appeal is decided by someone who did not make the finding.',
    tags: ['appeal', 'finding', 'decision'],
  },
  {
    id: 'my-data',
    cat: 'privacy',
    q: 'What do you keep about me?',
    a: 'Open the privacy page. It lists what is kept, for how long, who looked at it, and lets you download your data or ask for a correction.',
    tags: ['data', 'privacy', 'keep', 'retention'],
  },
  {
    id: 'ai',
    cat: 'privacy',
    q: 'Does software decide if I cheated?',
    a: 'No. Software can point a person to a moment. Only a trained person can reach a finding, and you can respond before one is made.',
    tags: ['ai', 'software', 'automatic', 'cheat', 'decision'],
  },
  {
    id: 'accessibility',
    cat: 'help',
    q: 'I need an arrangement that is not shown',
    a: 'Say so on the arrangements card before the exam, or write to the examinations office. They cannot add time while the exam is running.',
    tags: ['accessibility', 'disability', 'arrangement', 'extra'],
  },
  {
    id: 'language',
    cat: 'help',
    q: 'Can I read this in Kiswahili?',
    a: 'Yes. Use the language button in the top bar. English is the official text.',
    tags: ['kiswahili', 'swahili', 'language'],
  },
  {
    id: 'contact',
    cat: 'help',
    q: 'Who do I contact?',
    a: 'Use "I have a problem" in the exam, or write to the examinations office from the help page. Messages appear in your message panel.',
    tags: ['contact', 'help', 'office', 'support'],
  },
];
const SW = {
  'camera-black': {
    q: 'Picha ya kamera yangu ni nyeusi',
    a: 'Funga programu nyingine zinazotumia kamera, chomoa na uchomeke tena kamera ya USB, kisha uichague tena. Fungua kifuniko cha lenzi ikiwa kipo.',
  },
  'wifi-drop': {
    q: 'Intaneti yangu ilikatika wakati wa mtihani',
    a: 'Baki kwenye ukurasa; unaunganishwa tena wenyewe. Majibu yako hadi kukatika yamehifadhiwa. Ikiwa haurudi ndani ya dakika moja, bonyeza "Nina tatizo".',
  },
  emergency: {
    q: 'Je, kukiwa na dharura nyumbani?',
    a: 'Bonyeza kitufe cha dharura. Wafanyakazi wanaarifiwa mara moja, saa yako inasimamishwa, na hutachukuliwa kama umeondoka bila ruhusa.',
  },
};

export default defineService(
  {
    code: 'PRO-G2-CAN-175',
    key: 'g2CanFaq',
    name: 'Candidate FAQ With Search',
    status: 'built',
    limitations: null,
  },
  () => {
    const norm = (s) =>
      String(s || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 1);
    return {
      categories: () => [...new Set(FAQ.map((f) => f.cat))],
      all(lang = 'en') {
        if (!LANGS.includes(lang))
          throw badRequest('lang must be en or sw', { fields: ['lang'] }, 'field_invalid');
        return FAQ.map((f) => ({
          id: f.id,
          category: f.cat,
          question: (lang === 'sw' && SW[f.id]?.q) || f.q,
          answer: (lang === 'sw' && SW[f.id]?.a) || f.a,
          translated: lang === 'sw' && !!SW[f.id],
        }));
      },
      /** Words in the question weigh most, then tags, then the answer. */
      search(query, { lang = 'en', category = null } = {}) {
        const words = norm(query);
        let pool = this.all(lang);
        if (category) pool = pool.filter((f) => f.category === category);
        if (!words.length) return { items: pool.slice(0, 12), query: '' };
        const scored = pool
          .map((f) => {
            const src = FAQ.find((x) => x.id === f.id);
            const q = norm(f.question);
            const a = norm(f.answer);
            let score = 0;
            for (const w of words) {
              if (q.includes(w)) score += 5;
              if (src.tags.some((t) => t.includes(w))) score += 3;
              if (a.includes(w)) score += 1;
            }
            return { f, score };
          })
          .filter((x) => x.score > 0)
          .sort((x, y) => y.score - x.score);
        return { items: scored.slice(0, 12).map((x) => x.f), query: words.join(' ') };
      },
    };
  },
);
