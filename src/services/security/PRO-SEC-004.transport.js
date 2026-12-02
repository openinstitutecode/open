import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';

export default defineService(
  {
    code: 'PRO-SEC-004', key: 'transport', name: 'Secure Media Transport', status: 'built',
    limitations: 'TLS can terminate in this server (key and certificate files, TLS 1.2+) or at a proxy; HSTS and upgrade refusal are tested. Certificate issuance and renewal are yours. WebRTC media is encrypted by the browser (DTLS-SRTP); the real browser tests confirm media flows, not the cipher suite.',
  },
  (ctx) => ({
    isSecure(req) {
      if (req.socket && req.socket.encrypted) return true;
      return ctx.config.trustProxy && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
    },
    /** Throws 426 when HTTPS is required and the request did not arrive over TLS. */
    enforce(req) {
      if (!ctx.config.requireHttps) return;
      if (!this.isSecure(req)) throw new AppError(426, 'https_required', 'This service only accepts HTTPS');
    },
    headers(req) {
      const h = { 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'", 'referrer-policy': 'no-referrer', 'permissions-policy': 'camera=(), microphone=(), geolocation=()' };
      if (this.isSecure(req)) h['strict-transport-security'] = 'max-age=31536000; includeSubDomains';
      return h;
    },
  }),
);
