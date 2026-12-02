import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';

/** Classes in order of importance. Candidate-facing live traffic (heartbeat, answers, submit, evidence, media signalling) is never shed: shedding it would hurt a running exam. */
export const classify = (method, path) => {
  if (/^\/(livez|readyz|healthz)$/.test(path)) return 'critical'; if (/^\/v1\/live\//.test(path) || /\/(enter|consent|preflight)$/.test(path) || /^\/v1\/media\//.test(path)) return 'critical';
  if (/^\/v1\/admin\/(reports?|analytics|audit|api|jobs|events|services|models)/.test(path) || /\/(export|analytics|report)/.test(path)) return 'background'; return 'standard';
};

export default defineService(
  { code: 'PRO-B6-PERF-016', key: 'b6LoadShedding', name: 'Load Shedding', status: 'built' },
  () => {
    let inflight = 0; const shed = { background: 0, standard: 0 };
    const limits = () => { const n = (k, d) => (Number(process.env[k]) > 0 ? Number(process.env[k]) : d); return { background: n('PROCTOR_SHED_BACKGROUND_AT', 120), standard: n('PROCTOR_SHED_STANDARD_AT', 280) }; };
    return {
      classify,
      /** Called for every request. Returns a release function, or throws 503 + Retry-After for work that is allowed to wait while the process is busy. */
      admit(req, path) {
        const cls = classify(req.method, path); const L = limits();
        if (cls !== 'critical' && inflight >= L[cls]) { shed[cls]++; throw new AppError(503, 'load_shed', 'The service is busy; retry shortly', { retryAfterSec: cls === 'background' ? 15 : 5, class: cls }); }
        inflight++; let done = false; return () => { if (!done) { done = true; inflight--; } };
      },
      state() { return { inflight, shed: { ...shed }, limits: limits() }; },
    };
  },
);
