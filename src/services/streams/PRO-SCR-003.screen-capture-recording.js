import { defineService } from '../../kernel/define.js';
import { badRequest, conflict } from '../../kernel/errors.js';
import { ms, pj, uuid } from '../../kernel/util.js';

const GAP_MS = 5000;

export default defineService(
  { code: 'PRO-SCR-003', key: 'screenRecording', name: 'Screen Capture Recording', status: 'blackbox',
    limitations: 'Server side is tested: only when the policy sets screen.recording, segment registration against sealed encrypted screen evidence, strict sequence numbers, idempotent re-registration, gap detection with a technical event, and a coverage manifest. The browser recorder (MediaRecorder over the shared screen, chunked upload through the existing resumable evidence upload) is written in public/proctor-client.js but has NOT been run in a real browser; codecs, memory use on long exams and tab-throttling gaps are unverified. Recordings contain whatever is on the shared surface, including personal content.' },
  (ctx) => ({
    async registerSegment(session, { evidenceId, seq, startedAt, endedAt }) {
      const s = pj(session.policy_snapshot);
      if (s.screen.mode === 'off' || s.screen.recording !== true) throw conflict('Screen recording is not enabled by this examination\'s policy', 'recording_off');
      await ctx.svc.screenConsent.assertGranted(session);
      if (!Number.isInteger(seq) || seq < 1) throw badRequest('seq must be an integer from 1');
      const a = Date.parse(startedAt), b = Date.parse(endedAt);
      if (!(b > a) || b - a > 30 * 60000) throw badRequest('segment must have startedAt before endedAt and last at most 30 minutes');
      const ev = (await ctx.db.query('SELECT * FROM proctoring_evidence WHERE id=$1 AND session_id=$2', [evidenceId, session.id])).rows[0];
      if (!ev || ev.kind !== 'screen') throw badRequest('evidenceId must be screen evidence of this session', null, 'bad_evidence');
      if (ev.state !== 'sealed') throw conflict('The recording must be fully uploaded and sealed first', 'not_sealed');
      const dup = (await ctx.db.query("SELECT * FROM recording_segments WHERE session_id=$1 AND kind='screen' AND seq=$2", [session.id, seq])).rows[0];
      if (dup) { if (dup.evidence_id === evidenceId) return { registered: true, duplicate: true }; throw conflict('That sequence number is already used by another upload', 'seq_taken'); }
      const prev = (await ctx.db.query("SELECT * FROM recording_segments WHERE session_id=$1 AND kind='screen' ORDER BY seq DESC LIMIT 1", [session.id])).rows[0];
      if (prev && seq !== Number(prev.seq) + 1) throw conflict(`Expected segment ${Number(prev.seq) + 1}`, 'seq_gap', { expected: Number(prev.seq) + 1 });
      if (!prev && seq !== 1) throw conflict('The first segment must be 1', 'seq_gap', { expected: 1 });
      let gapMs = 0;
      if (prev && a - ms(prev.ended_at) > GAP_MS) { gapMs = a - ms(prev.ended_at); await ctx.record(session.id, { type: 'recording_gap_detected', payload: { kind: 'screen', afterSeq: Number(prev.seq), gapMs } }); }
      await ctx.db.query("INSERT INTO recording_segments (id, session_id, kind, seq, evidence_id, started_at, ended_at, bytes, sha256, created_at) VALUES ($1,$2,'screen',$3,$4,$5,$6,$7,$8,$9)", [uuid(), session.id, seq, evidenceId, new Date(a).toISOString(), new Date(b).toISOString(), ev.size_bytes, ev.sha256, ctx.nowIso()]);
      return { registered: true, duplicate: false, gapMs };
    },
    async manifest(principal, sessionId) {
      await ctx.svc.rbac.authorize(principal, 'evidence.view', { sessionId });
      const segs = (await ctx.db.query("SELECT * FROM recording_segments WHERE session_id=$1 AND kind='screen' ORDER BY seq", [sessionId])).rows;
      const s = (await ctx.db.query('SELECT started_at, submitted_at, closed_at, deadline_at FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const gaps = []; let covered = 0;
      segs.forEach((g, i) => { covered += ms(g.ended_at) - ms(g.started_at); if (i && ms(g.started_at) - ms(segs[i - 1].ended_at) > GAP_MS) gaps.push({ afterSeq: Number(segs[i - 1].seq), gapMs: ms(g.started_at) - ms(segs[i - 1].ended_at) }); });
      const end = ms(s.submitted_at) ?? ms(s.closed_at) ?? ms(s.deadline_at); const active = s.started_at && end ? end - ms(s.started_at) : null;
      return { sessionId, segments: segs.map((g) => ({ seq: Number(g.seq), evidenceId: g.evidence_id, startedAt: ms(g.started_at), endedAt: ms(g.ended_at), bytes: Number(g.bytes), sha256: g.sha256 })), gaps, coveredMs: covered, activeMs: active, coverage: active ? +Math.min(1, covered / active).toFixed(3) : null };
    },
  }),
);
