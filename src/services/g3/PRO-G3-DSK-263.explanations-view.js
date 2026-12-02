import { defineService } from '../../kernel/define.js';
import { need, incidentFor, rows, ms, eventWords, minutesOf } from './_g3.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-263',
    key: 'g3SupExplanationsView',
    name: 'Candidate Explanations Before a Finding',
    status: 'ui_untested',
    limitations:
      'Shows the explanation, attachments the candidate added (names and sizes only; the bytes are opened elsewhere), extension requests and the events the case rests on. Viewing the explanation is audited by the underlying service.',
  },
  (ctx) => ({
    async view(p, incidentId) {
      need(ctx, p, 'incident.review', 'incident.manage', 'review.workspace');
      const inc = await incidentFor(ctx, p, incidentId);
      const base = await ctx.svc.b8InvExplanations.view(p, incidentId);
      const files = await rows(
        ctx,
        'SELECT id, name, mime, size_bytes, at FROM g2_incident_files WHERE incident_id=$1 AND removed_at IS NULL ORDER BY at',
        [incidentId],
      );
      const ext = await rows(
        ctx,
        'SELECT days, reason, status, new_due_at, created_at FROM g2_deadline_extensions WHERE incident_id=$1 ORDER BY created_at',
        [incidentId],
      );
      const links = await rows(
        ctx,
        "SELECT ref_id FROM incident_links WHERE incident_id=$1 AND ref_type='event'",
        [incidentId],
      );
      const events = links.length
        ? await rows(
            ctx,
            `SELECT id, type, severity, occurred_at FROM proctoring_events WHERE id IN (${links.map((_, i) => `$${i + 1}`).join(',')}) ORDER BY occurred_at`,
            links.map((l) => l.ref_id),
          )
        : [];
      const pendingExt = ext.filter((e) => e.status === 'requested');
      return {
        ...base,
        caseNo: inc.case_no,
        classification: inc.classification,
        attachments: files.map((f) => ({
          id: f.id,
          name: f.name,
          mime: f.mime,
          sizeBytes: Number(f.size_bytes),
          at: f.at,
        })),
        extensions: ext.map((e) => ({
          days: Number(e.days),
          reason: e.reason,
          status: e.status,
          newDueAt: e.new_due_at,
          at: e.created_at,
        })),
        caseRestsOn: events.map((e) => ({
          words: eventWords(e.type),
          severity: e.severity,
          at: e.occurred_at,
        })),
        readyToDecide: !base.windowOpen && pendingExt.length === 0,
        notReadyBecause: [
          ...(base.windowOpen
            ? [`The candidate can still respond for ${minutesOf(base.remainingMs)} more minutes.`]
            : []),
          ...(pendingExt.length
            ? ['The candidate asked for more time and nobody has answered.']
            : []),
        ],
        openedAtAgeMinutes: minutesOf(ctx.clock.now() - ms(inc.created_at)),
      };
    },
  }),
);
