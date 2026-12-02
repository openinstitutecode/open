import { defineService } from '../../kernel/define.js';

export const LOCALES = ['en', 'sw'];

export default defineService(
  { code: 'PRO-B5-NOT-016', key: 'b5NotifLocale', name: 'Notification Localization', status: 'built' },
  () => ({
    LOCALES,
    resolve(requested) { const l = String(requested || 'en').toLowerCase().slice(0, 2); return LOCALES.includes(l) ? l : 'en'; },
    /** Locale-aware date/time in East Africa Time. */
    formatDate(isoStr, locale = 'en', timeZone = 'Africa/Nairobi') { const d = new Date(isoStr); if (Number.isNaN(d.getTime())) return String(isoStr); return new Intl.DateTimeFormat(locale === 'sw' ? 'sw-KE' : 'en-KE', { dateStyle: 'long', timeStyle: 'short', timeZone }).format(d); },
    /** Substitutes {{var}}; any variable named *At holding an ISO date also gets a formatted *AtText twin. Unknown placeholders are left visibly unfilled (never "undefined"). */
    render(tpl, vars, locale) {
      const v = { ...vars }; for (const [k, x] of Object.entries(vars)) if (/At$/.test(k) && typeof x === 'string' && !Number.isNaN(Date.parse(x))) v[`${k}Text`] = this.formatDate(x, locale);
      const fill = (s) => s.replace(/\{\{(\w+)\}\}/g, (m, k) => (v[k] === undefined || v[k] === null ? m : String(v[k])));
      return { subject: fill(tpl.subject), body: fill(tpl.body), unfilled: [...new Set([...(fill(tpl.subject) + fill(tpl.body)).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))] };
    },
  }),
);
