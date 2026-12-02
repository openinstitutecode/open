import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-023', key: 'b8AdmIntegFailures', name: "Integration Failure Queue", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Deliveries that failed or gave up, grouped by cause so one broken endpoint reads as one problem, with a retry that is limited and recorded. */
    async queue(p, q = {}) {
      need(ctx, p, 'integration.manage', 'events.manage'); const pg = pageOf(q); const list = await rows(ctx, "SELECT id,kind,target,status,attempts,last_error,created_at,next_attempt_at FROM integration_outbox WHERE status IN ('failed','dead') ORDER BY created_at DESC LIMIT 1000"); const cause = (e) => { const s = String(e || '').toLowerCase(); return /timeout|timed out|etimedout/.test(s) ? 'timeout' : /econnrefused|enotfound|unreachable|network/.test(s) ? 'unreachable' : /401|403|unauthor|forbidden|signature/.test(s) ? 'rejected_credentials' : /5\d\d/.test(s) ? 'remote_error' : /4\d\d/.test(s) ? 'rejected_request' : 'other'; };
      const items = list.filter((r) => !q.kind || r.kind === q.kind).map((r) => ({ id: r.id, kind: r.kind, target: r.target, status: r.status, attempts: Number(r.attempts), cause: cause(r.last_error), error: String(r.last_error || '').slice(0, 160), at: r.created_at })); const groups = {}; for (const i of items) { const k = `${i.target}|${i.cause}`; (groups[k] ||= { target: i.target, cause: i.cause, count: 0, dead: 0 }); groups[k].count++; if (i.status === 'dead') groups[k].dead++; }
      return { total: items.length, groups: Object.values(groups).sort((a, b) => b.count - a.count), ...paged(items, pg) };
    },
    /** One retry per delivery per hour; a retry puts it back in the queue, it does not send from here. */
    async retry(p, id) { need(ctx, p, 'integration.manage', 'events.replay'); const r = await one(ctx, 'SELECT * FROM integration_outbox WHERE id=$1', [id]); if (!r) throw notFound('No such delivery'); if (!['failed', 'dead'].includes(r.status)) throw conflict(`Delivery is ${r.status}`, 'not_failed'); const recent = await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_audit_logs WHERE action='integration.retry' AND target_id=$1 AND at>=$2", [id, iso(ctx.clock.now() - HOUR)]); if (recent) throw conflict('Already retried within the last hour', 'retry_too_soon'); await ctx.db.query("UPDATE integration_outbox SET status='pending', next_attempt_at=$1 WHERE id=$2", [nowIso(ctx), id]); await audit(ctx, p, 'integration.retry', 'outbox', id, {}); return { id, status: 'pending' }; },
  }),
);
