import { defineService } from '../../kernel/define.js';
import { conflict, rows, count, text, oneOfList, ms } from './_g2.js';

const KINDS = {
  access: 'See what you hold about me',
  correction: 'Correct something',
  erasure: 'Delete my information',
};

export default defineService(
  {
    code: 'PRO-G2-CAN-155',
    key: 'g2CanPrivacy',
    name: 'My Privacy Requests',
    status: 'ui_untested',
    limitations:
      "Opens requests through the existing privacy request service and lists the candidate's own. Whether a deletion request can be granted is decided by the institution's data protection officer and the retention rules; this service only records and tracks.",
  },
  (ctx) => ({
    kinds: () => KINDS,

    async list(p) {
      const list = await rows(
        ctx,
        'SELECT id, kind, status, detail, due_at, created_at FROM privacy_requests WHERE student_ref=$1 AND institution_id=$2 ORDER BY created_at DESC',
        [p.studentRef, p.inst],
      );
      const now = ctx.clock.now();
      return {
        items: list.map((r) => ({
          id: r.id,
          kind: r.kind,
          kindLabel: KINDS[r.kind] || r.kind,
          status: r.status,
          detail: r.detail,
          createdAt: r.created_at,
          dueAt: r.due_at,
          daysLeft:
            r.due_at && !['fulfilled', 'refused'].includes(r.status)
              ? Math.ceil((ms(r.due_at) - now) / 86400000)
              : null,
        })),
        kinds: KINDS,
      };
    },

    /** Opens a request. Asking twice for the same thing while one is still open is refused, so nobody is told two different answers. */
    async open(p, { kind, detail } = {}) {
      oneOfList(kind, Object.keys(KINDS), 'kind');
      const d = text(detail, 'detail', { min: 10, max: 1000 });
      const open = await count(
        ctx,
        "SELECT COUNT(*) AS n FROM privacy_requests WHERE student_ref=$1 AND institution_id=$2 AND kind=$3 AND status NOT IN ('fulfilled','refused')",
        [p.studentRef, p.inst, kind],
      );
      if (open > 0)
        throw conflict(
          'You already have an open request of this kind. We will answer it first.',
          'request_open',
        );
      return ctx.svc.privacyRequests.open(p, { kind, detail: d });
    },
  }),
);
