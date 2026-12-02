import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-019', key: 'b8AdmPrivacy', name: "Privacy Request Management", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async dashboard(p, q = {}) {
      need(ctx, p, 'privacy.manage'); const pg = pageOf(q); const now = ctx.clock.now(); const all = await rows(ctx, 'SELECT id,student_ref,kind,status,due_at,created_at,closed_at,handled_by FROM privacy_requests WHERE institution_id=$1', [p.inst]); const items = all.filter((r) => !q.kind || r.kind === q.kind).map((r) => { const open = !r.closed_at; const left = ms(r.due_at) - now; return { id: r.id, studentRef: r.student_ref, kind: r.kind, status: r.status, dueAt: r.due_at, daysLeft: open ? Math.floor(left / DAY) : null, state: !open ? 'closed' : left < 0 ? 'overdue' : left < 5 * DAY ? 'due_soon' : 'on_track', handledBy: r.handled_by }; }).sort((a, b) => ({ overdue: 0, due_soon: 1, on_track: 2, closed: 3 }[a.state] - { overdue: 0, due_soon: 1, on_track: 2, closed: 3 }[b.state]));
      return { counts: items.reduce((m, i) => ({ ...m, [i.state]: (m[i.state] || 0) + 1 }), {}), byKind: items.reduce((m, i) => ({ ...m, [i.kind]: (m[i.kind] || 0) + 1 }), {}), ...paged(items, pg) };
    },
  }),
);
