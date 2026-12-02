import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

const PARAM_OK = /^[A-Za-z0-9_.:@-]{1,128}$/;
/** Query rules for existing routes; new routes carry their own `query` option. type: int | string | enum | iso | bool */
export const QUERY_RULES = {
  'GET /v1/sessions/:id/notice': { locale: { type: 'enum', values: ['en', 'sw'] } },
  'PUT /v1/sessions/:id/evidence/:eid': { offset: { type: 'int', min: 0, required: true } },
  'PUT /v1/live/evidence/:eid': { offset: { type: 'int', min: 0, required: true } },
  'GET /v1/exams/:examId/submissions': { since: { type: 'iso' } },
};

export default defineService(
  { code: 'PRO-B5-API-002', key: 'b5RequestValidation', name: 'Request Schema Validation', status: 'built' },
  () => ({
    /** Path parameters (safe identifier alphabet) are checked first; declared query parameters are checked only AFTER authentication, so an anonymous caller learns nothing about request shapes (phase 'path' then 'query'). */
    validate(route, params, query, phase = 'all') {
      const problems = [];
      if (phase !== 'query') for (const [k, v] of Object.entries(params)) if (!PARAM_OK.test(v)) problems.push(`path parameter ${k} has an invalid format`);
      const rules = route.query || QUERY_RULES[`${route.method} ${route.path}`];
      if (rules && phase !== 'path') {
        for (const [k, r] of Object.entries(rules)) {
          const v = query[k];
          if (v === undefined || v === '') { if (r.required) problems.push(`query ${k} is required`); continue; }
          if (r.type === 'int') { if (!/^-?\d{1,12}$/.test(v)) problems.push(`query ${k} must be an integer`); else { const n = Number(v); if (r.min !== undefined && n < r.min) problems.push(`query ${k} must be at least ${r.min}`); if (r.max !== undefined && n > r.max) problems.push(`query ${k} must be at most ${r.max}`); } }
          else if (r.type === 'enum') { if (!r.values.includes(v)) problems.push(`query ${k} must be one of ${r.values.join(', ')}`); }
          else if (r.type === 'iso') { if (Number.isNaN(Date.parse(v))) problems.push(`query ${k} must be an ISO date-time`); }
          else if (r.type === 'bool') { if (!['true', 'false', '1', '0'].includes(v)) problems.push(`query ${k} must be a boolean`); }
          else if (r.type === 'string') { if (v.length > (r.max || 200)) problems.push(`query ${k} is too long`); if (r.pattern && !new RegExp(r.pattern).test(v)) problems.push(`query ${k} has the wrong format`); }
        }
        if (route.queryStrict) for (const k of Object.keys(query)) if (!(k in rules)) problems.push(`unknown query parameter ${k}`);
      }
      if (problems.length) throw badRequest('Request parameters are invalid', { problems: problems.slice(0, 10) }, 'invalid_request');
    },
  }),
);
