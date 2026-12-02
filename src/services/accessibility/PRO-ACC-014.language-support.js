import { defineService } from '../../kernel/define.js';

const T = {
  en: { title: 'Before you start', steps: ['Close all other applications and notifications.', 'Make sure your device is plugged in and your internet connection is stable.', 'Read the notice about what is monitored, then confirm it.', 'Complete the device check. If something fails, follow the guidance shown or ask an invigilator.'], needHelp: 'Need help? Use the "Request help" button or ask an invigilator.', pause: 'If you have a technical problem, you can request a pause; the time paused is not counted against you.' },
  sw: { title: 'Kabla ya kuanza', steps: ['Funga programu na arifa zote zingine.', 'Hakikisha kifaa chako kimechomekwa kwenye umeme na mtandao wako ni thabiti.', 'Soma taarifa kuhusu kinachofuatiliwa, kisha thibitisha.', 'Kamilisha ukaguzi wa kifaa. Kitu kikishindwa, fuata maelekezo yanayoonyeshwa au muulize msimamizi.'], needHelp: 'Unahitaji msaada? Tumia kitufe cha "Omba msaada" au muulize msimamizi.', pause: 'Ukipata tatizo la kiufundi, unaweza kuomba kusitisha; muda uliosimamishwa hauhesabiwi dhidi yako.' },
};

export default defineService(
  { code: 'PRO-ACC-014', key: 'languageSupport', name: 'Language Support', status: 'blackbox',
    limitations: 'Swahili candidate-facing text exists for notices, warnings and instructions, with an English fallback. The translations have NOT been reviewed by a Swahili-speaking examiner and must be before high-stakes use.', },
  () => ({
    locales: () => Object.keys(T),
    /** Candidate pre-exam instructions in the approved locale; falls back to English and says so. */
    instructions(locale = 'en') { const l = T[locale] ? locale : 'en'; return { locale: l, requested: locale, fellBack: l !== locale, ...T[l] }; },
  }),
);
