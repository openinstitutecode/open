import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, rows, nowIso } from './_util.js';
import { UNITS } from '../../lib/service-manifest.js';
import { iso, ms } from '../../kernel/util.js';

const CONTACT = /^(\+?[0-9][0-9 -]{6,18}|[^@\s]+@[^@\s]+\.[^@\s]+)$/;

export default defineService(
  { code: 'PRO-B7-OPS-002', key: 'b7OnCall', name: 'On-Call Ownership Schedule', status: 'built' },
  (ctx) => ({
    units() { return UNITS.map((u) => u.id); },
    /** Adds an on-call shift for a service unit. Shifts for the same unit may not overlap (two people "on call" means nobody is clearly responsible), and the contact must be a phone number or e-mail address. */
    async add(principal, { unit, person, contact, startsAt, endsAt }) {
      need(ctx, principal, 'ops.manage'); if (!this.units().includes(unit)) throw badRequest('unknown unit'); if (!person || !CONTACT.test(String(contact || ''))) throw badRequest('person and a phone number or e-mail contact are required'); const s = ms(startsAt), e = ms(endsAt); if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) throw badRequest('endsAt must be after startsAt'); if (e - s > 14 * 86400000) throw badRequest('a shift may not exceed 14 days');
      const clash = await rows(ctx, 'SELECT person FROM b7_oncall WHERE unit=$1 AND starts_at < $3 AND ends_at > $2', [unit, iso(s), iso(e)]); if (clash.length) throw badRequest(`overlaps the shift of ${clash[0].person}`, null, 'shift_overlap'); const id = `oc:${unit}:${s}`; await ctx.db.query('INSERT INTO b7_oncall (id,unit,person,contact,starts_at,ends_at,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, unit, String(person).slice(0, 80), String(contact).slice(0, 80), iso(s), iso(e), principal.userRef]); return { id };
    },
    async whoIsOnCall(unit, at = ctx.clock.now()) { const r = await rows(ctx, 'SELECT person,contact,starts_at,ends_at FROM b7_oncall WHERE unit=$1 AND starts_at <= $2 AND ends_at > $2', [unit, iso(at)]); return r[0] || null; },
    async roster(at = ctx.clock.now()) { const out = []; for (const u of this.units()) out.push({ unit: u, onCall: await this.whoIsOnCall(u, at) }); return out; },
    /** Stretches in the next N days when a unit has nobody on call. Only the units that run in production as services are checked. */
    async gaps(principal, { days = 14, units = this.units().filter((u) => !['database', 'evidence-store'].includes(u)) } = {}) {
      need(ctx, principal, 'ops.manage'); const from = ctx.clock.now(), to = from + days * 86400000; const out = [];
      for (const u of units) { const sh = await rows(ctx, 'SELECT starts_at,ends_at FROM b7_oncall WHERE unit=$1 AND ends_at > $2 AND starts_at < $3 ORDER BY starts_at', [u, iso(from), iso(to)]); let cur = from; for (const s of sh) { if (ms(s.starts_at) > cur) out.push({ unit: u, from: iso(cur), to: iso(ms(s.starts_at)) }); cur = Math.max(cur, ms(s.ends_at)); } if (cur < to) out.push({ unit: u, from: iso(cur), to: iso(to) }); }
      return { days, gaps: out, covered: out.length === 0, checkedUnits: units, createdAt: nowIso(ctx) };
    },
  }),
);
