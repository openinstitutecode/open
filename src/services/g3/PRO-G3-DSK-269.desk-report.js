import { defineService } from '../../kernel/define.js';
import {
  need,
  rows,
  one,
  put,
  nowIso,
  text,
  loadExam,
  conflict,
  notFound,
  audit,
  ms,
  marks,
  minutesOf,
  asJson,
  round,
  pct,
} from './_g3.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-269',
    key: 'g3SupDeskReport',
    name: 'Post-Exam Desk Report',
    status: 'ui_untested',
    limitations:
      "Numbers are counted from the records when the report is built; a draft can be rebuilt, a filed report cannot change. The notes are the supervisor's own words and are not checked.",
  },
  (ctx) => {
    async function numbers(p, examId) {
      const exam = await loadExam(ctx, p, examId);
      const sessions = await rows(
        ctx,
        'SELECT * FROM proctoring_sessions WHERE exam_id=$1 AND institution_id=$2',
        [examId, p.inst],
      );
      const ids = sessions.map((s) => s.id);
      const roster = await one(
        ctx,
        "SELECT COUNT(*) AS n FROM portal_roster WHERE exam_id=$1 AND enrolment_status='enrolled'",
        [examId],
      );
      const q = async (sql, params = []) =>
        ids.length ? rows(ctx, sql.replace('@IDS', marks(ids)), [...ids, ...params]) : [];
      const alerts = await q(
        'SELECT status, severity FROM proctoring_alerts WHERE session_id IN (@IDS)',
      );
      const interruptions = await q(
        'SELECT kind, duration_ms FROM session_interruptions WHERE session_id IN (@IDS)',
      );
      const messages = await q('SELECT acknowledged_at FROM warnings WHERE session_id IN (@IDS)');
      const esc = await q(
        'SELECT status, created_at, resolved_at FROM b8_escalations WHERE session_id IN (@IDS)',
      );
      const inc = await q(
        'SELECT classification, status FROM proctoring_incidents WHERE session_id IN (@IDS)',
      );
      const pauses = await q('SELECT status FROM pause_requests WHERE session_id IN (@IDS)');
      const groups = await rows(
        ctx,
        'SELECT cause, member_count, started_at, ended_at FROM g3_interruption_groups WHERE exam_id=$1',
        [examId],
      );
      const resolved = esc
        .filter((e) => e.resolved_at)
        .map((e) => ms(e.resolved_at) - ms(e.created_at))
        .sort((a, b) => a - b);
      const by = (list, key) =>
        list.reduce((m, x) => ({ ...m, [x[key]]: (m[x[key]] || 0) + 1 }), {});
      const started = sessions.filter((s) => s.started_at).length;
      return {
        exam: { examId, title: exam.title, opensAt: exam.opens_at, closesAt: exam.closes_at },
        candidates: {
          enrolled: Number(roster.n),
          sat: started,
          didNotStart: Math.max(0, Number(roster.n) - started),
          submitted: sessions.filter((s) => s.submitted_at).length,
          terminated: sessions.filter((s) => s.state === 'terminated').length,
        },
        alerts: {
          total: alerts.length,
          bySeverity: by(alerts, 'severity'),
          byOutcome: by(alerts, 'status'),
          stillOpen: alerts.filter((a) => a.status === 'open').length,
        },
        interruptions: {
          total: interruptions.length,
          byKind: by(interruptions, 'kind'),
          totalMinutes: minutesOf(
            interruptions.reduce((a, i) => a + Number(i.duration_ms || 0), 0),
          ),
          groupEvents: groups.map((g) => ({
            cause: g.cause,
            members: g.member_count,
            minutes: g.ended_at ? minutesOf(ms(g.ended_at) - ms(g.started_at)) : null,
          })),
        },
        messages: {
          sent: messages.length,
          acknowledgedPercent: messages.length
            ? pct(messages.filter((m) => m.acknowledged_at).length, messages.length)
            : null,
        },
        pauses: {
          requested: pauses.length,
          approved: pauses.filter((x) => x.status === 'approved').length,
          declined: pauses.filter((x) => x.status === 'denied').length,
        },
        escalations: {
          total: esc.length,
          resolved: resolved.length,
          medianResolveMinutes: resolved.length
            ? minutesOf(resolved[Math.floor(resolved.length / 2)])
            : null,
          stillOpen: esc.filter((e) => e.status !== 'resolved').length,
        },
        incidents: {
          total: inc.length,
          technical: inc.filter((i) => i.classification === 'technical').length,
          integrityConcern: inc.filter((i) => i.classification === 'integrity_concern').length,
          byStatus: by(inc, 'status'),
        },
        rate: { alertsPerSession: sessions.length ? round(alerts.length / sessions.length, 2) : 0 },
      };
    }
    const shape = (r) => ({
      id: r.id,
      examId: r.exam_id,
      by: r.actor,
      numbers: asJson(r.numbers, {}),
      notes: r.notes,
      status: r.status,
      createdAt: r.created_at,
      filedAt: r.filed_at,
    });
    return {
      /** Builds the numbers now. The latest draft's notes are carried over; nothing is saved until `save`. */
      async build(p, examId) {
        need(ctx, p, 'oversight.view', 'report.view');
        const n = await numbers(p, examId);
        const draft = await one(
          ctx,
          "SELECT * FROM g3_desk_reports WHERE exam_id=$1 AND status='draft' ORDER BY created_at DESC LIMIT 1",
          [examId],
        );
        const filed = await one(
          ctx,
          "SELECT * FROM g3_desk_reports WHERE exam_id=$1 AND status='filed' ORDER BY filed_at DESC LIMIT 1",
          [examId],
        );
        return {
          numbers: n,
          draft: draft && shape(draft),
          filed: filed && shape(filed),
          builtAt: nowIso(ctx),
        };
      },

      async save(p, examId, { notes } = {}) {
        need(ctx, p, 'oversight.view', 'report.view');
        const filed = await one(
          ctx,
          "SELECT id FROM g3_desk_reports WHERE exam_id=$1 AND status='filed'",
          [examId],
        );
        if (filed) throw conflict('A report for this exam is already filed.', 'already_filed');
        const n = await numbers(p, examId);
        const body = text(notes, 'notes', { required: false, max: 4000 });
        const draft = await one(
          ctx,
          "SELECT id FROM g3_desk_reports WHERE exam_id=$1 AND status='draft' AND actor=$2",
          [examId, p.userRef],
        );
        if (draft) {
          await ctx.db.query('UPDATE g3_desk_reports SET numbers=$1, notes=$2 WHERE id=$3', [
            JSON.stringify(n),
            body || null,
            draft.id,
          ]);
          return shape(await one(ctx, 'SELECT * FROM g3_desk_reports WHERE id=$1', [draft.id]));
        }
        const id = await put(ctx, 'g3_desk_reports', {
          exam_id: examId,
          actor: p.userRef,
          numbers: n,
          notes: body || null,
          status: 'draft',
          created_at: nowIso(ctx),
          filed_at: null,
        });
        return shape(await one(ctx, 'SELECT * FROM g3_desk_reports WHERE id=$1', [id]));
      },

      async file(p, examId) {
        need(ctx, p, 'oversight.view');
        const d = await one(
          ctx,
          "SELECT * FROM g3_desk_reports WHERE exam_id=$1 AND status='draft' AND actor=$2",
          [examId, p.userRef],
        );
        if (!d) throw notFound('Save a draft first');
        const n = await numbers(p, examId);
        if (n.alerts.stillOpen || n.escalations.stillOpen)
          throw conflict(
            `There are still ${n.alerts.stillOpen} open alert(s) and ${n.escalations.stillOpen} open escalation(s). Close them before filing.`,
            'still_open',
          );
        await ctx.db.query(
          "UPDATE g3_desk_reports SET numbers=$1, status='filed', filed_at=$2 WHERE id=$3",
          [JSON.stringify(n), nowIso(ctx), d.id],
        );
        await audit(ctx, p, 'desk.report_filed', 'exam', examId, { id: d.id });
        return shape(await one(ctx, 'SELECT * FROM g3_desk_reports WHERE id=$1', [d.id]));
      },

      /** The report as printable text, for download. */
      async text(p, examId) {
        const { numbers: n, draft, filed } = await this.build(p, examId);
        const r = filed || draft;
        const L = [];
        L.push(
          `DESK REPORT: ${n.exam.title} (${n.exam.examId})`,
          `Window: ${n.exam.opensAt} to ${n.exam.closesAt}`,
          r ? `Status: ${r.status}${r.filedAt ? ` on ${r.filedAt}` : ''}` : 'Status: not saved',
          '',
        );
        L.push(
          'CANDIDATES',
          `  Enrolled ${n.candidates.enrolled}; sat ${n.candidates.sat}; did not start ${n.candidates.didNotStart}; submitted ${n.candidates.submitted}; ended early ${n.candidates.terminated}`,
        );
        L.push(
          'ALERTS',
          `  Raised ${n.alerts.total}; still open ${n.alerts.stillOpen}`,
          ...Object.entries(n.alerts.byOutcome).map(([k, v]) => `  ${k}: ${v}`),
        );
        L.push(
          'INTERRUPTIONS',
          `  ${n.interruptions.total} recorded, ${n.interruptions.totalMinutes} minutes in all`,
          ...n.interruptions.groupEvents.map(
            (g) => `  Group event: ${g.cause.replace(/_/g, ' ')}, ${g.members} candidates`,
          ),
        );
        L.push(
          'MESSAGES AND PAUSES',
          `  Messages ${n.messages.sent}; pauses asked ${n.pauses.requested}, approved ${n.pauses.approved}, declined ${n.pauses.declined}`,
        );
        L.push(
          'ESCALATIONS AND INCIDENTS',
          `  Escalations ${n.escalations.total}; incidents ${n.incidents.total} (technical ${n.incidents.technical}, conduct concern ${n.incidents.integrityConcern})`,
        );
        if (r?.notes) L.push('', 'SUPERVISOR NOTES', r.notes);
        return { filename: `desk-report-${examId}.txt`, text: L.join('\n') };
      },
    };
  },
);
