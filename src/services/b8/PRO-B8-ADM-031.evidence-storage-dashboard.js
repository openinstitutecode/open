import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-031', key: 'b8AdmStorage', name: "Evidence Storage Dashboard", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async dashboard(p) {
      need(ctx, p, 'admin.console', 'evidence.admin', 'ops.manage'); const ev = await rows(ctx, 'SELECT e.kind,e.state,e.size_bytes,e.created_at,e.session_id FROM proctoring_evidence e JOIN proctoring_sessions s ON s.id=e.session_id WHERE s.institution_id=$1', [p.inst]); const by = {}; let total = 0; for (const e of ev) { const b = Number(e.size_bytes || 0); total += b; const k = `${e.kind}/${e.state}`; (by[k] ||= { items: 0, bytes: 0 }); by[k].items++; by[k].bytes += b; }
      const days = {}; for (const e of ev) { const d = String(e.created_at).slice(0, 10); days[d] = (days[d] || 0) + Number(e.size_bytes || 0); } const keys = Object.keys(days).sort().slice(-30); const per = new Map(); for (const e of ev) per.set(e.session_id, (per.get(e.session_id) || 0) + Number(e.size_bytes || 0));
      const quarantined = await count(ctx, "SELECT COUNT(*) AS n FROM b6_quarantine WHERE state='quarantined'"); const uploading = ev.filter((e) => e.state === 'uploading' && ctx.clock.now() - ms(e.created_at) > DAY).length; const avg = keys.length ? keys.reduce((a, k) => a + days[k], 0) / keys.length : 0;
      return { totalBytes: total, items: ev.length, byKindState: by, dailyBytes: keys.map((k) => ({ day: k, bytes: days[k] })), averageDailyBytes: Math.round(avg), largestSessions: [...per.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([sessionId, bytes]) => ({ sessionId, bytes })), quarantined, uploadsStuckOverADay: uploading };
    },
  }),
);
