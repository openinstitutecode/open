import { defineService } from '../../kernel/define.js';
import {
  need,
  oneScoped,
  rows,
  put,
  nowIso,
  text,
  oneOfList,
  badRequest,
  tooMany,
  audit,
  MINUTE,
} from './_g3.js';

export const REASONS = [
  { code: 'checking_alert', label: 'Checking an alert', purpose: 'integrity_review' },
  {
    code: 'candidate_question',
    label: 'The candidate asked me something',
    purpose: 'technical_support',
  },
  {
    code: 'technical_problem',
    label: 'Helping with a technical problem',
    purpose: 'technical_support',
  },
  { code: 'incident_review', label: 'Preparing an incident', purpose: 'integrity_review' },
  { code: 'supervisor_request', label: 'A supervisor asked me to', purpose: 'audit' },
  { code: 'other', label: 'Another reason (explain)', purpose: 'integrity_review' },
];
const HOURLY_LIMIT = 30;

export default defineService(
  {
    code: 'PRO-G3-DSK-216',
    key: 'g3DskEvidenceGate',
    name: 'Reason-Gated Evidence Opening',
    status: 'ui_untested',
    limitations:
      'A reason is required before any evidence opens and every opening is listed for supervisors. A person can still pick a reason that is not true; the record exists so that can be noticed afterwards. Tested through the API.',
  },
  (ctx) => ({
    reasons: () => REASONS.map(({ code, label }) => ({ code, label })),

    async open(p, sessionId, evidenceId, { reasonCode, note, ip = null } = {}) {
      need(ctx, p, 'evidence.view', 'evidence.view.assigned');
      await oneScoped(ctx, p, sessionId);
      const code = oneOfList(
        reasonCode,
        REASONS.map((r) => r.code),
        'reasonCode',
      );
      const extra = text(note, 'note', {
        required: code === 'other',
        min: code === 'other' ? 10 : 1,
        max: 300,
      });
      const since = new Date(ctx.clock.now() - 60 * MINUTE).toISOString();
      const recent = await rows(ctx, 'SELECT id FROM g3_evidence_gates WHERE actor=$1 AND at>=$2', [
        p.userRef,
        since,
      ]);
      if (recent.length >= HOURLY_LIMIT)
        throw tooMany(
          `You have opened evidence ${recent.length} times in the last hour. Ask a supervisor if you need more.`,
          300,
        );
      const found = REASONS.find((r) => r.code === code);
      const label = found.label;
      const purpose = `${found.purpose}: ${extra ? `${label}. ${extra}` : label}`;
      const result = await ctx.svc.b8InvEvidence.open(p, sessionId, evidenceId, { purpose, ip });
      await put(ctx, 'g3_evidence_gates', {
        session_id: sessionId,
        evidence_id: evidenceId,
        actor: p.userRef,
        reason_code: code,
        note: extra || null,
        at: nowIso(ctx),
      });
      await audit(ctx, p, 'desk.evidence_opened', 'evidence', evidenceId, {
        sessionId,
        reason: code,
      });
      return {
        ...result,
        reason: { code, label },
        openedThisHour: recent.length + 1,
        hourlyLimit: HOURLY_LIMIT,
      };
    },

    /** Who opened evidence of this session, when and why. Staff see their own; supervisors see everyone's. */
    async trail(p, sessionId) {
      need(ctx, p, 'live.board.view');
      await oneScoped(ctx, p, sessionId);
      const all = ctx.svc.rbac.hasPermission(p, 'oversight.view');
      const list = await rows(
        ctx,
        `SELECT * FROM g3_evidence_gates WHERE session_id=$1 ${all ? '' : 'AND actor=$2'} ORDER BY at DESC LIMIT 100`,
        all ? [sessionId] : [sessionId, p.userRef],
      );
      return {
        scope: all ? 'everyone' : 'you',
        items: list.map((r) => ({
          id: r.id,
          evidenceId: r.evidence_id,
          by: r.actor,
          reasonCode: r.reason_code,
          reason: REASONS.find((x) => x.code === r.reason_code)?.label || r.reason_code,
          note: r.note,
          at: r.at,
        })),
      };
    },
  }),
);
