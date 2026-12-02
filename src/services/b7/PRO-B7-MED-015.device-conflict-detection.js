import { defineService } from '../../kernel/define.js';
import { need, rows } from './_util.js';

const LIVE = "('submitted','closed','terminated','abandoned')";

export default defineService(
  { code: 'PRO-B7-MED-015', key: 'b7DeviceConflicts', name: 'Device Conflict Detection', status: 'built' },
  (ctx) => ({
    /** Conflicts that suggest a shared machine, a re-used phone or a mis-bound camera. Findings are evidence for a human, not verdicts. */
    async scan(principal, { examId = null } = {}) {
      need(ctx, principal, 'session.view'); const f = []; const ex = examId ? ' AND s.exam_id = $1' : ''; const p = examId ? [examId] : [];
      for (const r of await rows(ctx, `SELECT d.fingerprint_hash h, COUNT(DISTINCT s.student_ref) n, MIN(s.student_ref) a, MAX(s.student_ref) b FROM proctoring_devices d JOIN proctoring_sessions s ON s.id=d.session_id WHERE d.status='active' AND d.fingerprint_hash IS NOT NULL AND s.state NOT IN ${LIVE}${ex} GROUP BY d.fingerprint_hash HAVING COUNT(DISTINCT s.student_ref) > 1`, p))
        f.push({ kind: 'same_device_two_candidates', severity: 'high', fingerprint: String(r.h).slice(0, 12), candidates: Number(r.n) });
      for (const r of await rows(ctx, `SELECT d.session_id sid, d.role role, COUNT(*) n FROM proctoring_devices d JOIN proctoring_sessions s ON s.id=d.session_id WHERE d.status='active' AND s.state NOT IN ${LIVE}${ex} GROUP BY d.session_id, d.role HAVING COUNT(*) > 1`, p))
        f.push({ kind: 'two_active_devices_same_role', severity: 'medium', sessionId: r.sid, role: r.role, devices: Number(r.n) });
      for (const r of await rows(ctx, `SELECT a.session_id sid, a.label label FROM proctoring_devices a JOIN proctoring_devices b ON a.session_id=b.session_id AND a.label=b.label AND a.id<>b.id AND a.role='primary' AND b.role='secondary_camera' JOIN proctoring_sessions s ON s.id=a.session_id WHERE a.status='active' AND b.status='active' AND a.label IS NOT NULL AND s.state NOT IN ${LIVE}${ex}`, p))
        f.push({ kind: 'same_label_primary_and_secondary', severity: 'medium', sessionId: r.sid, label: r.label });
      for (const r of await rows(ctx, `SELECT d.id id, d.session_id sid FROM proctoring_devices d JOIN proctoring_sessions s ON s.id=d.session_id WHERE d.status='replaced' AND d.replaced_by IS NULL AND s.state NOT IN ${LIVE}${ex}`, p)) f.push({ kind: 'replaced_without_successor', severity: 'low', sessionId: r.sid, deviceId: r.id });
      return { findings: f, counts: f.reduce((a, x) => ({ ...a, [x.kind]: (a[x.kind] || 0) + 1 }), {}) };
    },
  }),
);
