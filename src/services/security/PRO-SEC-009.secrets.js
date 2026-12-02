import { defineService } from '../../kernel/define.js';

export class ConfigError extends Error {}

/**
 * Loads and validates configuration from the environment. Refuses to start with missing or weak
 * secrets. Error messages name the variable only — never its value.
 */
export function loadConfig(env = process.env) {
  const problems = [];
  const secret = (name, min = 32) => {
    const v = env[name];
    if (!v) problems.push(`${name} is required`);
    else if (v.length < min) problems.push(`${name} must be at least ${min} characters`);
    return v;
  };
  const jwtSecret = secret('PROCTOR_JWT_SECRET');
  const tokenSecret = secret('PROCTOR_TOKEN_SECRET');
  const webhookSecret = secret('PROCTOR_WEBHOOK_SECRET');
  if (jwtSecret && tokenSecret && jwtSecret === tokenSecret) problems.push('PROCTOR_JWT_SECRET and PROCTOR_TOKEN_SECRET must differ');

  let keys = {};
  try {
    const raw = JSON.parse(env.PROCTOR_KEYS || '{}');
    for (const [id, b64] of Object.entries(raw)) {
      const buf = Buffer.from(b64, 'base64');
      if (buf.length !== 32) problems.push(`PROCTOR_KEYS entry "${id}" must be 32 bytes (base64)`);
      else keys[id] = buf;
    }
  } catch { problems.push('PROCTOR_KEYS must be valid JSON: {"k1":"<base64 32 bytes>"}'); }
  const activeKey = env.PROCTOR_ACTIVE_KEY;
  if (!activeKey || !keys[activeKey]) problems.push('PROCTOR_ACTIVE_KEY must name an entry in PROCTOR_KEYS');
  if (!env.PROCTOR_EVIDENCE_DIR) problems.push('PROCTOR_EVIDENCE_DIR is required');

  if (problems.length) throw new ConfigError('Invalid configuration:\n - ' + problems.join('\n - '));

  const int = (n, d) => (env[n] ? parseInt(env[n], 10) : d);
  return {
    institutionId: env.PROCTOR_INSTITUTION_ID || 'measur',
    databaseUrl: env.DATABASE_URL || null,
    port: int('PORT', 8080),
    trustProxy: env.PROCTOR_TRUST_PROXY === '1',
    jwt: { secret: jwtSecret, issuer: env.PROCTOR_JWT_ISSUER || null, audience: env.PROCTOR_JWT_AUDIENCE || null, leewaySec: int('PROCTOR_JWT_LEEWAY_SEC', 30), allowHs256: env.PROCTOR_JWT_ALLOW_HS256 !== '0', roleClaim: env.PROCTOR_ROLE_CLAIM || 'role' },
    oidc: {
      issuer: env.PROCTOR_OIDC_ISSUER || null, jwksUrl: env.PROCTOR_JWKS_URL || null,
      // PRO-B9-AUT-004: how portal tokens are ended before they expire
      introspectionUrl: env.PROCTOR_OIDC_INTROSPECTION_URL || null, introspectionClientId: env.PROCTOR_OIDC_CLIENT_ID || null, introspectionClientSecret: env.PROCTOR_OIDC_CLIENT_SECRET || null,
      introspectionFailMode: env.PROCTOR_OIDC_INTROSPECTION_FAIL === 'open' ? 'open' : 'closed', introspectionCacheSec: int('PROCTOR_OIDC_INTROSPECTION_CACHE_SEC', 30),
      backchannelLogout: env.PROCTOR_BACKCHANNEL_LOGOUT !== '0', logoutAffectsExamSessions: env.PROCTOR_LOGOUT_AFFECTS_EXAM === '1',
    },
    // PRO-B9-AIM-002: 'enforce' refuses model output that does not match the pinned model; 'warn' records the mismatch but accepts; 'off' disables the gate. requirePin also refuses workflows with no pin.
    models: { pinMode: ['off', 'warn', 'enforce'].includes(env.PROCTOR_MODEL_PIN_MODE) ? env.PROCTOR_MODEL_PIN_MODE : 'enforce', requirePin: env.PROCTOR_REQUIRE_MODEL_PIN === '1' },
    // PRO-B9-DB-020
    db: { poolMax: int('PROCTOR_DB_POOL_MAX', 10), connectTimeoutMs: int('PROCTOR_DB_CONNECT_TIMEOUT_MS', 5000), statementTimeoutMs: int('PROCTOR_DB_STATEMENT_TIMEOUT_MS', 0), retries: int('PROCTOR_DB_RETRIES', 4), retryBaseMs: int('PROCTOR_DB_RETRY_BASE_MS', 100), retryCapMs: int('PROCTOR_DB_RETRY_CAP_MS', 2000), maxTotalMs: int('PROCTOR_DB_RETRY_TOTAL_MS', 8000), breakerThreshold: int('PROCTOR_DB_BREAKER_THRESHOLD', 5), breakerCooldownMs: int('PROCTOR_DB_BREAKER_COOLDOWN_MS', 5000), waitAtStartMs: int('PROCTOR_DB_WAIT_AT_START_MS', 60000) },
    tls: { keyFile: env.PROCTOR_TLS_KEY_FILE || null, certFile: env.PROCTOR_TLS_CERT_FILE || null },
    channels: {
      smtpUrl: env.PROCTOR_SMTP_URL || null, mailFrom: env.PROCTOR_MAIL_FROM || null, opsEmail: env.PROCTOR_OPS_EMAIL || null, supportEmail: env.PROCTOR_SUPPORT_EMAIL || null,
      smsUrl: env.PROCTOR_SMS_URL || null, smsToken: env.PROCTOR_SMS_TOKEN || null, smsTemplate: (() => { try { return env.PROCTOR_SMS_TEMPLATE ? JSON.parse(env.PROCTOR_SMS_TEMPLATE) : null; } catch { throw new ConfigError('Invalid configuration:\n - PROCTOR_SMS_TEMPLATE must be JSON'); } })(),
      pagerUrl: env.PROCTOR_OPS_PAGER_URL || null, pagerToken: env.PROCTOR_OPS_PAGER_TOKEN || null, pagerTemplate: (() => { try { return env.PROCTOR_OPS_PAGER_TEMPLATE ? JSON.parse(env.PROCTOR_OPS_PAGER_TEMPLATE) : null; } catch { return null; } })(),
      helpdeskUrl: env.PROCTOR_HELPDESK_URL || null, helpdeskToken: env.PROCTOR_HELPDESK_TOKEN || null,
      contactUrl: env.PROCTOR_PORTAL_CONTACT_URL || null, // e.g. https://portal.example/api/contacts/{ref}
      pullBaseUrl: env.PROCTOR_PORTAL_API_URL || null, // base of the portal pull API (exams, roster, answers), see docs/INTEGRATION.md
    },
    tokenSecret,
    webhook: { secret: webhookSecret, url: env.PROCTOR_PORTAL_WEBHOOK_URL || null },
    keys,
    activeKey,
    evidenceDir: env.PROCTOR_EVIDENCE_DIR,
    publicBaseUrl: env.PROCTOR_PUBLIC_BASE_URL || 'http://localhost:8080',
    requireHttps: env.PROCTOR_REQUIRE_HTTPS ? env.PROCTOR_REQUIRE_HTTPS === '1' : env.NODE_ENV === 'production',
    corsOrigins: (env.PROCTOR_CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
    mfaRoles: (env.PROCTOR_MFA_ROLES || 'admin,exam_officer,supervisor,reviewer').split(',').map((s) => s.trim()).filter(Boolean),
    requirePia: env.PROCTOR_REQUIRE_PIA !== '0',
    jobs: { enabled: env.PROCTOR_JOBS !== '0' },
    sharedRateLimits: env.PROCTOR_SHARED_RATE_LIMITS === '1',
    b5: {
      env: env.NODE_ENV || 'development',
      requestTimeoutMs: int('PROCTOR_REQUEST_TIMEOUT_MS', 30000), evidenceTimeoutMs: int('PROCTOR_EVIDENCE_TIMEOUT_MS', 60000),
      responseValidation: ['off', 'monitor', 'enforce'].includes(env.PROCTOR_RESPONSE_VALIDATION) ? env.PROCTOR_RESPONSE_VALIDATION : 'monitor',
      maxJsonDepth: int('PROCTOR_MAX_JSON_DEPTH', 12), maxJsonNodes: int('PROCTOR_MAX_JSON_NODES', 20000),
      uploadMaxChunks: int('PROCTOR_UPLOAD_MAX_CHUNKS', 4000), uploadMaxBytes: int('PROCTOR_UPLOAD_MAX_BYTES', 512 * 1024 * 1024),
      drainTimeoutMs: int('PROCTOR_DRAIN_TIMEOUT_MS', 20000), memoryLimitMb: int('PROCTOR_MEMORY_LIMIT_MB', 1024),
      queueMaxQueued: int('PROCTOR_QUEUE_MAX_QUEUED', 5000), supportedApiVersions: (env.PROCTOR_API_VERSIONS || '1').split(',').map((x) => x.trim()).filter(Boolean),
      routeLimits: (() => { try { return env.PROCTOR_ROUTE_LIMITS ? JSON.parse(env.PROCTOR_ROUTE_LIMITS) : {}; } catch { throw new ConfigError('Invalid configuration:\n - PROCTOR_ROUTE_LIMITS must be JSON'); } })(),
      requireCoi: env.PROCTOR_REQUIRE_COI === '1', requireClosureChecklist: env.PROCTOR_REQUIRE_CLOSURE_CHECKLIST === '1', reviewSlaDays: int('PROCTOR_REVIEW_SLA_DAYS', 5), slowQueryMs: int('PROCTOR_SLOW_QUERY_MS', 200),
      backupDir: env.PROCTOR_BACKUP_DIR || null, backupMaxAgeHours: int('PROCTOR_BACKUP_MAX_AGE_HOURS', 26),
    },
    media: { provider: env.PROCTOR_VIDEO_PROVIDER === 'external' ? 'external' : 'p2p', iceServers: (() => { try { return JSON.parse(env.PROCTOR_ICE_SERVERS || '[]'); } catch { return []; } })(),
      external: { url: env.PROCTOR_VIDEO_URL || null, apiKey: env.PROCTOR_VIDEO_API_KEY || null, apiSecret: env.PROCTOR_VIDEO_API_SECRET || null, webhookSecret: env.PROCTOR_VIDEO_WEBHOOK_SECRET || null } },
  };
}

export default defineService(
  { code: 'PRO-SEC-009', key: 'secrets', name: 'Secrets Management', status: 'built' },
  (ctx) => ({
    /** Redacted view for diagnostics — never exposes values. */
    describe() {
      const c = ctx.config;
      return {
        institutionId: c.institutionId,
        keyIds: Object.keys(c.keys),
        activeKey: c.activeKey,
        secretsPresent: { jwt: !!c.jwt.secret, token: !!c.tokenSecret, webhook: !!c.webhook.secret },
        evidenceDir: c.evidenceDir,
      };
    },
  }),
);
