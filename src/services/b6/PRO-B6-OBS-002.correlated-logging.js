import { defineService } from '../../kernel/define.js';
import { currentRequest } from '../../kernel/reqctx.js';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const SENSITIVE_KEY = /(secret|password|token|authorization|cookie|answer|biometric|photo|key)$/i;

export default defineService(
  { code: 'PRO-B6-OBS-002', key: 'b6Logs', name: 'Correlation-Aware Structured Logging', status: 'built' },
  (ctx) => {
    const ring = []; const RING = 500;
    const clean = (v, d = 0) => { if (d > 3) return '[depth]'; if (v instanceof Error) return { name: v.name, message: String(v.message).slice(0, 300) }; if (Array.isArray(v)) return v.slice(0, 20).map((x) => clean(x, d + 1)); if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).slice(0, 30).map(([k, x]) => [k, SENSITIVE_KEY.test(k) ? '[redacted]' : clean(x, d + 1)])); return typeof v === 'string' ? ctx.svc.b6SecretScan.redactLine(ctx.svc.b5NotifRedaction.redact(v)).slice(0, 500) : v; };
    return {
      /** One JSON line per event, always carrying the request's correlation id and trace id when there is a request, so a user's report can be followed through every line. */
      line(level, msg, fields = {}) {
        const rc = currentRequest(); const rec = { ts: new Date(ctx.clock.now()).toISOString(), level, msg: String(msg).slice(0, 200), ...(rc ? { correlationId: rc.correlationId || null, traceId: rc.trace?.traceId || null, route: rc.route || null } : {}), ...clean(fields) };
        ring.push(rec); if (ring.length > RING) ring.shift(); return rec;
      },
      emit(level, msg, fields) { const rec = this.line(level, msg, fields); if ((LEVELS[level] ?? 20) >= (LEVELS[process.env.PROCTOR_LOG_LEVEL] ?? 20)) (ctx.log[level === 'debug' ? 'log' : level] || ctx.log.log)?.call(ctx.log, JSON.stringify(rec)); return rec; },
      info(m, f) { return this.emit('info', m, f); }, warn(m, f) { return this.emit('warn', m, f); }, error(m, f) { return this.emit('error', m, f); },
      recent({ correlationId, level, limit = 100 } = {}) { return ring.filter((r) => (!correlationId || r.correlationId === correlationId) && (!level || r.level === level)).slice(-limit); },
    };
  },
);
