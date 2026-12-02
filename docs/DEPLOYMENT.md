# Deployment

## Requirements
Node.js 22+, PostgreSQL 14+ (the SQLite adapter is in-memory and for tests only), a persistent volume for `PROCTOR_EVIDENCE_DIR`, HTTPS in front of (or inside) the service. Browser cameras and screen capture only work on HTTPS (or localhost).

## Minimum configuration
```
PROCTOR_JWT_SECRET=<32+ chars>        PROCTOR_TOKEN_SECRET=<32+ chars, different>
PROCTOR_WEBHOOK_SECRET=<32+ chars>    PROCTOR_INSTITUTION_ID=measur
PROCTOR_KEYS={"k1":"<base64 of 32 random bytes>"}   PROCTOR_ACTIVE_KEY=k1
PROCTOR_EVIDENCE_DIR=/var/lib/proctoring/evidence
DATABASE_URL=postgres://...           PROCTOR_PUBLIC_BASE_URL=https://exams.measur.example
PROCTOR_REQUIRE_HTTPS=1               PROCTOR_OIDC_ISSUER=https://portal.measur.example
PROCTOR_PORTAL_WEBHOOK_URL=https://portal.measur.example/webhooks/proctoring
```
Optional: `PROCTOR_PORTAL_API_URL`, `PROCTOR_PORTAL_CONTACT_URL`, `PROCTOR_SMTP_URL` + `PROCTOR_MAIL_FROM`, `PROCTOR_SMS_URL`/`PROCTOR_SMS_TOKEN`/`PROCTOR_SMS_TEMPLATE`, `PROCTOR_OPS_EMAIL`, `PROCTOR_OPS_PAGER_URL`, `PROCTOR_HELPDESK_URL`, `PROCTOR_TLS_KEY_FILE`/`PROCTOR_TLS_CERT_FILE`, `PROCTOR_ICE_SERVERS` (TURN, needed for candidates behind strict networks), `PROCTOR_VIDEO_*` (external media server), `PROCTOR_TRUST_PROXY=1` behind a proxy. The service refuses to start with a list of every invalid setting.

## Steps
1. `npm install --omit=dev pg` (the `pg` package is the one dependency; it could not be installed in the build environment, so the production database path has not been run here).
2. Apply migrations on start (automatic) or `node scripts/migrate.js`.
3. Run `node src/index.js` (Docker: `deploy/Dockerfile`). Pages: `/app`, `/pair` (phone), `/client/*.js`.
4. Point the portal at `/app/candidate.html?exam=…#token=…` etc. (docs/INTEGRATION.md).
5. Staff: set up authenticator apps (`/app/admin.html` → Security).
6. **Before the first real exam**: run the dry-run in docs/HANDOVER.md with real devices.

## Reverse proxy notes
Allow WebSocket-free long polling on `/v1/live/*`; pass `X-Forwarded-Proto`; do not cache `/app/*` (the service sends `no-cache`); the pages need `Permissions-Policy` for camera/microphone/display-capture, which the service sets, so do not override it.

## Reference portal
`PROCTOR_URL=http://localhost:8080 PROCTOR_WEBHOOK_SECRET=… npm run portal:reference` starts a demo portal on :9090 (JWKS, login, pull API, webhook receiver, contact lookup).
