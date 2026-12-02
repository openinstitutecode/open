import { defineService } from '../../kernel/define.js';
import { pj } from '../../kernel/util.js';
import { examFilter, requireReport } from './_report.js';

export default defineService(
  { code: 'PRO-ADM-008', key: 'connectivityAnalytics', name: 'Connectivity Analytics', status: 'built' },
  (ctx) => ({
    /** Which networks/browsers/devices keep losing connection: groups heartbeat/stream loss and network-change events by browser, OS and /24 network. */
    async report(principal, { examId = null } = {}) {
      requireReport(ctx, principal);
      const f = examFilter(examId);
      const rows = (await ctx.db.query(`SELECT s.id, s.user_agent, s.client_ip, s.preflight FROM proctoring_sessions s WHERE s.institution_id=$1${f.sql}`, [principal.inst, ...f.params])).rows;
      const ev = (await ctx.db.query(`SELECT e.session_id, e.type FROM proctoring_events e JOIN proctoring_sessions s ON s.id=e.session_id WHERE s.institution_id=$1${f.sql} AND e.type IN ('heartbeat_lost','stream_lost','network_change','network_instability','camera_lost')`, [principal.inst, ...f.params])).rows;
      const by = {}; const bump = (dim, key, session, n) => { const m = ((by[dim] ||= {})[key] ||= { sessions: 0, problemEvents: 0 }); m.problemEvents += n; };
      const counts = ev.reduce((m, e) => ((m[e.session_id] = (m[e.session_id] || 0) + 1), m), {});
      for (const r of rows) {
        const ua = r.user_agent || '';
        const browser = /Edg\//.test(ua) ? 'edge' : /Chrome\//.test(ua) ? 'chrome' : /Firefox\//.test(ua) ? 'firefox' : /Safari\//.test(ua) ? 'safari' : /SEB\//.test(ua) ? 'seb' : 'other';
        const os = /Windows/.test(ua) ? 'windows' : /Mac OS X|Macintosh/.test(ua) ? 'macos' : /Android/.test(ua) ? 'android' : /Linux/.test(ua) ? 'linux' : 'other';
        const net = r.client_ip ? r.client_ip.split('.').slice(0, 3).join('.') + '.0/24' : 'unknown';
        const up = pj(r.preflight, {})?.caps?.uplinkKbps; const band = up == null ? 'unmeasured' : up < 300 ? '<300kbps' : up < 1000 ? '300-1000kbps' : '>=1000kbps';
        for (const [d, k] of [['browser', browser], ['os', os], ['network', net], ['uplink', band]]) { bump(d, k, r.id, counts[r.id] || 0); by[d][k].sessions++; }
      }
      for (const d of Object.values(by)) for (const m of Object.values(d)) m.eventsPerSession = Math.round((m.problemEvents / m.sessions) * 100) / 100;
      return { sessions: rows.length, problemEvents: ev.length, groups: by, caveat: 'Counts are technical events; they are not evidence of misconduct and must not be used to profile individuals.' };
    },
  }),
);
