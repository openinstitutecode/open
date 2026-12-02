// node portal-reference/run.js  — runs the reference portal on :9090 (env: PROCTOR_URL, PROCTOR_WEBHOOK_SECRET, PORTAL_URL)
import { createPortal } from './server.js';
const url = process.env.PORTAL_URL || 'http://localhost:9090';
const now = Date.now();
const p = createPortal({ proctorUrl: process.env.PROCTOR_URL || 'http://localhost:8080', webhookSecret: process.env.PROCTOR_WEBHOOK_SECRET, issuerUrl: url,
  users: { admin: { password: 'change-me', role: 'admin', mfa: true }, inv1: { password: 'change-me', role: 'invigilator' }, s1: { password: 'change-me', role: 'candidate', studentRef: 'S1' } },
  exams: [{ examId: 'DEMO1', title: 'Demo examination', opensAt: new Date(now - 3600e3).toISOString(), closesAt: new Date(now + 86400e3).toISOString(), durationMinutes: 60, profile: 'continuous_assessment', questionRefs: ['q1', 'q2'], updatedAt: new Date(now).toISOString() }],
  rosters: { DEMO1: [{ studentRef: 'S1' }] }, contacts: { S1: { email: 'student1@example.test' } } });
await p.listen(9090); console.log('reference portal on', url, '(demo users: admin/inv1/s1, password change-me)');
