import { defineService } from '../../kernel/define.js';
import { need, rows, count } from './_util.js';
import { iso } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-OBS-016', key: 'b7SecurityEvents', name: 'Security Event Monitoring', status: 'built' },
  (ctx) => ({
    /** One view over the security signals the system already records, with counts per source and a level: none / watch / act. Sources: authentication anomalies, enumeration signals, break-glass grants, quarantined evidence, suspicious requests and integrity failures in candidate sessions, open security incidents. */
    async summary(principal, { windowMs = 24 * 3600000 } = {}) {
      need(ctx, principal, 'security.manage'); const since = iso(ctx.clock.now() - windowMs); const s = {};
      s.authAnomalies = await count(ctx, 'SELECT COUNT(*) AS n FROM b6_auth_anomalies WHERE at >= $1', [since]); s.enumerationSignals = await count(ctx, 'SELECT COUNT(*) AS n FROM b6_enum_signals WHERE at >= $1', [since]); s.breakGlassGrants = await count(ctx, "SELECT COUNT(*) AS n FROM b6_break_glass WHERE requested_at >= $1 AND status IN ('active','ended','expired')", [since]);
      s.quarantined = await count(ctx, "SELECT COUNT(*) AS n FROM b6_quarantine WHERE entered_at >= $1", [since]); s.suspiciousRequests = await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_events WHERE type='suspicious_request' AND occurred_at >= $1", [since]); s.integrityFailures = await count(ctx, "SELECT COUNT(*) AS n FROM proctoring_events WHERE type='integrity_failure' AND occurred_at >= $1", [since]); s.openSecurityIncidents = await count(ctx, "SELECT COUNT(*) AS n FROM security_incidents WHERE status <> 'resolved'");
      const act = s.openSecurityIncidents > 0 || s.authAnomalies >= 20 || s.quarantined >= 3 || s.breakGlassGrants >= 3; const watch = !act && (s.authAnomalies > 0 || s.enumerationSignals > 0 || s.quarantined > 0 || s.integrityFailures >= 10 || s.suspiciousRequests >= 10);
      const kinds = await rows(ctx, 'SELECT kind, COUNT(*) AS n FROM b6_auth_anomalies WHERE at >= $1 GROUP BY kind ORDER BY COUNT(*) DESC LIMIT 5', [since]); return { windowHours: windowMs / 3600000, level: act ? 'act' : watch ? 'watch' : 'none', signals: s, topAuthAnomalies: kinds.map((k) => ({ kind: k.kind, count: Number(k.n) })) };
    },
  }),
);
