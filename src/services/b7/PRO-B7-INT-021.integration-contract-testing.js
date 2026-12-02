import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need } from './_util.js';
import { SCHEMAS } from '../../api/schemas.js';

const toRegex = (p) => new RegExp('^' + p.replace(/:[A-Za-z]+/g, '[^/]+') + '$');

export default defineService(
  { code: 'PRO-B7-INT-021', key: 'b7ContractTesting', name: 'Integration Contract Testing', status: 'built' },
  (ctx) => ({
    /** A consumer states what it will call: { consumer, interactions: [{ method, path, auth, requestFields:[...], responseFields:[...] }] }. This checks every interaction against the live route table and the published request/response schemas, naming each mismatch. It never calls the routes. */
    verify(principal, contract) {
      need(ctx, principal, 'integration.manage'); if (!contract || !Array.isArray(contract.interactions) || !contract.interactions.length) throw badRequest('contract.interactions must be a non-empty list'); const routes = ctx.routes || []; const results = [];
      for (const [i, it] of contract.interactions.entries()) {
        const problems = []; const method = String(it.method || '').toUpperCase(); const path = String(it.path || '').split('?')[0]; const route = routes.find((r) => r.method === method && toRegex(r.path).test(path));
        if (!route) problems.push('no such route'); else {
          const authName = route.auth === 'jwt' ? 'jwt' : route.auth; if (it.auth && it.auth !== authName) problems.push(`route requires auth "${authName}", consumer assumes "${it.auth}"`); if (it.permission && route.perm && it.permission !== route.perm) problems.push(`route requires permission "${route.perm}", consumer assumes "${it.permission}"`);
          const sc = SCHEMAS[`${route.method} ${route.path}`]; const bodyProps = sc?.body?.properties ? Object.keys(sc.body.properties) : null; if (it.requestFields && bodyProps) for (const f of it.requestFields) if (!bodyProps.includes(f)) problems.push(`request field "${f}" is not in the published request schema`);
          const resProps = sc?.response?.properties ? Object.keys(sc.response.properties) : null; if (it.responseFields) { if (!resProps) problems.push('response shape is not published; consumer fields cannot be verified'); else for (const f of it.responseFields) if (!resProps.includes(f)) problems.push(`response field "${f}" is not in the published response schema`); }
        }
        results.push({ index: i, method, path, ok: problems.length === 0, problems });
      }
      const failed = results.filter((r) => !r.ok); return { consumer: String(contract.consumer || 'unnamed').slice(0, 80), ok: failed.length === 0, checked: results.length, failed: failed.length, results };
    },
  }),
);
