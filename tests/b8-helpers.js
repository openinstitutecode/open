import crypto from 'node:crypto';
import { boot, seedExam, startCandidate } from './helpers.js';
import { upload } from './b7-helpers.js';

export const P = (u, role, extra = {}) => ({ userRef: u, roles: [role], inst: 'measur', mfa: true, ...extra });
export const adm = P('adm1', 'admin'), sup = P('sup1', 'supervisor'), inv = P('inv1', 'invigilator'), inv2 = P('inv2', 'invigilator'), rev = P('rev1', 'reviewer'), rev2 = P('rev2', 'reviewer'), eo = P('eo1', 'exam_officer'), eo2 = P('eo2', 'exam_officer');
export const cand = (ref) => ({ userRef: ref, roles: ['candidate'], studentRef: ref, inst: 'measur' });
export const iso = (t, add = 0) => new Date(t.clock.now() + add).toISOString();
export const uid = () => crypto.randomUUID();

/** A booted system with exam EX1, three enrolled candidates, S1 active and assigned to inv1. */
export async function world(x, { students = ['S1', 'S2', 'S3'], start = true } = {}) {
  const t = await boot(); x.after(t.close); await seedExam(t, { students }); const S = t.ctx.svc; let c = null;
  if (start) { c = await startCandidate(t); await t.db.query('INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)', [uid(), 'EX1', c.sid, 'inv1', 'sup1', iso(t)]); }
  return { t, S, c, sid: c?.sid, db: t.db };
}
export async function alert(w, { sid = w.sid, severity = 'medium', status = 'open', rule = 'rule.gaze', conf = 0.7, kind = 'ai_indicator', title = 'Looking away', explanation = { observed_seconds: 7 }, ageMs = 0 } = {}) {
  const id = uid(); await w.db.query('INSERT INTO proctoring_alerts (id,session_id,rule_id,dedupe_key,kind,severity,title,explanation,confidence,status,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [id, sid, rule, id, kind, severity, title, JSON.stringify(explanation), conf, status, iso(w.t, -ageMs)]); return id;
}
export async function event(w, type = 'focus_lost', { sid = w.sid, severity = 'medium', category = 'integrity' } = {}) {
  const r = await w.t.ctx.record(sid, { type, severity, category, payload: { n: 1 } }); const row = (await w.db.query('SELECT id FROM proctoring_events WHERE session_id=$1 ORDER BY seq DESC LIMIT 1', [sid])).rows[0]; return row.id;
}
export async function sealed(w, text = 'evidence-bytes') { return upload(w.c, Buffer.from(text)); }
let caseSeq = 0;
/** Inserts an incident directly so tests can put a case in any state. */
export async function incident(w, { sid = w.sid, status = 'under_review', classification = 'integrity_concern', opener = 'inv1', assignee = null, links = [], ageDays = 0, explanationDue = null, appealDue = null, finding = null } = {}) {
  const id = uid(); await w.db.query('INSERT INTO proctoring_incidents (id,institution_id,session_id,case_no,classification,status,assignee,opened_by,summary,finding,explanation_due_at,appeal_due_at,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13)', [id, 'measur', sid, `INC-T-${++caseSeq}`, classification, status, assignee, opener, 'Candidate looked away repeatedly during the exam', finding, explanationDue, appealDue, iso(w.t, -ageDays * 86400000)]);
  for (const [type, ref] of links) await w.db.query('INSERT INTO incident_links (incident_id,ref_type,ref_id) VALUES ($1,$2,$3)', [id, type, ref]); return id;
}
export async function review(w, incidentId, kind, actor, { outcome = null, rationale = 'x', role = 'reviewer', ageMs = 0 } = {}) {
  await w.db.query('INSERT INTO proctoring_incident_reviews (id,incident_id,kind,actor,actor_role,outcome,rationale,data,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [uid(), incidentId, kind, actor, role, outcome, rationale, null, iso(w.t, -ageMs)]);
}
export async function decision(w, incidentId, version, { finding = 'substantiated', consequence = 'warning', rationale = 'Reasons recorded in full for this decision.', by = 'rev1', change = null } = {}) {
  await w.db.query('INSERT INTO b5_decisions (id,incident_id,version,finding,consequence,rationale,decided_by,supersedes,change_reason,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [uid(), incidentId, version, finding, consequence, rationale, by, null, change, iso(w.t)]);
}
export const rejects = async (assert, p, status, code) => { try { await p; } catch (e) { assert.equal(e.status, status, `${e.code}: ${e.message}`); if (code) assert.equal(e.code, code); return e; } assert.fail(`expected ${status}`); };
