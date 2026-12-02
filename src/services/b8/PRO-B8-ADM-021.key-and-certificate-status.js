import { defineService } from '../../kernel/define.js';
import { need, can, rows, one, count, put, nowIso, audit, pageOf, paged, round, pct, median, percentile, DAY, HOUR, hex, badRequest, conflict, forbidden, notFound, marks, SEV_RANK, newId } from './_b8.js';
import { ms, iso, pj, j, sha256 } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B8-ADM-021', key: 'b8AdmKeyCerts', name: "Key and Certificate Status", status: 'ui_untested', limitations: "The back end (data gathering, rules and validation) is tested through the API; the console page (public/app/console.html) was NOT opened in a browser." },
  (ctx) => ({

    /** Certificates by days left, secret rotations by state, and the last evidence key rotation, with what needs doing first. */
    async status(p) {
      need(ctx, p, 'security.manage', 'admin.console'); const now = ctx.clock.now(); const certs = await rows(ctx, 'SELECT target,subject,valid_to,days_left,ok,at FROM b6_cert_checks ORDER BY at DESC LIMIT 200'); const seen = new Map(); for (const c of certs) if (!seen.has(c.target)) seen.set(c.target, c);
      const cert = [...seen.values()].map((c) => { const d = c.valid_to ? Math.floor((ms(c.valid_to) - now) / DAY) : null; return { target: c.target, subject: c.subject, validTo: c.valid_to, daysLeft: d, state: !Number(c.ok) ? 'invalid' : d === null ? 'unknown' : d < 0 ? 'expired' : d < 14 ? 'renew_now' : d < 30 ? 'renew_soon' : 'ok', checkedAt: c.at }; });
      const sec = await rows(ctx, 'SELECT name,state,fingerprint,activated_at,retire_after FROM b6_secret_rotations ORDER BY staged_at DESC LIMIT 100'); const stale = sec.filter((s) => s.state === 'active' && s.activated_at && now - ms(s.activated_at) > 365 * DAY).map((s) => s.name); const kr = await one(ctx, 'SELECT from_key,to_key,total,done,failed,status,finished_at FROM b6_evidence_key_rotations ORDER BY started_at DESC LIMIT 1');
      return { certificates: cert.sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999)), secrets: { active: sec.filter((s) => s.state === 'active').length, staged: sec.filter((s) => s.state === 'staged').length, olderThanAYear: stale }, evidenceKeys: { activeKeyId: ctx.config.keys?.activeId || null, lastRotation: kr ? { status: kr.status, done: Number(kr.done), failed: Number(kr.failed), total: Number(kr.total) } : null }, doFirst: [...cert.filter((c) => ['expired', 'invalid', 'renew_now'].includes(c.state)).map((c) => `Certificate for ${c.target}: ${c.state}`), ...stale.map((n) => `Rotate secret ${n}`)] };
    },
  }),
);
