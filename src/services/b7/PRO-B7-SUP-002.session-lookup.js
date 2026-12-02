import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { rows } from './_util.js';
import { limited, sessionFor } from './_support.js';

export default defineService(
  { code: 'PRO-B7-SUP-002', key: 'b7SupLookup', name: 'Support Session Lookup', status: 'blackbox', limitations: 'Lookup and the limited view are tested through the API; the browser page was NOT opened in a browser.' },
  (ctx) => ({
    /** Finds sessions by id, or by candidate reference (optionally narrowed to an exam). Returns the limited view only. */
    async find(principal, { sessionId, studentRef, examId }) {
      if (sessionId) { const s = await sessionFor(ctx, principal, String(sessionId)); return { sessions: [limited(s)] }; } if (!studentRef) throw badRequest('sessionId or studentRef required'); await sessionFor(ctx, principal, 'x').catch((e) => { if (e.status === 403) throw e; });
      const r = await rows(ctx, `SELECT * FROM proctoring_sessions WHERE institution_id=$1 AND student_ref=$2 ${examId ? 'AND exam_id=$3' : ''} ORDER BY created_at DESC LIMIT 20`, examId ? [principal.inst, String(studentRef), String(examId)] : [principal.inst, String(studentRef)]); return { sessions: r.map(limited) };
    },
    async detail(principal, sessionId) {
      const s = await sessionFor(ctx, principal, sessionId); const [devices, streams, pauses, interruptions] = await Promise.all([rows(ctx, 'SELECT role,kind,status,label,bound_at FROM proctoring_devices WHERE session_id=$1 ORDER BY bound_at', [sessionId]), rows(ctx, 'SELECT kind,state,last_frame_at,lost_since FROM proctoring_streams WHERE session_id=$1', [sessionId]), rows(ctx, 'SELECT kind,status,requested_at FROM pause_requests WHERE session_id=$1 ORDER BY requested_at DESC LIMIT 5', [sessionId]), rows(ctx, 'SELECT kind,started_at,ended_at,duration_ms FROM session_interruptions WHERE session_id=$1 ORDER BY started_at DESC LIMIT 10', [sessionId])]);
      return { session: limited(s), devices, streams, pauses, interruptions };
    },
  }),
);
