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

// ── Batch G6 extras: message templates, a few notifications in different states ──
await t.ctx.svc.b5NotifTemplates.ensureDefaults();
await t.ctx.svc.b5Inventory.sync('adm1');
const adm1 = { userRef: 'adm1', roles: ['admin'], inst: 'measur' };
await t.ctx.svc.b5NotifVersions.publish(adm1, { code: 'exam_reminder', locale: 'en', purpose: 'exam_reminder', subject: 'Your exam {{examId}} starts soon', body: 'Your exam {{examId}} starts at {{startsAtText}}. Check your camera and microphone before then.' }).catch(() => {});
await t.ctx.svc.b5NotifVersions.publish(adm1, { code: 'exam_reminder', locale: 'en', purpose: 'exam_reminder', subject: 'Reminder: exam {{examId}} starts soon', body: 'Your exam {{examId}} starts at {{startsAtText}}. Please check your camera, microphone and internet before then.' }).catch(() => {});
for (const [who, code, vars] of [['S1', 'submission_received', { examId: 'EX1', receipt: 'RCP-1' }], ['S2', 'technical_interruption', { reference: 'REF-9' }], ['S3', 'submission_received', { examId: 'EX1', receipt: 'RCP-3' }]]) {
  await t.ctx.svc.b5NotifOutbox.enqueue({ templateCode: code, recipientKind: 'candidate', recipientRef: who, vars, scope: `seed-${who}`, locale: 'en', sendAt: iso(60000), consent: true }).catch((e) => console.log('seed notification', e.message));
}

const roles = { candidate: ['S1', { student_ref: 'S1' }], candidate2: ['S2', { student_ref: 'S2', role: 'candidate' }], invigilator: ['inv1'], supervisor: ['sup1'], exam_officer: ['eo1'], reviewer: ['rev1'], support: ['sup2'], registrar: ['reg1'], admin: ['adm1'] };
const links = {};
for (const [k, [sub, extra]] of Object.entries(roles)) { const role = k === 'candidate2' ? 'candidate' : k; links[k] = t.jwt(sub, role, { amr: ['pwd', 'mfa'], ...(extra || {}) }); }
const handler = createHandler(t.ctx);
const demoEntries = [
  { label: 'Candidate — S1', href: `/app/g1.html#token=${links.candidate}` },
  { label: 'Candidate — S2', href: `/app/g1.html#token=${links.candidate2}` },
  { label: 'Invigilator — inv1', href: `/app/g1.html#token=${links.invigilator}` },
  { label: 'Supervisor — sup1', href: `/app/g1.html#token=${links.supervisor}` },
  { label: 'Exam officer — eo1', href: `/app/g1.html#token=${links.exam_officer}` },
  { label: 'Reviewer — rev1', href: `/app/g1.html#token=${links.reviewer}` },
  { label: 'Support — sup2', href: `/app/g1.html#token=${links.support}` },
  { label: 'Registrar — reg1', href: `/app/g1.html#token=${links.registrar}` },
  { label: 'Administrator — adm1', href: `/app/g1.html#token=${links.admin}` },
];
const featureEntries = [
  { label: 'Kiosk — candidate setup', description: 'Install steps, program status, and EX1 launch.', href: `/app/g1.html#token=${links.candidate}&amp;/candidate/kiosk` },
  { label: 'Kiosk — invigilator fleet', description: 'See EX1 kiosk health for S1, S2, and S3.', href: `/app/g1.html#token=${links.invigilator}&amp;/desk/kiosk?exam=EX1` },
  { label: 'Kiosk — administrator setup', description: 'Manage releases, prohibited apps, and exam rules.', href: `/app/g1.html#token=${links.admin}&amp;/admin/kiosk` },
  { label: 'Batch G6 — services and owners', description: 'Service ownership, health, and dependencies.', href: `/app/g1.html#token=${links.admin}&amp;/admin/platform/services` },
  { label: 'Batch G6 — database health', description: 'Readiness, schema, and database diagnostics.', href: `/app/g1.html#token=${links.admin}&amp;/admin/platform/database` },
  { label: 'Batch G6 — notifications', description: 'Message templates and queued notifications.', href: `/app/g1.html#token=${links.admin}&amp;/admin/platform/notifications` },
  { label: 'Batch G6 — operations tools', description: 'Backups, reports, and operational checks.', href: `/app/g1.html#token=${links.admin}&amp;/admin/integration/operations-tools` },
];
const demoHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>MEASUR Proctoring demo</title>
  <link rel="stylesheet" href="/app/app.css">
  <style>.demo-user{display:block;color:inherit;text-decoration:none}.demo-user strong{display:block}.demo-user span{display:block;color:var(--muted);font-size:.92rem}</style>
</head>
<body>
  <header><h1>MEASUR Proctoring</h1></header>
  <main>
    <div class="banner warn" role="note"><strong>Development demo only.</strong> This sandbox uses seeded users and temporary tokens with in-memory data. Do not use it for real examinations or production sign-in.</div>
    <section aria-labelledby="feature-heading">
      <h2 id="feature-heading">Kiosk and Batch G6 screens</h2>
      <p>Open the kiosk workflows and latest G6 administration pages directly.</p>
      <div class="grid" aria-label="Kiosk and Batch G6 shortcuts">${featureEntries.map(({ label, description, href }) => `<a class="card demo-user" href="${href}"><strong>${label}</strong><span>${description}</span></a>`).join('')}</div>
      <p>The native exam program is a separate Windows/macOS app, not part of this browser preview. A signed installer release must be published before candidates can download it.</p>
    </section>
    <section aria-labelledby="roles-heading">
      <h2 id="roles-heading">Choose a seeded demo user</h2>
      <p>Each account opens the full MEASUR workspace for that role, with seeded EX1 data where relevant.</p>
      <div class="grid" aria-label="Seeded role workspaces">${demoEntries.map(({ label, href }) => `<a class="card demo-user" href="${href}"><strong>${label}</strong><span>Open the ${label.split(' — ')[0].toLowerCase()} workspace</span></a>`).join('')}</div>
    </section>
    <p>Demo records reset when the server restarts. For production, use the institution portal and configured PostgreSQL service.</p>
  </main>
</body>
</html>`;
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/' || pathname === '/app' || pathname === '/app/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
    res.end(demoHtml);
    return;
  }
  handler(req, res);
});
await new Promise((r) => server.listen(port, '127.0.0.1', r));
const out = { base: `http://127.0.0.1:${port}`, examId: 'EX1', sessionId: c1.sid, sessionId3: c3.sid, sessionIdWaiting: ready2.sid, incidentId: inc, liveSession: c1.start, tokens: links };
fs.writeFileSync(process.env.DEV_OUT || '/tmp/dev-tokens.json', JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
