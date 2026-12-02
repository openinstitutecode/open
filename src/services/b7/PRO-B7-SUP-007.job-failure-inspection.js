import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { rows } from './_util.js';
import { classify } from './PRO-B7-INT-022.integration-failure-reporting.js';

export default defineService(
  { code: 'PRO-B7-SUP-007', key: 'b7SupJobs', name: 'Background Job Failure Inspection', status: 'blackbox', limitations: 'Inspection is tested through the API with seeded jobs; the browser page was NOT opened in a browser.' },
  (ctx) => ({
    /** Failed and dead background jobs, newest first, by type with the attempt count and a plain cause. Payloads and results are not shown (they can hold candidate data); support can read but not retry or cancel. */
    async failures(principal, { type = null, limit = 50 } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'support.console')) throw forbidden('support.console required'); const r = await rows(ctx, `SELECT id,type,status,attempts,max_attempts,last_error,updated_at FROM b5_jobs WHERE status IN ('failed','dead') ${type ? 'AND type=$2' : ''} ORDER BY updated_at DESC LIMIT $1`, type ? [Math.min(200, limit), String(type)] : [Math.min(200, limit)]); const byType = {}; for (const x of r) byType[x.type] = (byType[x.type] || 0) + 1;
      return { count: r.length, byType, jobs: r.map((x) => ({ id: x.id, type: x.type, status: x.status, attempts: Number(x.attempts), maxAttempts: Number(x.max_attempts), cause: classify(x.last_error), error: String(x.last_error || '').replace(/(Bearer\s+\S+|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g, '[redacted]').slice(0, 160), at: x.updated_at })) };
    },
  }),
);
