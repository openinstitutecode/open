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


// ── Batch G3 extras: a busier desk so every G3 page has something real to show ──
import { readyWaiting, enterOnly } from '../tests/g3-helpers.js';
const inv1 = { userRef: 'inv1', roles: ['invigilator'], inst: 'measur' };
const ready2 = await readyWaiting(t, 'S2');
await t.db.query("UPDATE proctoring_sessions SET state='waiting' WHERE id=$1", [ready2.sid]);
await t.db.query('INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)', [uid(), 'EX1', ready2.sid, 'inv1', 'sup1', iso()]);
const c3 = await startCandidate(t, { examId: 'EX1', student: 'S3' });
await t.db.query('INSERT INTO invigilator_assignments (id,exam_id,session_id,invigilator,assigned_by,assigned_at) VALUES ($1,$2,$3,$4,$5,$6)', [uid(), 'EX1', c3.sid, 'inv1', 'sup1', iso()]);
await t.db.query('INSERT INTO proctoring_alerts (id,session_id,rule_id,dedupe_key,kind,severity,title,explanation,confidence,status,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [uid(), c3.sid, 'rule.multiple_faces', uid(), 'ai_indicator', 'critical', 'More than one face', JSON.stringify({ observed_seconds: 12 }), 0.8, 'open', iso()]);
await t.db.query('INSERT INTO pause_requests (id,session_id,kind,reason,status,requested_at) VALUES ($1,$2,$3,$4,$5,$6)', [uid(), c3.sid, 'technical', 'My camera froze', 'pending', iso()]);
await t.db.query("INSERT INTO invigilator_notes (id,session_id,author,visibility,body,created_at) VALUES ($1,$2,'inv2','staff','Seed note so that inv2 is a known colleague',$3)", [uid(), c1.sid, iso()]);
await t.ctx.svc.b8InvEscalation.raise(inv1, c3.sid, { toRole: 'supervisor', reason: 'The camera keeps freezing and I cannot fix it', severity: 'normal' });
await t.ctx.svc.g2CanThreads.open({ userRef: 'S3', roles: ['candidate'], studentRef: 'S3', inst: 'measur' }, c3.sid, { kind: 'question', subject: 'Which clock counts for the time?', body: 'My laptop shows a different time to the exam screen' });

const roles = { candidate: ['S1', { student_ref: 'S1' }], candidate2: ['S2', { student_ref: 'S2', role: 'candidate' }], invigilator: ['inv1'], supervisor: ['sup1'], exam_officer: ['eo1'], reviewer: ['rev1'], support: ['sup2'], registrar: ['reg1'], admin: ['adm1'] };
const links = {};
for (const [k, [sub, extra]] of Object.entries(roles)) { const role = k === 'candidate2' ? 'candidate' : k; links[k] = t.jwt(sub, role, { amr: ['pwd', 'mfa'], ...(extra || {}) }); }
const server = http.createServer(createHandler(t.ctx));
await new Promise((r) => server.listen(port, '127.0.0.1', r));
const out = { base: `http://127.0.0.1:${port}`, examId: 'EX1', sessionId: c1.sid, sessionId3: c3.sid, sessionIdWaiting: ready2.sid, incidentId: inc, liveSession: c1.start, tokens: links };
fs.writeFileSync(process.env.DEV_OUT || '/tmp/dev-tokens.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
