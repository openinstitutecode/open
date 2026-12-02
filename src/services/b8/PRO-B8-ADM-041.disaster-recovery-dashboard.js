import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-041', key: 'b8AdmRecovery', name: "Disaster Recovery Dashboard", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    async dashboard(p) {
      need(ctx, p, 'recovery.manage', 'admin.console'); const now = ctx.clock.now(); const drills = await rows(ctx, 'SELECT id,scenario,outcome,measured_rto_min,started_at AS at FROM b6_drills ORDER BY started_at DESC LIMIT 20'); const rto = await one(ctx, "SELECT minutes FROM b6_objectives WHERE kind='rto' ORDER BY version DESC LIMIT 1"); const rpo = await one(ctx, "SELECT minutes FROM b6_objectives WHERE kind='rpo' ORDER BY version DESC LIMIT 1"); const last = drills[0]; const daysSince = last ? Math.floor((now - ms(last.at)) / DAY) : null; const ver = await rows(ctx, "SELECT ok,at FROM b8_restore_verifications WHERE kind='restore' ORDER BY at DESC LIMIT 1");
      const scen = [...new Set(drills.map((d) => d.scenario))]; const required = ['database_restore', 'region_loss', 'key_loss', 'ransomware']; const untested = required.filter((s) => !scen.includes(s)); const overRto = rto ? drills.filter((d) => d.measured_rto_min !== null && Number(d.measured_rto_min) > Number(rto.minutes)) : [];
      return { objectives: { rtoMin: rto ? Number(rto.minutes) : null, rpoMin: rpo ? Number(rpo.minutes) : null }, lastDrill: last ? { scenario: last.scenario, outcome: last.outcome, daysAgo: daysSince } : null, drillOverdue: daysSince === null || daysSince > 180, scenariosNeverTested: untested, drillsOverRto: overRto.map((d) => ({ scenario: d.scenario, actualMin: Number(d.measured_rto_min) })), lastRestoreVerified: ver[0] ? { ok: !!Number(ver[0].ok), at: ver[0].at } : null, readiness: !untested.length && daysSince !== null && daysSince <= 180 && !overRto.length && ver[0] && Number(ver[0].ok) ? 'ready' : 'gaps' };
    },
  }),
);
