import { defineService } from '../../kernel/define.js';
import { b64u, fromB64u, hmacB64u, safeEq } from '../../kernel/util.js';
import { badRequest, unauthorized } from '../../kernel/errors.js';

const TTL_MS = 15 * 60 * 1000;

export default defineService(
  { code: 'PRO-SEB-003', key: 'sebLaunch', name: 'Secure Launch Workflow', status: 'built' },
  (ctx) => ({
    /** Short-lived signed token so the .seb download is only available to the intended candidate. */
    mintLaunchToken(examId, studentRef) {
      const body = b64u(JSON.stringify({ e: examId, s: studentRef, x: ctx.clock.now() + TTL_MS }));
      return `${body}.${hmacB64u(ctx.config.tokenSecret, 'seb-launch|' + body)}`;
    },
    verifyLaunchToken(token) {
      const [body, sig] = String(token || '').split('.');
      if (!body || !sig || !safeEq(hmacB64u(ctx.config.tokenSecret, 'seb-launch|' + body), sig)) throw unauthorized('Invalid launch token');
      const t = JSON.parse(fromB64u(body).toString());
      if (ctx.clock.now() > t.x) throw unauthorized('Launch link expired — request a new one', 'launch_expired');
      return { examId: t.e, studentRef: t.s };
    },
    /**
     * sebs:// (HTTPS) / seb:// (HTTP) scheme makes an installed SEB download and apply the config at that URL.
     * Candidates without SEB get the HTTPS fallback link to the instructions page instead.
     */
    buildLink(examId, studentRef) {
      const base = new URL(ctx.config.publicBaseUrl);
      if (!['http:', 'https:'].includes(base.protocol)) throw badRequest('publicBaseUrl must be http(s)');
      const scheme = base.protocol === 'https:' ? 'sebs' : 'seb';
      const token = this.mintLaunchToken(examId, studentRef);
      return {
        sebUrl: `${scheme}://${base.host}/v1/exams/${encodeURIComponent(examId)}/seb-config?lt=${token}`,
        instructionsUrl: `${base.origin}/v1/exams/${encodeURIComponent(examId)}/seb-instructions`,
        expiresInSec: TTL_MS / 1000,
      };
    },
  }),
);
