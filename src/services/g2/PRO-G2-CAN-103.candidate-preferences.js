import { defineService } from '../../kernel/define.js';
import {
  badRequest,
  put,
  insert,
  one,
  nowIso,
  text,
  oneOfList,
  flag,
  LANGS,
  studentOf,
} from './_g2.js';

const METHODS = ['email', 'sms', 'portal'];
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const PHONE = /^\+?[0-9][0-9 ()-]{7,17}$/;

const DEFAULTS = {
  lang: 'en',
  showBoth: false,
  largePrint: false,
  audio: false,
  contactMethod: 'portal',
  contactEmail: '',
  contactPhone: '',
  notifyDeadlines: true,
  notifyMessages: true,
  tourDone: false,
  tourStep: 0,
};

const shape = (r) => ({
  lang: r.lang,
  showBoth: !!Number(r.show_both),
  largePrint: !!Number(r.large_print),
  audio: !!Number(r.audio),
  contactMethod: r.contact_method,
  contactEmail: r.contact_email || '',
  contactPhone: r.contact_phone || '',
  notifyDeadlines: !!Number(r.notify_deadlines),
  notifyMessages: !!Number(r.notify_messages),
  tourDone: !!Number(r.tour_done),
  tourStep: Number(r.tour_step),
  updatedAt: r.updated_at,
});

export default defineService(
  {
    code: 'PRO-G2-CAN-103',
    key: 'g2CanPrefs',
    name: 'Candidate Preferences',
    status: 'built',
    limitations:
      'Preferences are stored and returned correctly. Whether an SMS or email is actually delivered depends on the channel provider configured for the institution; this service only records the choice.',
  },
  (ctx) => ({
    defaults: () => ({ ...DEFAULTS }),

    async get(p) {
      const r = await one(ctx, 'SELECT * FROM g2_cand_prefs WHERE student_ref=$1', [studentOf(p)]);
      return r ? { ...shape(r), saved: true } : { ...DEFAULTS, saved: false, updatedAt: null };
    },

    /** Saves only the fields that were sent. A contact method needs the matching contact detail. */
    async save(p, patch = {}) {
      const ref = studentOf(p);
      const current = await this.get(p);
      const next = { ...current };
      if (patch.lang !== undefined) next.lang = oneOfList(patch.lang, LANGS, 'lang');
      for (const k of ['showBoth', 'largePrint', 'audio', 'notifyDeadlines', 'notifyMessages'])
        if (patch[k] !== undefined) next[k] = !!patch[k];
      if (patch.contactMethod !== undefined)
        next.contactMethod = oneOfList(patch.contactMethod, METHODS, 'contactMethod');
      if (patch.contactEmail !== undefined) {
        const e = text(patch.contactEmail, 'contactEmail', { required: false, max: 254 });
        if (e && !EMAIL.test(e))
          throw badRequest(
            'Enter an email address like name@example.com',
            { fields: ['contactEmail'] },
            'field_invalid',
          );
        next.contactEmail = e;
      }
      if (patch.contactPhone !== undefined) {
        const ph = text(patch.contactPhone, 'contactPhone', { required: false, max: 24 });
        if (ph && !PHONE.test(ph))
          throw badRequest(
            'Enter a phone number such as +254 712 345 678',
            { fields: ['contactPhone'] },
            'field_invalid',
          );
        next.contactPhone = ph;
      }
      if (next.contactMethod === 'email' && !next.contactEmail)
        throw badRequest(
          'Add the email address we should use, or choose another contact method',
          { fields: ['contactEmail'] },
          'contact_missing',
        );
      if (next.contactMethod === 'sms' && !next.contactPhone)
        throw badRequest(
          'Add the phone number we should use, or choose another contact method',
          { fields: ['contactPhone'] },
          'contact_missing',
        );
      if (next.showBoth && next.lang !== 'sw') next.showBoth = false;
      const row = {
        lang: next.lang,
        show_both: flag(next.showBoth),
        large_print: flag(next.largePrint),
        audio: flag(next.audio),
        contact_method: next.contactMethod,
        contact_email: next.contactEmail || null,
        contact_phone: next.contactPhone || null,
        notify_deadlines: flag(next.notifyDeadlines),
        notify_messages: flag(next.notifyMessages),
        tour_done: flag(next.tourDone),
        tour_step: next.tourStep,
        updated_at: nowIso(ctx),
      };
      if (current.saved) {
        const cols = Object.keys(row);
        await ctx.db.query(
          `UPDATE g2_cand_prefs SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(', ')} WHERE student_ref=$${cols.length + 1}`,
          [...cols.map((c) => row[c]), ref],
        );
      } else {
        await insert(ctx, 'g2_cand_prefs', { student_ref: ref, institution_id: p.inst, ...row });
      }
      return this.get(p);
    },

    /** Remembers how far through the first-sign-in tour the candidate got, so it can resume or never reappear. */
    async tour(p, { step = 0, done = false } = {}) {
      const n = Number(step);
      if (!Number.isInteger(n) || n < 0 || n > 20)
        throw badRequest(
          'step must be a whole number from 0 to 20',
          { fields: ['step'] },
          'field_invalid',
        );
      const current = await this.get(p);
      if (!current.saved) await this.save(p, { lang: current.lang, contactMethod: 'portal' });
      await ctx.db.query(
        'UPDATE g2_cand_prefs SET tour_step=$1, tour_done=$2, updated_at=$3 WHERE student_ref=$4',
        [n, flag(done), nowIso(ctx), studentOf(p)],
      );
      return this.get(p);
    },

    /** Used by other services to pick the wording language for a candidate. */
    async langOf(studentRef) {
      const r = await one(ctx, 'SELECT lang FROM g2_cand_prefs WHERE student_ref=$1', [studentRef]);
      return r?.lang || 'en';
    },
  }),
);
