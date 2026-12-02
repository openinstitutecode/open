import { defineService } from '../../kernel/define.js';
import { need, rows, count } from './_util.js';

export default defineService(
  { code: 'PRO-B7-DB-013', key: 'b7DataReconciliation', name: 'Cross-Entity Data Reconciliation', status: 'built' },
  (ctx) => ({
    /** Pairs of records that must agree and sometimes do not: finished sessions with no submission row where a submission is expected, submissions for sessions that are not finished, event sequence gaps within a session, incidents pointing at a missing session, sealed evidence with no size, closed sessions still holding open media rooms. */
    async run(principal) {
      need(ctx, principal, 'sessions.reconcile'); const f = [];
      const a = await rows(ctx, "SELECT s.id FROM proctoring_sessions s LEFT JOIN proctoring_submissions u ON u.session_id=s.id WHERE s.state='submitted' AND u.session_id IS NULL LIMIT 200"); if (a.length) f.push({ code: 'submitted_without_submission_row', count: a.length, sample: a.slice(0, 5).map((x) => x.id) });
      const b = await rows(ctx, "SELECT s.id, s.state FROM proctoring_submissions u JOIN proctoring_sessions s ON s.id=u.session_id WHERE s.state NOT IN ('submitted','closed') LIMIT 200"); if (b.length) f.push({ code: 'submission_for_unfinished_session', count: b.length, sample: b.slice(0, 5) });
      const c = await rows(ctx, 'SELECT session_id, MIN(seq) lo, MAX(seq) hi, COUNT(*) n FROM proctoring_events GROUP BY session_id HAVING COUNT(*) <> MAX(seq) - MIN(seq) + 1 LIMIT 200'); if (c.length) f.push({ code: 'event_sequence_gap', count: c.length, sample: c.slice(0, 5).map((x) => ({ sessionId: x.session_id, lo: Number(x.lo), hi: Number(x.hi), n: Number(x.n) })) });
      const d = await rows(ctx, 'SELECT i.id FROM proctoring_incidents i LEFT JOIN proctoring_sessions s ON s.id=i.session_id WHERE s.id IS NULL LIMIT 200'); if (d.length) f.push({ code: 'incident_without_session', count: d.length, sample: d.slice(0, 5).map((x) => x.id) });
      const e = await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_evidence WHERE state='sealed' AND (size_bytes IS NULL OR sha256 IS NULL)"); if (e) f.push({ code: 'sealed_evidence_without_size_or_hash', count: e });
      const g = await rows(ctx, "SELECT r.id, r.session_id FROM media_rooms r JOIN proctoring_sessions s ON s.id=r.session_id WHERE r.state='open' AND s.state IN ('submitted','closed','terminated','abandoned') LIMIT 200"); if (g.length) f.push({ code: 'open_media_room_on_finished_session', count: g.length, sample: g.slice(0, 5).map((x) => x.id) });
      return { ok: f.length === 0, findings: f };
    },
  }),
);
