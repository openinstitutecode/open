import { defineService } from '../../kernel/define.js';
import { areaOf, OPTIONAL_PROVIDERS, UNITS } from '../../lib/service-manifest.js';

export default defineService(
  { code: 'PRO-B5-SVC-015', key: 'b5Capabilities', name: 'Service Capability Declarations', status: 'built' },
  (ctx) => ({
    /** What each unit supports, which feature services back it, and which optional integrations are configured right now. */
    declare() {
      return {
        apiVersions: ctx.config.b5.supportedApiVersions,
        units: UNITS.map((u) => ({
          id: u.id, kind: u.kind, capabilities: u.capabilities,
          featureServices: ctx.registry.filter((s) => u.areas.includes(areaOf(s.code))).length,
          optionalIntegrations: OPTIONAL_PROVIDERS.filter((p) => p.unit === u.id).map((p) => ({ id: p.id, configured: p.configured(ctx.config) })),
        })),
      };
    },
  }),
);
