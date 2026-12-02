import { defineService } from '../../kernel/define.js';
import { badRequest, LANGS } from './_g2.js';

/**
 * Standard candidate wording in English and Kiswahili. The English text is always the official text.
 * The Kiswahili text is a working translation that a College translator must review before it is relied on for a dispute; the
 * API says so (reviewed: false) and the page shows that note beside every Kiswahili passage.
 */
const ENTRIES = {
  'step.place': {
    en: 'Sit alone in a quiet room with good light, and keep your ID ready if asked.',
    sw: 'Kaa peke yako katika chumba tulivu chenye mwanga mzuri, na uwe na kitambulisho chako tayari endapo utaombwa.',
  },
  'step.camera_required': {
    en: 'Keep your camera on and your face in view for the whole exam.',
    sw: 'Weka kamera yako ikiwa imewashwa na uso wako uonekane kwa muda wote wa mtihani.',
  },
  'step.camera_optional': {
    en: 'Your camera may be on during the exam.',
    sw: 'Kamera yako inaweza kuwa imewashwa wakati wa mtihani.',
  },
  'step.screen': {
    en: 'You will share your whole screen. Close other programs and notifications first.',
    sw: 'Utashiriki skrini yako yote. Funga programu nyingine na arifa kwanza.',
  },
  'step.second_camera': {
    en: 'You will connect a phone as a second camera so your desk and hands can be seen.',
    sw: 'Utaunganisha simu kama kamera ya pili ili meza yako na mikono yako vionekane.',
  },
  'step.audio': {
    en: 'Your microphone will be on to detect speech in the room.',
    sw: 'Maikrofoni yako itakuwa imewashwa ili kutambua mazungumzo ndani ya chumba.',
  },
  'step.seb': {
    en: 'You must use Safe Exam Browser. The exam will not open in an ordinary browser.',
    sw: 'Lazima utumie Safe Exam Browser. Mtihani hautafunguka katika kivinjari cha kawaida.',
  },
  'step.problems': {
    en: 'If something goes wrong with your computer or connection, use "I have a problem" in the exam. Your answers are saved as you go.',
    sw: 'Ikiwa kitu kitaenda vibaya na kompyuta au mtandao wako, tumia "Nina tatizo" ndani ya mtihani. Majibu yako huhifadhiwa unapoendelea.',
  },
  'section.before': { en: 'Before you start', sw: 'Kabla ya kuanza' },
  'section.monitoring': {
    en: 'What will be watched or recorded',
    sw: 'Kinachoangaliwa au kurekodiwa',
  },
  'section.browser': { en: 'The exam browser', sw: 'Kivinjari cha mtihani' },
  'section.during': { en: 'During the exam', sw: 'Wakati wa mtihani' },
  'section.problems': { en: 'If something goes wrong', sw: 'Ikiwa kitu kitaenda vibaya' },
  'section.finish': { en: 'When you finish', sw: 'Utakapomaliza' },
  'during.1': {
    en: 'Your clock is kept by the server, so a slow computer cannot cost you time.',
    sw: 'Saa yako inatunzwa na seva, kwa hivyo kompyuta polepole haiwezi kukupotezea muda.',
  },
  'during.2': {
    en: 'Stay in view of the camera and do not leave the exam page unless you are told you may.',
    sw: 'Baki ndani ya mwonekano wa kamera na usiondoke kwenye ukurasa wa mtihani isipokuwa umeambiwa unaweza.',
  },
  'during.3': {
    en: 'A message from an invigilator is a request for you to act or reply. It is not an accusation.',
    sw: 'Ujumbe kutoka kwa msimamizi ni ombi la wewe kuchukua hatua au kujibu. Si shutuma.',
  },
  'finish.1': {
    en: 'Check your answers on the review page, then submit. You will get a receipt with a code.',
    sw: 'Hakiki majibu yako kwenye ukurasa wa mapitio, kisha wasilisha. Utapata risiti yenye msimbo.',
  },
  'finish.2': {
    en: 'Keep the receipt. It proves that your answers were received, and when.',
    sw: 'Hifadhi risiti. Inathibitisha kuwa majibu yako yalipokelewa, na lini.',
  },
  'before.1': {
    en: 'Charge your computer or plug it in, and close programs you do not need.',
    sw: 'Chaji kompyuta yako au iunganishe kwenye umeme, na funga programu usizohitaji.',
  },
  'before.2': {
    en: 'Tell the examinations office before the exam if an arrangement agreed for you is missing.',
    sw: 'Ijulishe ofisi ya mitihani kabla ya mtihani ikiwa mpangilio uliokubaliwa kwa ajili yako haupo.',
  },
  'consent.camera': {
    en: 'Video or still pictures from your camera',
    sw: 'Video au picha tulivu kutoka kwa kamera yako',
  },
  'consent.camera.why': {
    en: 'To check that the person taking the exam is you and that you are alone',
    sw: 'Ili kuthibitisha kuwa mtu anayefanya mtihani ni wewe na kwamba uko peke yako',
  },
  'consent.screen': { en: 'Your screen', sw: 'Skrini yako' },
  'consent.screen.why': {
    en: 'To check that only permitted material is used',
    sw: 'Ili kuthibitisha kuwa nyenzo zinazoruhusiwa pekee ndizo zinatumika',
  },
  'consent.audio': {
    en: 'Sound level and, if speech is detected, a short recording',
    sw: 'Kiwango cha sauti na, ikiwa mazungumzo yatatambuliwa, rekodi fupi',
  },
  'consent.audio.why': {
    en: 'To notice other voices in the room',
    sw: 'Ili kutambua sauti nyingine ndani ya chumba',
  },
  'consent.second': { en: 'Video from a second camera', sw: 'Video kutoka kwa kamera ya pili' },
  'consent.second.why': {
    en: 'To see your desk and hands',
    sw: 'Ili kuona meza yako na mikono yako',
  },
  'consent.technical': {
    en: 'Technical information (browser, connection, when you were active)',
    sw: 'Taarifa za kiufundi (kivinjari, muunganisho, ulipokuwa unatumia)',
  },
  'consent.technical.why': {
    en: 'To run the exam and help if something fails',
    sw: 'Ili kuendesha mtihani na kusaidia ikiwa kitu kitashindwa',
  },
  'consent.who': {
    en: 'Authorised invigilators and reviewers of your institution, each time for a stated reason. Every viewing is logged.',
    sw: 'Wasimamizi na wakaguzi walioidhinishwa wa taasisi yako, kila mara kwa sababu iliyotajwa. Kila kutazama kunarekodiwa.',
  },
  'consent.automated': {
    en: 'Software may flag moments for a person to look at. It never decides anything: only a trained person can reach a finding, and you can respond before one is made.',
    sw: 'Programu inaweza kutia alama nyakati ili mtu azitazame. Haiamui chochote: ni mtu aliyefunzwa pekee anayeweza kufikia uamuzi, na unaweza kujibu kabla ya uamuzi kutolewa.',
  },
  'consent.no_automated': {
    en: 'No automated flagging is used for your attempt.',
    sw: 'Hakuna utiaji alama wa kiotomatiki unaotumika kwa jaribio lako.',
  },
  'rights.1': {
    en: 'See the information held about you',
    sw: 'Kuona taarifa zinazoshikiliwa kukuhusu',
  },
  'rights.2': { en: 'Ask for a correction', sw: 'Kuomba marekebisho' },
  'rights.3': {
    en: 'Explain any concern raised about your attempt',
    sw: 'Kueleza wasiwasi wowote uliotolewa kuhusu jaribio lako',
  },
  'rights.4': { en: 'Appeal a finding', sw: 'Kukata rufaa dhidi ya uamuzi' },
  'rights.5': {
    en: 'Complain to the Office of the Data Protection Commissioner',
    sw: 'Kulalamika kwa Ofisi ya Kamishna wa Ulinzi wa Data',
  },
};

const REVERSE = new Map(Object.entries(ENTRIES).map(([key, v]) => [v.en, key]));

export default defineService(
  {
    code: 'PRO-G2-CAN-102',
    key: 'g2CanTranslations',
    name: 'Kiswahili Candidate Wording',
    status: 'built',
    limitations:
      'The Kiswahili text is a working translation written for this batch. It has not been reviewed by a College translator, and the API reports reviewed: false so the page can say so. English remains the official text.',
  },
  () => ({
    langs: LANGS,
    /** One entry in the requested language, falling back to English. */
    t(key, lang = 'en') {
      const e = ENTRIES[key];
      if (!e) return null;
      return lang === 'sw' ? e.sw || e.en : e.en;
    },
    /** Both languages for one entry, or null when the key is unknown. */
    both(key) {
      const e = ENTRIES[key];
      return e ? { en: e.en, sw: e.sw || null } : null;
    },
    /** Looks up the Kiswahili text for an English sentence the server produced. Unknown sentences come back unchanged with translated: false. */
    translateText(english, lang = 'en') {
      if (lang !== 'sw') return { text: english, translated: false, lang: 'en' };
      const key = REVERSE.get(english);
      if (!key) return { text: english, translated: false, lang: 'en' };
      return { text: ENTRIES[key].sw, translated: true, lang: 'sw', key };
    },
    /** The whole catalogue for one language, so a page can translate offline. */
    catalogue(lang = 'en') {
      if (!LANGS.includes(lang))
        throw badRequest('lang must be en or sw', { fields: ['lang'] }, 'field_invalid');
      const out = {};
      for (const [key, v] of Object.entries(ENTRIES))
        out[key] = lang === 'sw' ? v.sw || v.en : v.en;
      return {
        lang,
        entries: out,
        reviewed: false,
        note:
          lang === 'sw'
            ? 'Kiswahili wording is awaiting review by a College translator. English is the official text.'
            : null,
      };
    },
    missing() {
      return Object.entries(ENTRIES)
        .filter(([, v]) => !v.sw)
        .map(([k]) => k);
    },
    keys: () => Object.keys(ENTRIES),
  }),
);
