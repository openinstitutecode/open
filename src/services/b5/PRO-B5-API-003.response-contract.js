import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';
import { iso, j, uuid } from '../../kernel/util.js';
import { SCHEMAS, validate } from '../../api/schemas.js';

export default defineService(
  { code: 'PRO-B5-API-003', key: 'b5ResponseContract', name: 'Response Contract Validation', status: 'built' },
  (ctx) => ({
    /** Validates a 2xx JSON response against the declared contract. Modes: off | monitor (record only) | enforce (500, no payload leaked). Never validates error bodies. */
    async check(route, out) {
      const mode = ctx.config.b5.responseValidation; if (mode === 'off') return;
      const sch = SCHEMAS[`${route.method} ${route.path}`]?.response; if (!sch || !out || out.raw) return;
      const body = out.body ?? out; const problems = validate(body, sch, 'response');
      if (!problems.length) return;
      await ctx.db.query('INSERT INTO b5_api_contract_violations (id,route,status,problems,at) VALUES ($1,$2,$3,$4,$5)', [uuid(), `${route.method} ${route.path}`, out.httpStatus || 200, j(problems.slice(0, 10)), iso(ctx.clock.now())]).catch(() => {});
      if (mode === 'enforce') throw new AppError(500, 'response_contract_violation', 'The server produced a response that does not match its contract');
    },
    async recent(limit = 50) { return (await ctx.db.query('SELECT route, status, problems, at FROM b5_api_contract_violations ORDER BY at DESC LIMIT $1', [limit])).rows; },
  }),
);
