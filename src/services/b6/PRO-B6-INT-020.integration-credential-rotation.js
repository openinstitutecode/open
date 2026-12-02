import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-INT-020', key: 'b6IntegrationRotation', name: 'Integration Credential Rotation', status: 'built' },
  (ctx) => ({
    /** The portal webhook secret is rotated by overlap: both secrets verify inbound calls while the portal switches; outbound signing moves only on activation. */
    async start(principal, newSecret) { return ctx.svc.b6SecretRotation.stage(principal, 'webhook', newSecret); },
    async finish(principal, fp, overlapMinutes = 60) { return ctx.svc.b6SecretRotation.activate(principal, 'webhook', fp, { overlapMinutes }); },
    /** Proof the overlap works before the operator commits: a signature made with the staged secret must verify, and one made with a stranger's must not. */
    async selfTest(principal, fp) {
      need(ctx, principal, 'security.manage'); const { sign } = await import('../integration/PRO-INTG-010.webhooks.js'); const staged = ctx.svc.b6SecretRotation.candidates('webhook'); if (!staged.length) throw badRequest('no staged webhook secret');
      const body = JSON.stringify({ probe: true }); const t = ctx.clock.now(); const results = [];
      for (const sec of staged) { const h = sign(sec, t, body); try { ctx.svc.webhooks.verifyInbound(h, body); results.push({ accepted: true }); } catch { results.push({ accepted: false }); } }
      let stranger = false; try { ctx.svc.webhooks.verifyInbound(sign('x'.repeat(40), t, body), body); stranger = true; } catch { /* expected */ }
      await auditAs(ctx, principal, 'integration.rotation.selftest', 'secret', 'webhook', { fingerprint: fp }); return { stagedAccepted: results.every((r) => r.accepted), strangerRejected: !stranger, at: iso(t) };
    },
    async status() { return (await ctx.svc.b6SecretRotation.status()).filter((r) => r.name === 'webhook'); },
  }),
);
