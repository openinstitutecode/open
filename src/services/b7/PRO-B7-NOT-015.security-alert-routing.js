import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need, rows, nowIso, oneOf } from './_util.js';

const RANK = { low: 1, medium: 2, high: 3, critical: 4 };
export const DEFAULT_ROUTES = [{ kind_pattern: '^(security_|credential|evidence_tamper|key_)', min_severity: 'high', channel: 'ops', target: null, quiet_hours_bypass: 1 }, { kind_pattern: '^(auth_|enum_|break_glass)', min_severity: 'medium', channel: 'ops', target: null, quiet_hours_bypass: 0 }, { kind_pattern: '.*', min_severity: 'critical', channel: 'ops', target: null, quiet_hours_bypass: 1 }];

export default defineService(
  { code: 'PRO-B7-NOT-015', key: 'b7AlertRouting', name: 'Security Alert Routing', status: 'built' },
  (ctx) => ({
    /** Adds a routing rule: alerts whose kind matches the pattern and whose severity is at least the minimum go to this channel (ops: the operations contacts; email: a named address; helpdesk). Rules that bypass quiet hours still send at night. */
    async add(principal, { kindPattern, minSeverity, channel, target = null, quietHoursBypass = false }) {
      need(ctx, principal, 'security.manage'); oneOf(minSeverity, Object.keys(RANK), 'minSeverity'); oneOf(channel, ['ops', 'email', 'helpdesk'], 'channel'); try { new RegExp(kindPattern); } catch { throw badRequest('kindPattern is not a valid regular expression'); } if (String(kindPattern).length > 120) throw badRequest('kindPattern too long'); if (channel === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(target || ''))) throw badRequest('an e-mail rule needs a valid target address');
      const id = `ar:${Buffer.from(`${kindPattern}|${minSeverity}|${channel}|${target || ''}`).toString('base64url').slice(0, 30)}`; await ctx.db.query('INSERT INTO b7_alert_routes (id,kind_pattern,min_severity,channel,target,quiet_hours_bypass,created_by,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (id) DO NOTHING', [id, kindPattern, minSeverity, channel, target, quietHoursBypass ? 1 : 0, principal.userRef, nowIso(ctx)]); return { id };
    },
    async routes() { const r = await rows(ctx, 'SELECT * FROM b7_alert_routes ORDER BY created_at'); return r.length ? r : DEFAULT_ROUTES.map((x, i) => ({ id: `default-${i}`, ...x, default: true })); },
    quiet(at = ctx.clock.now()) { const h = Number(new Date(at).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: process.env.PROCTOR_TZ || 'Africa/Nairobi' })); return h >= 22 || h < 6; },
    /** Destinations for one alert. Outside the quiet period every matching rule applies; during it only rules marked to bypass quiet hours do (the rest wait for morning). Nothing matching means the default ops route still gets critical alerts. */
    async destinations(alert, at = ctx.clock.now()) { const sev = RANK[alert.severity] || 2; const quiet = this.quiet(at); const out = []; for (const r of await this.routes()) { if (!new RegExp(r.kind_pattern).test(String(alert.kind))) continue; if (sev < RANK[r.min_severity]) continue; if (quiet && !Number(r.quiet_hours_bypass)) { out.push({ channel: r.channel, target: r.target, deferred: true }); continue; } out.push({ channel: r.channel, target: r.target, deferred: false }); } return { quietHours: quiet, destinations: out }; },
    /** Sends an alert along its immediate destinations through the integration outbox (so failures retry). */
    async dispatch(alert) { const d = await this.destinations(alert); let sent = 0; for (const x of d.destinations.filter((y) => !y.deferred)) { const payload = x.channel === 'email' ? { type: 'security_alert', studentRef: null, to: x.target, subject: `[MEASUR security] ${alert.kind}`, text: String(alert.text || alert.kind).slice(0, 500) } : { type: 'security_alert', subject: `[MEASUR security] ${alert.kind}`, text: String(alert.text || alert.kind).slice(0, 500) }; await ctx.svc.webhooks.enqueue({ kind: 'notification', target: `channel:${x.channel === 'email' ? 'ops' : x.channel}`, payload, idempotencyKey: `secalert:${alert.kind}:${alert.dedupeKey || ''}:${x.channel}:${x.target || ''}` }); sent++; } return { ...d, sent }; },
  }),
);
