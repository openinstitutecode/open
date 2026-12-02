import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound } from '../../kernel/errors.js';
import { j, ms, pj, uuid } from '../../kernel/util.js';

const RATINGS = ['competent', 'not_yet_competent', 'not_observed'];

export default defineService(
  { code: 'PRO-INTG-009', key: 'practicalAssessment', name: 'Practical Assessment Integration', status: 'built' },
  (ctx) => ({
    async load(principal, id) {
      const p = (await ctx.db.query('SELECT * FROM practical_assessments WHERE id=$1 AND institution_id=$2', [id, principal.inst])).rows[0];
      if (!p) throw notFound('practical assessment not found');
      await ctx.svc.rbac.authorize(principal, 'practical.assess', { sessionId: p.session_id });
      return p;
    },
    /** A competency assessment of one candidate at one station, with named units (e.g. CDACC elements/performance criteria). */
    async create(principal, { sessionId, assessmentRef, station, units, assessor }) {
      await ctx.svc.rbac.authorize(principal, 'practical.assess', { sessionId });
      if (!assessmentRef || !station) throw badRequest('assessmentRef and station required');
      if (!Array.isArray(units) || !units.length || units.length > 60 || units.some((u) => !u?.ref || !u?.title) || new Set(units.map((u) => u.ref)).size !== units.length) throw badRequest('units must be 1-60 entries with unique ref and a title');
      const s = (await ctx.db.query('SELECT institution_id, state FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      if (!s || s.institution_id !== principal.inst) throw forbidden('Session outside your institution');
      const who = assessor || principal.userRef;
      const id = uuid();
      try { await ctx.db.query("INSERT INTO practical_assessments (id, institution_id, session_id, assessment_ref, station, competency_units, assessor, status, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,'planned',$8,$8)", [id, principal.inst, sessionId, assessmentRef, station, j(units), who, ctx.nowIso()]); }
      catch (e) { if (ctx.db.isUniqueViolation(e)) throw conflict('This assessment already exists for the session', 'exists'); throw e; }
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'practical.create', targetType: 'session', targetId: sessionId, details: { id, assessmentRef, station, assessor: who } });
      return { id, status: 'planned', assessor: who };
    },
    /** Observations are appended, never edited: a changed rating is a new row and the history stays. Only the named assessor (or a supervisor) records. */
    async observe(principal, id, { unitRef, rating, note = null, evidenceId = null }) {
      const p = await this.load(principal, id);
      if (p.status === 'signed_off') throw conflict('Assessment is signed off', 'signed_off');
      if (p.assessor !== principal.userRef && !principal.roles.includes('supervisor')) throw forbidden('Only the assigned assessor or a supervisor can record observations');
      if (!pj(p.competency_units).some((u) => u.ref === unitRef)) throw badRequest('unknown unitRef');
      if (!RATINGS.includes(rating)) throw badRequest(`rating must be one of ${RATINGS.join(', ')}`);
      if (rating === 'not_yet_competent' && !String(note || '').trim()) throw badRequest('A not-yet-competent rating needs a written reason');
      if (evidenceId) { const e = (await ctx.db.query('SELECT session_id FROM proctoring_evidence WHERE id=$1', [evidenceId])).rows[0]; if (!e || e.session_id !== p.session_id) throw badRequest('evidenceId must belong to the same session'); }
      await ctx.db.query('INSERT INTO practical_observations (id, practical_id, unit_ref, rating, note, evidence_id, recorded_by, observed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [uuid(), id, unitRef, rating, note ? String(note).slice(0, 1000) : null, evidenceId, principal.userRef, ctx.nowIso()]);
      if (p.status === 'planned') await ctx.db.query("UPDATE practical_assessments SET status='in_progress', updated_at=$1 WHERE id=$2", [ctx.nowIso(), id]);
      return { recorded: true };
    },
    async latestRatings(id) {
      const rows = (await ctx.db.query('SELECT unit_ref, rating, observed_at FROM practical_observations WHERE practical_id=$1 ORDER BY observed_at, id', [id])).rows;
      const m = new Map(); for (const r of rows) m.set(r.unit_ref, r.rating); return m;
    },
    async complete(principal, id) {
      const p = await this.load(principal, id);
      if (!['planned', 'in_progress'].includes(p.status)) throw conflict(`Assessment is ${p.status}`, 'bad_state');
      const latest = await this.latestRatings(id); const units = pj(p.competency_units);
      const open = units.filter((u) => !latest.has(u.ref) || latest.get(u.ref) === 'not_observed').map((u) => u.ref);
      if (open.length) throw conflict(`Units not yet observed: ${open.join(', ')}`, 'units_unobserved', { open });
      const outcome = units.every((u) => latest.get(u.ref) === 'competent') ? 'competent' : 'not_yet_competent';
      await ctx.db.query("UPDATE practical_assessments SET status='completed', outcome=$1, updated_at=$2 WHERE id=$3", [outcome, ctx.nowIso(), id]);
      return { outcome, status: 'completed' };
    },
    /** Four-eyes: someone other than the assessor signs. The registrar receives a RECOMMENDATION event; this service never writes a grade. */
    async signOff(principal, id, { statement }) {
      const p = await this.load(principal, id);
      if (p.status !== 'completed') throw conflict('Complete the assessment first', 'bad_state');
      if (p.assessor === principal.userRef) throw forbidden('The assessor cannot sign off their own assessment');
      if (!principal.roles.some((r) => ['supervisor', 'exam_officer'].includes(r))) throw forbidden('Sign-off needs a supervisor or examination officer');
      if (!String(statement || '').trim()) throw badRequest('statement required');
      await ctx.db.query("UPDATE practical_assessments SET status='signed_off', signed_off_by=$1, updated_at=$2 WHERE id=$3", [principal.userRef, ctx.nowIso(), id]);
      const audit = await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'practical.sign_off', targetType: 'session', targetId: p.session_id, details: { id, outcome: p.outcome } });
      await ctx.svc.webhooks.enqueue({ payload: { type: 'practical_outcome_recommendation', sessionId: p.session_id, assessmentRef: p.assessment_ref, outcome: p.outcome, recommendationOnly: true, auditRef: audit?.seq ?? null }, idempotencyKey: `practical:${id}` });
      return { status: 'signed_off', outcome: p.outcome };
    },
    async view(principal, id) {
      const p = await this.load(principal, id);
      const obs = (await ctx.db.query('SELECT * FROM practical_observations WHERE practical_id=$1 ORDER BY observed_at, id', [id])).rows;
      const latest = await this.latestRatings(id);
      return { id, sessionId: p.session_id, assessmentRef: p.assessment_ref, station: p.station, assessor: p.assessor, status: p.status, outcome: p.outcome, signedOffBy: p.signed_off_by,
        units: pj(p.competency_units).map((u) => ({ ...u, rating: latest.get(u.ref) || 'not_observed' })), history: obs.map((o) => ({ unitRef: o.unit_ref, rating: o.rating, note: o.note, evidenceId: o.evidence_id, by: o.recorded_by, at: ms(o.observed_at) })) };
    },
  }),
);
