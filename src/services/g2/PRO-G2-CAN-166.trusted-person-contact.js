import { defineService } from '../../kernel/define.js';
import {
  badRequest,
  conflict,
  notFound,
  oneScoped,
  need,
  audit,
  put,
  insert,
  one,
  nowIso,
  text,
} from './_g2.js';

const PHONE = /^\+?[0-9][0-9 ()-]{7,17}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export default defineService(
  {
    code: 'PRO-G2-CAN-166',
    key: 'g2CanEmergencyContact',
    name: 'Trusted-Person Emergency Contact',
    status: 'ui_untested',
    limitations:
      "Stores one contact with the candidate's consent and lets assigned staff read it with a stated reason, logged. It does not call or message the person: staff do that themselves. Not verified that the number belongs to the named person.",
  },
  (ctx) => ({
    async get(p) {
      const r = await one(ctx, 'SELECT * FROM g2_emergency_contacts WHERE student_ref=$1', [
        p.studentRef,
      ]);
      return r
        ? {
            saved: true,
            name: r.name,
            relationship: r.relationship,
            phone: r.phone,
            email: r.email || '',
            consent: !!Number(r.consent),
            updatedAt: r.updated_at,
          }
        : { saved: false, name: '', relationship: '', phone: '', email: '', consent: false };
    },

    async save(p, { name, relationship, phone, email, consent } = {}) {
      if (!consent)
        throw conflict(
          'Please confirm the person knows you named them and agrees to be contacted.',
          'consent_required',
        );
      const n = text(name, 'name', { min: 2, max: 80 });
      const rel = text(relationship, 'relationship', { min: 2, max: 40 });
      const ph = text(phone, 'phone', { max: 24 });
      if (!PHONE.test(ph))
        throw badRequest(
          'Enter a phone number such as +254 712 345 678',
          { fields: ['phone'] },
          'field_invalid',
        );
      const em = text(email, 'email', { required: false, max: 254 });
      if (em && !EMAIL.test(em))
        throw badRequest(
          'Enter an email address like name@example.com',
          { fields: ['email'] },
          'field_invalid',
        );
      const now = nowIso(ctx);
      const prior = await one(
        ctx,
        'SELECT student_ref FROM g2_emergency_contacts WHERE student_ref=$1',
        [p.studentRef],
      );
      if (prior)
        await ctx.db.query(
          'UPDATE g2_emergency_contacts SET name=$1, relationship=$2, phone=$3, email=$4, consent=1, consent_at=$5, updated_at=$5 WHERE student_ref=$6',
          [n, rel, ph, em || null, now, p.studentRef],
        );
      else
        await insert(ctx, 'g2_emergency_contacts', {
          student_ref: p.studentRef,
          institution_id: p.inst,
          name: n,
          relationship: rel,
          phone: ph,
          email: em || null,
          consent: 1,
          consent_at: now,
          updated_at: now,
        });
      return this.get(p);
    },

    async remove(p) {
      const r = await ctx.db.query('DELETE FROM g2_emergency_contacts WHERE student_ref=$1', [
        p.studentRef,
      ]);
      return { removed: r.rowCount > 0 };
    },

    /** Staff read the contact during an interruption. A reason is required and every read is logged and shown to the candidate. */
    async forStaff(p, sessionId, { reason } = {}) {
      need(ctx, p, 'live.board.view');
      const s = await oneScoped(ctx, p, sessionId);
      if (!['active', 'paused', 'locked', 'disconnected'].includes(s.state))
        throw conflict(
          'The contact can be read only while the session is running or interrupted.',
          'session_state',
        );
      const why = text(reason, 'reason', { min: 10, max: 300 });
      const r = await one(ctx, 'SELECT * FROM g2_emergency_contacts WHERE student_ref=$1', [
        s.student_ref,
      ]);
      if (!r) throw notFound('This candidate has not named a trusted person');
      await put(ctx, 'g2_emergency_contact_reads', {
        student_ref: s.student_ref,
        session_id: sessionId,
        actor: p.userRef,
        reason: why,
        at: nowIso(ctx),
      });
      await audit(ctx, p, 'emergency_contact.read', 'session', sessionId, {});
      return { name: r.name, relationship: r.relationship, phone: r.phone, email: r.email || null };
    },

    async reads(p) {
      const list = await ctx.db.query(
        'SELECT session_id, reason, at FROM g2_emergency_contact_reads WHERE student_ref=$1 ORDER BY at DESC',
        [p.studentRef],
      );
      return {
        items: list.rows.map((x) => ({ sessionId: x.session_id, reason: x.reason, at: x.at })),
      };
    },
  }),
);
