import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-018', key: 'b8AdmRetention', name: "Evidence Retention Configuration", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** What is held, for how long, and what would be removed in the coming days. */
    async dashboard(p, { horizonDays = 30 } = {}) {
      need(ctx, p, 'retention.manage', 'admin.console'); const h = Math.min(365, Math.max(1, Number(horizonDays) || 30)); const now = ctx.clock.now(); const ev = await rows(ctx, "SELECT e.id,e.kind,e.retention_class,e.retention_until,e.size_bytes,e.legal_hold FROM proctoring_evidence e JOIN proctoring_sessions s ON s.id=e.session_id WHERE s.institution_id=$1 AND e.state='sealed'", [p.inst]);
      const byClass = {}; for (const e of ev) { const k = `${e.kind}/${e.retention_class || 'default'}`; (byClass[k] ||= { items: 0, bytes: 0 }); byClass[k].items++; byClass[k].bytes += Number(e.size_bytes || 0); }
      const due = ev.filter((e) => e.retention_until && ms(e.retention_until) <= now + h * DAY); const held = due.filter((e) => Number(e.legal_hold)); const removable = due.filter((e) => !Number(e.legal_hold)); const holds = await count(ctx, 'SELECT COUNT(*) AS n FROM legal_holds WHERE institution_id=$1 AND released_at IS NULL', [p.inst]);
      return { sealedItems: ev.length, byClass, noRetentionDate: ev.filter((e) => !e.retention_until).length, horizonDays: h, wouldExpire: { items: removable.length, bytes: removable.reduce((a, e) => a + Number(e.size_bytes || 0), 0), overdueNow: removable.filter((e) => ms(e.retention_until) <= now).length }, protectedByHold: held.length, activeLegalHolds: holds };
    },
    /** Dry run of the next sweep for a given date: nothing is deleted. */
    async simulate(p, asOfIso) { need(ctx, p, 'retention.manage'); const at = asOfIso ? ms(asOfIso) : ctx.clock.now(); if (!Number.isFinite(at)) throw badRequest('asOf is not a date'); const r = await rows(ctx, "SELECT e.id,e.kind,e.size_bytes FROM proctoring_evidence e JOIN proctoring_sessions s ON s.id=e.session_id WHERE s.institution_id=$1 AND e.state='sealed' AND e.retention_until<=$2 AND (e.legal_hold IS NULL OR e.legal_hold=0)", [p.inst, iso(at)]); return { asOf: iso(at), wouldDelete: r.length, bytes: r.reduce((a, e) => a + Number(e.size_bytes || 0), 0), byKind: r.reduce((m, e) => ({ ...m, [e.kind]: (m[e.kind] || 0) + 1 }), {}), executed: false }; },
  }),
);
