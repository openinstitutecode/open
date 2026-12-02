import { defineService } from '../../kernel/define.js';
import { badRequest, gone } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B5-API-007', key: 'b5ApiVersion', name: 'API Version Compatibility and Deprecation', status: 'built' },
  (ctx) => {
    const deprecated = new Map();
    try { for (const [k, v] of Object.entries(JSON.parse(process.env.PROCTOR_DEPRECATED_ROUTES || '{}'))) deprecated.set(k, v); } catch { /* ignored: SVC-011 would reject bad config in production */ }
    return {
      /** Marks a route deprecated: { since, sunset (ISO date), successor (path) }. After `sunset` the route answers 410. */
      deprecate(routeKey, meta) { deprecated.set(routeKey, meta); },
      undeprecate(routeKey) { deprecated.delete(routeKey); },
      list: () => [...deprecated].map(([route, m]) => ({ route, ...m })),
      /** Called per request: rejects an unsupported requested version, returns response headers (version, Deprecation, Sunset, Link). */
      evaluate(req, route) {
        const want = req.headers['x-proctor-api-version'];
        if (want !== undefined && !ctx.svc.b5VersionCompat.isApiVersionSupported(want)) throw badRequest(`API version ${String(want).slice(0, 20)} is not supported`, { supported: ctx.config.b5.supportedApiVersions }, 'unsupported_api_version');
        const headers = { 'x-proctor-api-version': ctx.config.b5.supportedApiVersions[ctx.config.b5.supportedApiVersions.length - 1] };
        const d = route.deprecated || deprecated.get(`${route.method} ${route.path}`);
        if (d) {
          if (d.sunset && ctx.clock.now() > Date.parse(d.sunset)) throw gone('This endpoint has been withdrawn' + (d.successor ? `; use ${d.successor}` : ''), 'endpoint_withdrawn');
          headers.deprecation = d.since ? `@${Math.floor(Date.parse(d.since) / 1000)}` : 'true';
          if (d.sunset) headers.sunset = new Date(d.sunset).toUTCString();
          if (d.successor) headers.link = `<${d.successor}>; rel="successor-version"`;
        }
        return { headers, deprecated: d ? `${route.method} ${route.path}` : null };
      },
    };
  },
);
