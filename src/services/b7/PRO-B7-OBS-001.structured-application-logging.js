import { defineService } from '../../kernel/define.js';
import { currentRequest } from '../../kernel/reqctx.js';

export const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET_KEY = /(pass(word)?|secret|token|authorization|cookie|api_?key|signature|credential|private|dek|iv|auth_?tag|code)$/i;
const SECRET_VALUE = /(Bearer\s+[A-Za-z0-9._~+/=-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,})/g;

export default defineService(
  { code: 'PRO-B7-OBS-001', key: 'b7Log', name: 'Structured Application Logging', status: 'built' },
  (ctx) => {
    const state = { min: LEVELS[process.env.PROCTOR_LOG_LEVEL] || LEVELS.info, sink: (line) => process.stdout.write(`${line}\n`), recent: new Map() };
    const redact = (v, depth = 0) => { if (depth > 5) return '[depth]'; if (typeof v === 'string') return v.replace(SECRET_VALUE, '[redacted]').slice(0, 2000); if (Array.isArray(v)) return v.slice(0, 50).map((x) => redact(x, depth + 1)); if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).slice(0, 60).map(([k, x]) => [k, SECRET_KEY.test(k) ? '[redacted]' : redact(x, depth + 1)])); return v; };
    const svc = {
      redact,
      /** One JSON line per event: time, level, message, correlation and trace ids from the current request, service version, and redacted fields. Identical messages repeated within a second are counted instead of written again. */
      log(level, msg, fields = {}) {
        if (!(level in LEVELS) || LEVELS[level] < state.min) return null; const r = currentRequest(); const key = `${level}|${msg}`; const now = ctx.clock.now(); const prev = state.recent.get(key);
        if (prev && now - prev.at < 1000) { prev.suppressed++; return null; } const suppressed = prev?.suppressed || 0; state.recent.set(key, { at: now, suppressed: 0 }); if (state.recent.size > 500) state.recent.clear();
        const line = { ts: new Date(now).toISOString(), level, msg: String(msg).slice(0, 500), ...(r?.correlationId ? { correlationId: r.correlationId } : {}), ...(r?.traceId ? { traceId: r.traceId } : {}), ...(suppressed ? { repeated: suppressed } : {}), ...redact(fields) };
        const text = JSON.stringify(line); state.sink(text); return line;
      },
      debug: (m, f) => svc.log('debug', m, f), info: (m, f) => svc.log('info', m, f), warn: (m, f) => svc.log('warn', m, f), error: (m, f) => svc.log('error', m, f),
      setSink(fn) { state.sink = fn; }, setLevel(l) { if (!(l in LEVELS)) throw new Error('bad level'); state.min = LEVELS[l]; },
      /** A ctx.log-compatible adapter (log/warn/error) so existing code that logs through ctx.log produces structured lines. */
      asConsole() { return { log: (...a) => svc.info(a.map(String).join(' ')), warn: (...a) => svc.warn(a.map(String).join(' ')), error: (...a) => svc.error(a.map((x) => (x instanceof Error ? x.stack : String(x))).join(' ')) }; },
    };
    return svc;
  },
);
