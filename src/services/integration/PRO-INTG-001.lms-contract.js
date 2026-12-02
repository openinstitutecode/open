import { defineService } from '../../kernel/define.js';
import { COMPONENTS, SCHEMAS } from '../../api/schemas.js';

export default defineService(
  { code: 'PRO-INTG-001', key: 'lmsContract', name: 'LMS Integration Contract', status: 'blackbox',
    limitations: 'Generates OpenAPI 3.0 from the live route table with request and response schemas for the ~20 portal-facing and candidate-core routes (api/schemas.js; the same schemas validate requests at runtime). Routes outside that set are described by method, path, auth and permission only. NOT run against the real MEASUR portal: it was exercised only by the bundled reference portal (portal-reference/) and unit tests.', },
  () => ({
    openapi(routes, { baseUrl = '' } = {}) {
      const paths = {};
      for (const r of routes) {
        const p = r.path.replace(/:([A-Za-z]+)/g, '{$1}');
        const params = [...r.path.matchAll(/:([A-Za-z]+)/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }));
        const sec = r.auth === 'jwt' ? [{ portalJwt: [] }] : r.auth === 'session' ? [{ sessionToken: [] }] : r.auth === 'public' ? [] : [{ [r.auth]: [] }];
        const sc = SCHEMAS[`${r.method} ${r.path}`];
        (paths[p] ||= {})[r.method.toLowerCase()] = {
          summary: sc?.summary || `${r.method} ${r.path}`,
          ...(sc?.body ? { requestBody: { required: true, content: { 'application/json': { schema: sc.body } } } } : {}), parameters: params, security: sec,
          'x-required-permission': r.perm || null, 'x-session-action': r.action || null, 'x-self-service': !!r.self,
          responses: { 200: { description: 'OK', ...(sc?.response ? { content: { 'application/json': { schema: sc.response } } } : {}) }, 400: { description: 'Invalid request', content: { 'application/json': { schema: { $ref: '#/components/schemas/Problem' } } } }, 401: { description: 'Not authenticated' }, 403: { description: 'Not permitted' }, 409: { description: 'Conflict with current state' } },
        };
      }
      return { openapi: '3.0.3', info: { title: 'MEASUR Proctoring API', version: '1.0.0-batch4' }, servers: baseUrl ? [{ url: baseUrl }] : [], paths,
        components: { schemas: COMPONENTS, securitySchemes: { portalJwt: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, sessionToken: { type: 'apiKey', in: 'header', name: 'x-session-token' } } } };
    },
  }),
);