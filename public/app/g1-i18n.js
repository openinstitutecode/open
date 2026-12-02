// MEASUR Proctoring frontend, Batch G1: language support (English and Kiswahili) for the shell and shared components.
// Page-level copy is English in G1 and moves into this table in a later batch (see register area FE-I18).
import { prefs } from './g1-core.js';

const EN = {
  'app.name': 'MEASUR Proctoring',
  'nav.skip': 'Skip to main content',
  'nav.menu': 'Menu',
  'nav.signOut': 'Sign out',
  'nav.settings': 'Settings',
  'nav.help': 'Help',
  'nav.home': 'Home',
  'top.online': 'Connected',
  'top.offline': 'Offline',
  'top.theme': 'Change colour theme',
  'top.language': 'Change language',
  'top.search': 'Search and jump to…',
  'offline.bar': 'You are offline. What you have typed is kept on this page and will be sent when the connection returns.',
  'session.expiring': 'Your sign-in ends in {time}. Save your work, then sign in again through the portal.',
  'session.expired': 'Your sign-in has ended.',
  'common.retry': 'Try again',
  'common.cancel': 'Cancel',
  'common.save': 'Save',
  'common.close': 'Close',
  'common.loading': 'Loading…',
  'common.none': 'None',
  'common.yes': 'Yes',
  'common.no': 'No',
  'denied.title': 'This is not part of your role',
  'denied.body': 'You are signed in as {role}. Ask your administrator if you need this area.',
  'notfound.title': 'We could not find that page',
  'notfound.body': 'The link may be old. Go back to your home page.',
  'signedout.title': 'You are signed out',
  'signedout.body': 'Open this site from the MEASUR portal to sign in again.',
  'palette.hint': 'Type to search pages. Press Enter to open.',
  'palette.none': 'No pages match.',
  'shortcuts.title': 'Keyboard shortcuts',
};
const SW = {
  'app.name': 'MEASUR Usimamizi wa Mitihani',
  'nav.skip': 'Ruka hadi maudhui makuu',
  'nav.menu': 'Menyu',
  'nav.signOut': 'Toka',
  'nav.settings': 'Mipangilio',
  'nav.help': 'Msaada',
  'nav.home': 'Mwanzo',
  'top.online': 'Imeunganishwa',
  'top.offline': 'Nje ya mtandao',
  'top.theme': 'Badilisha mandhari ya rangi',
  'top.language': 'Badilisha lugha',
  'top.search': 'Tafuta na uende…',
  'offline.bar': 'Huna mtandao. Ulichoandika kimehifadhiwa kwenye ukurasa huu na kitatumwa mtandao utakaporudi.',
  'session.expiring': 'Kuingia kwako kunaisha baada ya {time}. Hifadhi kazi yako, kisha ingia tena kupitia lango.',
  'session.expired': 'Kuingia kwako kumeisha.',
  'common.retry': 'Jaribu tena',
  'common.cancel': 'Ghairi',
  'common.save': 'Hifadhi',
  'common.close': 'Funga',
  'common.loading': 'Inapakia…',
  'common.none': 'Hakuna',
  'common.yes': 'Ndiyo',
  'common.no': 'Hapana',
  'denied.title': 'Hili si sehemu ya jukumu lako',
  'denied.body': 'Umeingia kama {role}. Muulize msimamizi wako ikiwa unahitaji sehemu hii.',
  'notfound.title': 'Hatukupata ukurasa huo',
  'notfound.body': 'Kiungo kinaweza kuwa cha zamani. Rudi ukurasa wako wa mwanzo.',
  'signedout.title': 'Umetoka',
  'signedout.body': 'Fungua tovuti hii kutoka lango la MEASUR ili uingie tena.',
  'palette.hint': 'Andika kutafuta kurasa. Bonyeza Enter kufungua.',
  'palette.none': 'Hakuna ukurasa unaolingana.',
  'shortcuts.title': 'Njia za mkato za kibodi',
};
const TABLES = { en: EN, sw: SW };
export const LANGUAGES = [{ value: 'en', label: 'English' }, { value: 'sw', label: 'Kiswahili' }];

/** t('session.expiring', { time: '2 min' }). Falls back to English, then to the key itself. */
export function t(key, vars = {}) {
  const lang = prefs.get('lang');
  const raw = TABLES[lang]?.[key] ?? EN[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (_, k) => (vars[k] === undefined ? `{${k}}` : String(vars[k])));
}
export const missingKeys = () => Object.keys(EN).filter((k) => !(k in SW));
