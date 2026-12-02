// Development server with seeded demo data (SQLite, in-memory). Prints a sign-in link for every role.
// Usage: node --experimental-sqlite --no-warnings scripts/dev-server.js [port]
import http from 'node:http';
import fs from 'node:fs';
import { boot, seedExam, startCandidate } from '../tests/helpers.js';
import { createHandler } from '../src/api/server.js';

const port = Number(process.argv[2] || process.env.PORT || 4300);
const t = await boot({ realClock: true });
await seedExam(t, { examId: 'EX1', students: ['S1', 'S2', 'S3', 'S4'], questions: ['q1', 'q2', 'q3'] });
const uid = () => crypto.randomUUID();
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
const c1 = await startCandidate(t, { examId: 'EX1', student: 'S1' });
await t.db.query('INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)', [uid(), 'EX1', c1.sid, 'inv1', 'sup1', iso()]);
await t.db.query('INSERT INTO proctoring_alerts (id,session_id,rule_id,dedupe_key,kind,severity,title,explanation,confidence,status,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [uid(), c1.sid, 'rule.gaze', uid(), 'ai_indicator', 'medium', 'Looking away from the screen', JSON.stringify({ observed_seconds: 7 }), 0.7, 'open', iso()]);
const inc = uid();
await t.db.query('INSERT INTO proctoring_incidents (id,institution_id,session_id,case_no,classification,status,assignee,opened_by,summary,finding,explanation_due_at,appeal_due_at,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)', [inc, 'measur', c1.sid, 'CASE-0001', 'integrity_concern', 'under_review', 'rev1', 'inv1', 'Second voice heard during the exam', null, null, null, iso(), iso()]);

const roles = { candidate: ['S1', { student_ref: 'S1' }], candidate2: ['S2', { student_ref: 'S2', role: 'candidate' }], invigilator: ['inv1'], supervisor: ['sup1'], exam_officer: ['eo1'], reviewer: ['rev1'], support: ['sup2'], registrar: ['reg1'], admin: ['adm1'] };
const links = {};
for (const [k, [sub, extra]] of Object.entries(roles)) { const role = k === 'candidate2' ? 'candidate' : k; links[k] = t.jwt(sub, role, { amr: ['pwd', 'mfa'], ...(extra || {}) }); }
const server = http.createServer(createHandler(t.ctx));
await new Promise((r) => server.listen(port, '127.0.0.1', r));
const out = { base: `http://127.0.0.1:${port}`, examId: 'EX1', sessionId: c1.sid, incidentId: inc, liveSession: c1.start, tokens: links };
fs.writeFileSync(process.env.DEV_OUT || '/tmp/dev-tokens.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
