import { defineService } from '../../kernel/define.js';
import { need, rows, round, DAY } from './_b8.js';
import { ms, iso } from '../../kernel/util.js';
import { signalsFor } from './_attention.js';

export default defineService(
  { code: 'PRO-B8-INV-026', key: 'b8InvWorkload', name: 'Invigilator Workload Dashboard', status: 'ui_untested', limitations: 'Load, response time and rebalancing advice are tested through the API with seeded assignments; the page was NOT opened in a browser.' },
  (ctx) => ({
    /** Per invigilator: sessions held, open alerts on them, and how quickly alerts were handled in the last day. A person is "overloaded" when they hold more than 1.5x the average, and the advice names who could take sessions. */
    async dashboard(p, { examId = null } = {}) {
      need(ctx, p, 'oversight.view', 'assignment.manage'); const a = await rows(ctx, `SELECT i.invigilator,i.session_id,s.exam_id FROM invigilator_assignments i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.ended_at IS NULL AND s.institution_id=$1 AND s.state IN ('waiting','admitted','active','paused','locked','disconnected')${examId ? ' AND s.exam_id=$2' : ''}`, examId ? [p.inst, examId] : [p.inst]);
      const per = new Map(); for (const r of a) (per.get(r.invigilator) || per.set(r.invigilator, []).get(r.invigilator)).push(r.session_id); const sessionRows = await rows(ctx, "SELECT * FROM proctoring_sessions WHERE institution_id=$1", [p.inst]); const byId = new Map(sessionRows.map((s) => [s.id, s]));
      const out = []; const handled = await rows(ctx, "SELECT resolved_by, created_at, resolved_at FROM proctoring_alerts WHERE resolved_at IS NOT NULL AND resolved_at>=$1", [iso(ctx.clock.now() - DAY)]);
      for (const [inv, ids] of per) { const sig = await signalsFor(ctx, ids.map((id) => byId.get(id)).filter(Boolean)); const mine = handled.filter((h) => h.resolved_by === inv).map((h) => ms(h.resolved_at) - ms(h.created_at)); out.push({ invigilator: inv, sessions: ids.length, openAlerts: [...sig.values()].reduce((x, g) => x + g.openAlerts, 0), attentionSessions: [...sig.values()].filter((g) => g.band !== 'normal').length, alertsHandled24h: mine.length, avgResponseSec: mine.length ? round(mine.reduce((x, y) => x + y, 0) / mine.length / 1000, 0) : null }); }
      const avg = out.length ? out.reduce((x, o) => x + o.sessions, 0) / out.length : 0; for (const o of out) o.overloaded = out.length > 1 && o.sessions > 1.5 * avg; const light = [...out].filter((o) => !o.overloaded).sort((x, y) => x.sessions - y.sessions);
      const advice = out.filter((o) => o.overloaded).map((o) => ({ from: o.invigilator, move: Math.ceil(o.sessions - avg), to: light.slice(0, 2).map((l) => l.invigilator) })); return { invigilators: out.sort((x, y) => y.sessions - x.sessions), averageSessions: round(avg, 1), advice };
    },
  }),
);
