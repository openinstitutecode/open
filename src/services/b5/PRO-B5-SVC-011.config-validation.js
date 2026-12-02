import { defineService } from '../../kernel/define.js';

const WEAK = /(change.?me|example|password|secret|test|default|xxxx)/i;

export default defineService(
  { code: 'PRO-B5-SVC-011', key: 'b5ConfigValidation', name: 'Service Configuration Validation', status: 'built' },
  () => ({
    /** Schema (types, ranges) plus prohibited production defaults. Returns { errors, warnings }; never echoes a secret value. */
    validate(config, { production = config.b5?.env === 'production' } = {}) {
      const errors = []; const warnings = [];
      const range = (name, v, lo, hi) => { if (!Number.isInteger(v) || v < lo || v > hi) errors.push(`${name} must be an integer between ${lo} and ${hi}`); };
      range('PORT', config.port, 1, 65535); range('PROCTOR_JWT_LEEWAY_SEC', config.jwt.leewaySec, 0, 300);
      range('PROCTOR_REQUEST_TIMEOUT_MS', config.b5.requestTimeoutMs, 100, 600000); range('PROCTOR_MAX_JSON_DEPTH', config.b5.maxJsonDepth, 2, 64);
      range('PROCTOR_QUEUE_MAX_QUEUED', config.b5.queueMaxQueued, 1, 1000000); range('PROCTOR_MEMORY_LIMIT_MB', config.b5.memoryLimitMb, 64, 262144);
      try { const u = new URL(config.publicBaseUrl); if (!['http:', 'https:'].includes(u.protocol)) errors.push('PROCTOR_PUBLIC_BASE_URL must be http(s)'); } catch { errors.push('PROCTOR_PUBLIC_BASE_URL is not a valid URL'); }
      for (const o of config.corsOrigins) { if (o === '*') errors.push('PROCTOR_CORS_ORIGINS must list explicit origins, never "*"'); else { try { new URL(o); } catch { errors.push(`PROCTOR_CORS_ORIGINS contains an invalid origin`); } } }
      if (!config.b5.supportedApiVersions.length) errors.push('PROCTOR_API_VERSIONS must name at least one version');
      if (production) {
        if (!config.databaseUrl) errors.push('DATABASE_URL is required in production');
        if (/^http:\/\/(localhost|127\.)/.test(config.publicBaseUrl)) errors.push('PROCTOR_PUBLIC_BASE_URL must not point at localhost in production');
        if (!config.requireHttps) errors.push('PROCTOR_REQUIRE_HTTPS must not be disabled in production');
        if (!config.requirePia) errors.push('PROCTOR_REQUIRE_PIA must not be disabled in production');
        if (config.evidenceDir.startsWith('/tmp')) errors.push('PROCTOR_EVIDENCE_DIR must not be under /tmp in production');
        for (const [n, v] of [['PROCTOR_JWT_SECRET', config.jwt.secret], ['PROCTOR_TOKEN_SECRET', config.tokenSecret], ['PROCTOR_WEBHOOK_SECRET', config.webhook.secret]]) if (WEAK.test(v) || new Set(v).size < 10) errors.push(`${n} looks like a placeholder or low-entropy value`);
        if (config.jwt.allowHs256 && config.oidc.jwksUrl) warnings.push('HS256 portal tokens are still accepted although an OIDC JWKS URL is configured (set PROCTOR_JWT_ALLOW_HS256=0 once the portal signs with RS256/ES256)');
        if (config.b5.responseValidation === 'off') warnings.push('response contract validation is off');
        if (config.sharedRateLimits === false && config.jobs.enabled === false) warnings.push('rate limits are per process; use PROCTOR_SHARED_RATE_LIMITS=1 with several API nodes');
      }
      return { errors, warnings, production };
    },
  }),
);
