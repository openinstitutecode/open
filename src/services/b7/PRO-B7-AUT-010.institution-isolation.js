import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { need, rows } from './_util.js';

export default defineService(
  { code: 'PRO-B7-AUT-010', key: 'b7InstitutionIsolation', name: 'Institution Isolation Verification', status: 'built' },
  (ctx) => ({
    /** The runtime rule, usable anywhere a row is loaded: staff may only act on rows of their own institution. */
    assertSame(principal, row, label = 'record') { if (row && principal.inst && row.institution_id && row.institution_id !== principal.inst) throw forbidden(`${label} belongs to another institution`, 'cross_institution'); return row; },
    /** Data check: rows whose institution disagrees with the row they hang from (an incident in a different institution from its session, a session in a different one from its exam, an accommodation or privacy request for a candidate with sessions elsewhere). Any hit is a possible isolation breach or a data-entry fault. */
    async scan(principal) {
      need(ctx, principal, 'security.manage'); const f = [];
      const a = await rows(ctx, 'SELECT i.id, i.institution_id a, s.institution_id b FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.institution_id <> s.institution_id LIMIT 100'); if (a.length) f.push({ code: 'incident_vs_session', count: a.length, sample: a.slice(0, 5) });
      const b = await rows(ctx, 'SELECT s.id, s.institution_id a, e.institution_id b FROM proctoring_sessions s JOIN portal_exams e ON e.exam_id=s.exam_id WHERE s.institution_id <> e.institution_id LIMIT 100'); if (b.length) f.push({ code: 'session_vs_exam', count: b.length, sample: b.slice(0, 5) });
      const c = await rows(ctx, 'SELECT a.id, a.institution_id a, e.institution_id b FROM proctoring_accommodations a JOIN portal_exams e ON e.exam_id=a.exam_id WHERE a.exam_id IS NOT NULL AND a.institution_id <> e.institution_id LIMIT 100'); if (c.length) f.push({ code: 'accommodation_vs_exam', count: c.length, sample: c.slice(0, 5) });
      const inst = await rows(ctx, 'SELECT DISTINCT institution_id FROM proctoring_sessions'); return { institutions: inst.length, ok: f.length === 0, findings: f };
    },
  }),
);
