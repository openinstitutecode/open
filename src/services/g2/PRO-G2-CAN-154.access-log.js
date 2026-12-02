import { defineService } from '../../kernel/define.js';
import { rows, ms } from './_g2.js';

const ROLE = {
  candidate: 'You',
  invigilator: 'Invigilator',
  reviewer: 'Reviewer',
  integrity_officer: 'Integrity officer',
  exam_officer: 'Examinations officer',
  institution_admin: 'Administrator',
  data_protection_officer: 'Data protection officer',
  auditor: 'Auditor',
};
const ACTION = {
  view: 'Looked at',
  export: 'Exported',
  download: 'Downloaded',
  metadata: 'Looked at the details of',
};

export default defineService(
  {
    code: 'PRO-G2-CAN-154',
    key: 'g2CanAccessLog',
    name: 'Who Looked at My Recordings',
    status: 'ui_untested',
    limitations:
      'Shows role, action, purpose and time from the evidence access log. Names are not shown by default, to protect staff; the data protection officer can give them on request. Denied attempts are shown as attempts. Tested through the API.',
  },
  (ctx) => ({
    async forCandidate(p) {
      const list = await rows(
        ctx,
        `SELECT l.evidence_id, l.role, l.action, l.purpose, l.allowed, l.at, e.kind, e.session_id, x.title
        FROM proctoring_evidence_access_logs l JOIN proctoring_evidence e ON e.id=l.evidence_id JOIN proctoring_sessions s ON s.id=e.session_id JOIN portal_exams x ON x.exam_id=s.exam_id
        WHERE s.student_ref=$1 AND s.institution_id=$2 ORDER BY l.at DESC`,
        [p.studentRef, p.inst],
      );
      const items = list.slice(0, 200).map((l) => ({
        at: l.at,
        role: ROLE[l.role] || 'Staff member',
        action: ACTION[l.action] || 'Accessed',
        kind: l.kind,
        exam: l.title,
        purpose: l.purpose || 'No purpose recorded',
        outcome: Number(l.allowed) ? 'allowed' : 'refused',
        sessionId: l.session_id,
        evidenceRef: String(l.evidence_id).slice(0, 8),
      }));
      return {
        items,
        total: list.length,
        truncated: list.length > 200,
        summary: items.length
          ? `${list.length} time${list.length === 1 ? '' : 's'} someone looked at, or tried to look at, your recordings.`
          : 'Nobody has looked at your recordings yet.',
        newest: items[0] ? ctx.clock.now() - ms(items[0].at) : null,
        nameNote:
          'Names are not shown here. If you want to know who looked, send a request to the data protection officer.',
      };
    },
  }),
);
