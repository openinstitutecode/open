import { defineService } from '../../kernel/define.js';
import { COMPONENTS, SCHEMAS } from '../../api/schemas.js';

const ERRORS = { 400: 'Invalid request (validation failed)', 401: 'Authentication missing or invalid', 403: 'Authenticated but not permitted', 404: 'Not found', 409: 'State conflict or idempotency conflict', 413: 'Request too large', 429: 'Rate limited (see Retry-After)', 503: 'Service draining or overloaded (see Retry-After)' };

export default defineService(
  { code: 'PRO-B5-API-018', key: 'b5ApiDocs', name: 'API Contract Documentation', status: 'built' },
  (ctx) => ({
    /** OpenAPI generated from the live route table (not a hand-written list): auth, permission, parameters, body schema when declared, and the error behaviour of every route. */
    openapi(routes) {
      const paths = {};
      for (const r of routes) {
        const p = r.path.replace(/:([A-Za-z]+)/g, '{$1}'); const sch = SCHEMAS[`${r.method} ${r.path}`] || {};
        const params = [...r.path.matchAll(/:([A-Za-z]+)/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string', pattern: '^[A-Za-z0-9_.:@-]{1,128}$' } }));
        for (const [k, q] of Object.entries(r.query || {})) params.push({ name: k, in: 'query', required: !!q.required, schema: { type: q.type === 'int' ? 'integer' : 'string', ...(q.values ? { enum: q.values } : {}) } });
        const responses = { 200: { description: sch.summary || 'Success', ...(sch.response ? { content: { 'application/json': { schema: sch.response } } } : {}) } };
        const codes = r.auth === 'public' ? [400, 404, 429, 503] : [400, 401, 403, 404, 409, 413, 429, 503];
        for (const c of codes) responses[c] = { description: ERRORS[c], content: { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } } };
        (paths[p] ||= {})[r.method.toLowerCase()] = {
          summary: sch.summary || `${r.method} ${r.path}`, operationId: `${r.method.toLowerCase()}_${r.path.replace(/[^A-Za-z0-9]+/g, '_')}`,
          security: r.auth === 'public' ? [] : [{ [r.auth]: [] }],
          'x-auth': r.auth, 'x-required-permission': r.perm || null, 'x-self-service': !!r.self, 'x-mfa-required': r.auth === 'jwt' && !r.mfaExempt, 'x-idempotency': r.idempotent ? 'Idempotency-Key supported' : null,
          'x-deprecated': !!r.deprecated, parameters: params,
          ...(sch.body ? { requestBody: { required: true, content: { 'application/json': { schema: sch.body } } } } : {}), responses,
        };
      }
      return { openapi: '3.0.3', info: { title: 'MEASUR Proctoring API', version: ctx.svc.b5Inventory.releaseVersion() }, servers: [{ url: ctx.config.publicBaseUrl }], paths,
        components: { schemas: COMPONENTS, securitySchemes: { jwt: { type: 'http', scheme: 'bearer' }, session: { type: 'apiKey', in: 'header', name: 'x-session-token' }, signed_webhook: { type: 'apiKey', in: 'header', name: 'x-proctor-signature' }, launch_token: { type: 'apiKey', in: 'query', name: 'lt' }, pairing_token: { type: 'apiKey', in: 'header', name: 'x-pairing-token' }, jwt_or_session: { type: 'http', scheme: 'bearer' } } } };
    },
  }),
);
