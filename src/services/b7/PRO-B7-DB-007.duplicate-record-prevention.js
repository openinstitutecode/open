import { defineService } from '../../kernel/define.js';
import { need, rows } from './_util.js';

const LIVE = "('submitted','closed','terminated','abandoned')";
const CHECKS = [
  { id: 'open_session_per_candidate_exam', sql: `SELECT exam_id, student_ref, COUNT(*) AS n FROM proctoring_sessions WHERE state NOT IN ${LIVE} GROUP BY exam_id, student_ref HAVING COUNT(*) > 1`, why: 'a candidate should hold one unfinished session per exam' },
  { id: 'attempt_number_unique', sql: 'SELECT exam_id, student_ref, attempt_no, COUNT(*) AS n FROM proctoring_sessions GROUP BY exam_id, student_ref, attempt_no HAVING COUNT(*) > 1', why: 'attempt numbers must not repeat' },
  { id: 'one_submission_per_session', sql: 'SELECT session_id, COUNT(*) AS n FROM proctoring_submissions GROUP BY session_id HAVING COUNT(*) > 1', why: 'a session submits once' },
  { id: 'open_incident_per_session_class', sql: "SELECT session_id, classification, COUNT(*) AS n FROM proctoring_incidents WHERE status NOT IN ('closed') GROUP BY session_id, classification HAVING COUNT(*) > 1", why: 'one open case per session and classification' },
  { id: 'active_device_per_role', sql: "SELECT session_id, role, COUNT(*) AS n FROM proctoring_devices WHERE status='active' AND role='primary' GROUP BY session_id, role HAVING COUNT(*) > 1", why: 'one active primary device per session' },
  { id: 'duplicate_roster_rows', sql: 'SELECT exam_id, student_ref, COUNT(*) AS n FROM portal_roster GROUP BY exam_id, student_ref HAVING COUNT(*) > 1', why: 'roster entries are unique' },
  { id: 'open_assignment_per_session', sql: 'SELECT session_id, COUNT(*) AS n FROM invigilator_assignments WHERE ended_at IS NULL GROUP BY session_id HAVING COUNT(*) > 1', why: 'a session has one current invigilator' },
];

export default defineService(
  { code: 'PRO-B7-DB-007', key: 'b7DuplicateRecords', name: 'Duplicate-Record Detection', status: 'built' },
  (ctx) => ({
    checks() { return CHECKS.map(({ id, why }) => ({ id, why })); },
    /** Runs each logical-uniqueness check that the schema cannot express as a plain unique index (they depend on state). Returns the offending groups. */
    async scan(principal) { need(ctx, principal, 'ops.manage'); const found = []; for (const c of CHECKS) { const r = await rows(ctx, c.sql); if (r.length) found.push({ check: c.id, why: c.why, groups: r.length, sample: r.slice(0, 5).map((x) => ({ ...x, n: Number(x.n) })) }); } return { ok: found.length === 0, checked: CHECKS.length, duplicates: found }; },
  }),
);
