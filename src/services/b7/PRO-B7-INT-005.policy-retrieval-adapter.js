import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { hmacHex } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B7-INT-005', key: 'b7PolicyRetrieval', name: 'Policy Retrieval Adapter', status: 'blackbox', limitations: 'Request signing, response validation and the rule that the portal can only choose among known profiles (never lower a locked setting) are tested with an injected portal. NOT run against the real MEASUR portal; the endpoint path is an assumption documented in docs/INTEGRATION.md.' },
  (ctx) => ({
    /** What the portal may ask for: a profile name, extra time and a free-text instruction for staff. It can never set individual policy keys; those come only from the institution's approved policy chain. */
    validate(body, examId) {
      if (!body || typeof body !== 'object') throw badRequest('portal policy response must be an object'); const out = { examId, profile: null, extraMinutes: 0, instructions: null, ignored: [] };
      if (body.profile !== undefined) { if (!ctx.svc.profiles.names().includes(body.profile)) throw badRequest(`unknown security profile "${String(body.profile).slice(0, 40)}"`, null, 'unknown_profile'); out.profile = body.profile; }
      if (body.extraMinutes !== undefined) { if (!Number.isInteger(body.extraMinutes) || body.extraMinutes < 0 || body.extraMinutes > 240) throw badRequest('extraMinutes must be a whole number from 0 to 240'); out.extraMinutes = body.extraMinutes; }
      if (body.instructions !== undefined) out.instructions = String(body.instructions).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 1000);
      for (const k of Object.keys(body)) if (!['profile', 'extraMinutes', 'instructions', 'examId'].includes(k)) out.ignored.push(k); return out;
    },
    async fetch(examId, { fetchImpl = ctx.fetchImpl || globalThis.fetch } = {}) {
      const base = ctx.config.channels?.pullBaseUrl; if (!base) throw badRequest('portal API is not configured', null, 'portal_not_configured'); const path = `/v1/exams/${encodeURIComponent(examId)}/proctoring-policy`; const ts = ctx.clock.now();
      const res = await fetchImpl(base.replace(/\/$/, '') + path, { headers: { 'x-proctor-signature': `t=${ts},v1=${hmacHex(ctx.config.webhook.secret, `${ts}.${path}`)}` }, signal: AbortSignal.timeout(8000) }); if (!res.ok) throw badRequest(`portal HTTP ${res.status}`, null, 'portal_error'); return this.validate(await res.json(), examId);
    },
    /** Applies a validated answer to the synced exam: only the profile, and only when no live session would change under a candidate. */
    async apply(principal, examId, fetched) {
      if (!ctx.svc.rbac.hasPermission(principal, 'portal.sync')) throw badRequest('portal.sync required'); const live = (await ctx.db.query("SELECT COUNT(*) AS n FROM proctoring_sessions WHERE exam_id=$1 AND state NOT IN ('submitted','closed','terminated','abandoned')", [examId])).rows[0].n;
      if (Number(live) && fetched.profile) return { applied: false, reason: 'live_sessions', liveSessions: Number(live) }; if (fetched.profile) await ctx.db.query('UPDATE portal_exams SET profile=$1, synced_at=$2 WHERE exam_id=$3', [fetched.profile, ctx.nowIso(), examId]); return { applied: !!fetched.profile, profile: fetched.profile };
    },
  }),
);
