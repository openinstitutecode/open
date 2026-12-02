import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  put,
  nowIso,
  text,
  loadExam,
  badRequest,
  conflict,
  audit,
  ms,
  marks,
  LIVE,
  asJson,
} from './_g3.js';

const KEYS = [
  { key: 'no_live_sessions', label: 'Nobody is still sitting the exam', waivable: false },
  { key: 'no_open_alerts', label: 'Every alert has been looked at', waivable: true },
  { key: 'no_open_escalations', label: 'Every escalation is resolved', waivable: false },
  { key: 'no_open_interruptions', label: 'No interruption is still open', waivable: false },
  { key: 'no_pending_pause', label: 'No pause request is waiting', waivable: false },
  { key: 'no_unaccepted_handover', label: 'Every handover was accepted', waivable: true },
  { key: 'incidents_triaged', label: 'Every incident opened today has a triage', waivable: true },
  { key: 'window_closed', label: 'The exam window has closed', waivable: true },
];

export default defineService(
  {
    code: 'PRO-G3-DSK-264',
    key: 'g3SupSignoff',
    name: 'End-of-Exam Supervisor Sign-Off',
    status: 'ui_untested',
    limitations:
      "Checks the desk's records. A check marked waivable can be signed off with a written reason; the others must be true. Signing off does not close any session or case.",
  },
  (ctx) => {
    async function checks(p, examId) {
      const exam = await loadExam(ctx, p, examId);
      const ids = await rows(
        ctx,
        'SELECT id, state FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2',
        [examId, p.inst],
      );
      const sids = ids.map((s) => s.id);
      const n = async (sql, extra = []) =>
        sids.length
          ? Number((await one(ctx, sql.replace('@IDS', marks(sids, 1)), [...sids, ...extra])).n)
          : 0;
      const out = {
        no_live_sessions: ids.filter((s) => LIVE.includes(s.state)).length,
        no_open_alerts: await n(
          "SELECT COUNT(*) AS n FROM proctoring_alerts WHERE status='open' AND session_id IN (@IDS)",
        ),
        no_open_escalations: await n(
          "SELECT COUNT(*) AS n FROM b8_escalations WHERE status<>'resolved' AND session_id IN (@IDS)",
        ),
        no_open_interruptions: await n(
          'SELECT COUNT(*) AS n FROM session_interruptions WHERE ended_at IS NULL AND session_id IN (@IDS)',
        ),
        no_pending_pause: await n(
          "SELECT COUNT(*) AS n FROM pause_requests WHERE status='pending' AND session_id IN (@IDS)",
        ),
        no_unaccepted_handover: Number(
          (
            await one(
              ctx,
              'SELECT COUNT(*) AS n FROM g3_handovers WHERE accepted_at IS NULL AND (exam_id=$1 OR exam_id IS NULL)',
              [examId],
            )
          ).n,
        ),
        incidents_triaged: sids.length
          ? Number(
              (
                await one(
                  ctx,
                  `SELECT COUNT(*) AS n FROM proctoring_incidents i WHERE i.session_id IN (${marks(sids)}) AND NOT EXISTS (SELECT 1 FROM b8_triage t WHERE t.incident_id=i.id)`,
                  sids,
                )
              ).n,
            )
          : 0,
        window_closed: ms(exam.closes_at) > ctx.clock.now() ? 1 : 0,
      };
      return KEYS.map((k) => ({ ...k, outstanding: out[k.key], ok: out[k.key] === 0 }));
    }
    return {
      async readiness(p, examId) {
        need(ctx, p, 'oversight.view');
        const list = await checks(p, examId);
        const signed = await one(ctx, 'SELECT * FROM g3_exam_signoffs WHERE exam_id=$1', [examId]);
        const blocking = list.filter((c) => !c.ok && !c.waivable);
        const waivable = list.filter((c) => !c.ok && c.waivable);
        return {
          examId,
          checks: list,
          canSign: !signed && blocking.length === 0,
          blockedBy: blocking.map((c) => c.label),
          needsWaiver: waivable.map((c) => c.key),
          signedOff: signed && {
            by: signed.actor,
            at: signed.at,
            note: signed.note,
            waived: asJson(signed.waived, []),
          },
        };
      },

      async sign(p, examId, { note = null, waive = {} } = {}) {
        need(ctx, p, 'oversight.view');
        const r = await this.readiness(p, examId);
        if (r.signedOff) throw conflict('This exam is already signed off.', 'already_signed');
        if (r.blockedBy.length)
          throw conflict(`Cannot sign off yet: ${r.blockedBy.join('; ')}.`, 'sign_blocked');
        const waived = [];
        for (const key of r.needsWaiver) {
          const why = String(waive?.[key] || '').trim();
          if (why.length < 15)
            throw badRequest(
              `Give a reason of at least 15 characters for: ${KEYS.find((k) => k.key === key).label}`,
              { fields: [`waive.${key}`] },
              'waiver_reason',
            );
          waived.push({ key, reason: why });
        }
        const id = await put(ctx, 'g3_exam_signoffs', {
          exam_id: examId,
          actor: p.userRef,
          checks: r.checks.map((c) => ({ key: c.key, ok: c.ok, outstanding: c.outstanding })),
          waived,
          note: text(note, 'note', { required: false, max: 500 }) || null,
          at: nowIso(ctx),
        });
        await audit(ctx, p, 'desk.exam_signoff', 'exam', examId, { waived: waived.length });
        return { id, signed: true, waived };
      },
    };
  },
);
