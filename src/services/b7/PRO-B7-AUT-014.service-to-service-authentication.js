import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { unauthorized, badRequest } from '../../kernel/errors.js';

export const WINDOW_MS = 60000;

export default defineService(
  { code: 'PRO-B7-AUT-014', key: 'b7ServiceAuth', name: 'Service-to-Service Authentication', status: 'built' },
  (ctx) => {
    const seen = (ctx.b7ServiceNonces ||= new Map());
    const secretFor = (caller) => { const s = ctx.config.serviceSecrets?.[caller] || (process.env.PROCTOR_SERVICE_SECRETS ? JSON.parse(process.env.PROCTOR_SERVICE_SECRETS)[caller] : null); return s || null; };
    const canon = ({ caller, audience, method, path, ts, nonce, bodyHash }) => [caller, audience, String(method).toUpperCase(), path, ts, nonce, bodyHash].join('\n');
    return {
      /** Headers a calling service attaches: caller, audience (who the message is for), timestamp, one-time nonce and a signature over method, path and the body hash, so a captured request cannot be re-aimed at another service, path or body. */
      sign({ caller, audience, method, path, body = '', secret }) {
        if (!secret) throw badRequest('secret required'); const ts = String(ctx.clock.now()); const nonce = crypto.randomBytes(12).toString('hex'); const bodyHash = crypto.createHash('sha256').update(body).digest('hex');
        return { 'x-svc-caller': caller, 'x-svc-audience': audience, 'x-svc-ts': ts, 'x-svc-nonce': nonce, 'x-svc-body': bodyHash, 'x-svc-sig': crypto.createHmac('sha256', secret).update(canon({ caller, audience, method, path, ts, nonce, bodyHash })).digest('hex') };
      },
      verify({ headers, method, path, body = '', audience = 'proctor-api', secrets = null }) {
        const h = (k) => headers[k] || headers[k.toLowerCase()]; const caller = h('x-svc-caller'); if (!caller) throw unauthorized('Missing service credentials', 'svc_missing'); const secret = secrets ? secrets[caller] : secretFor(caller); if (!secret) throw unauthorized('Unknown calling service', 'svc_unknown');
        if (h('x-svc-audience') !== audience) throw unauthorized('Message is addressed to another service', 'svc_audience'); const ts = Number(h('x-svc-ts')); if (!Number.isFinite(ts) || Math.abs(ctx.clock.now() - ts) > WINDOW_MS) throw unauthorized('Timestamp outside the allowed window', 'svc_stale');
        const bodyHash = crypto.createHash('sha256').update(body).digest('hex'); if (bodyHash !== h('x-svc-body')) throw unauthorized('Body does not match its hash', 'svc_body'); const want = crypto.createHmac('sha256', secret).update(canon({ caller, audience, method, path, ts: String(ts), nonce: h('x-svc-nonce'), bodyHash })).digest();
        const got = Buffer.from(String(h('x-svc-sig') || ''), 'hex'); if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) throw unauthorized('Bad service signature', 'svc_signature');
        const now = ctx.clock.now(); for (const [k, t] of seen) if (now - t > WINDOW_MS * 2) seen.delete(k); const nk = `${caller}:${h('x-svc-nonce')}`; if (seen.has(nk)) throw unauthorized('Service request replayed', 'svc_replay'); seen.set(nk, now); return { caller, principal: { userRef: `svc:${caller}`, roles: ['service'], inst: ctx.config.institutionId } };
      },
    };
  },
);
