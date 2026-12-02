import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { isolatedContext, seedSessions, insertEvidence } from './_scenario.js';
import { need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-008', key: 'b6QaEvidenceIntegrity', name: 'Evidence Integrity Tests', status: 'built' },
  (ctx) => ({
    /** Seal-verify-tamper-detect, plus access control: an untouched item verifies; a flipped bit is caught and never served; a user without rights is refused and the refusal is logged. */
    async scenario(principal) {
      need(ctx, principal, 'qa.verify'); const iso = await isolatedContext(); try {
        const S = iso.ctx.svc; const [sid] = await seedSessions(iso.db, { ctx: iso.ctx, count: 1 }); const data = crypto.randomBytes(5000); const ev = await insertEvidence(iso.ctx, sid, data); const checks = [];
        checks.push({ name: 'untouched item verifies', ok: (await S.evidenceIntegrity.verify(ev.id)).ok === true });
        const file = S.evidenceCrypto.listChunks(sid, ev.id)[0].file; const fs = await import('node:fs'); const orig = fs.readFileSync(file); const bad = Buffer.from(orig); bad[bad.length - 3] ^= 1; fs.writeFileSync(file, bad);
        const v = await S.evidenceIntegrity.verify(ev.id); checks.push({ name: 'a one-bit change is detected', ok: v.ok === false, reason: v.reason });
        const stranger = { userRef: 'nobody', roles: ['candidate'], inst: 'measur', studentRef: 'x', mfa: false }; let denied = false; try { await S.evidenceAccess.read(stranger, ev.id, { purpose: 'review', ip: '1.1.1.1' }); } catch { denied = true; } checks.push({ name: 'a candidate cannot read evidence', ok: denied });
        const logged = Number((await iso.db.query('SELECT COUNT(*) AS n FROM proctoring_evidence_access_logs WHERE evidence_id=$1 AND allowed=0', [ev.id])).rows[0].n); checks.push({ name: 'the refusal was written to the access log', ok: logged >= 1, observed: logged });
        await recordRun(ctx, 'qa.evidence_integrity', checks.filter((c) => !c.ok).map((c) => ({ kind: 'failed', detail: c.name })), principal.userRef); return { ok: checks.every((c) => c.ok), checks };
      } finally { await iso.close(); }
    },
    async verifyProduction({ limit = 100 } = {}) { need(ctx, { userRef: 'system', roles: ['admin'], inst: 'measur' }, 'qa.verify'); return ctx.svc.evidenceIntegrity.sweep({ limit }); },
  }),
);
