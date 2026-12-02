import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { hmacHex } from '../../kernel/util.js';
import { put, one, nowIso } from './_util.js';

export const CACHE_MS = 60000;

export default defineService(
  { code: 'PRO-B7-INT-004', key: 'b7EligibilityAdapter', name: 'Eligibility Verification Adapter', status: 'blackbox', limitations: 'Signed request, timeout, response validation, caching, and the fail-closed / fail-open-and-flag behaviour are tested with an injected portal. NOT run against the real MEASUR portal: its eligibility endpoint path and response shape are an assumption documented in docs/INTEGRATION.md.' },
  (ctx) => {
    const cache = (ctx.b7EligCache ||= new Map());
    return {
      configured() { return !!ctx.config.channels?.pullBaseUrl; },
      /** Validates the portal's answer; anything that is not an explicit boolean `eligible` is treated as an error, never as permission. */
      normalise(body) { if (!body || typeof body.eligible !== 'boolean') throw badRequest('portal eligibility response must contain a boolean "eligible"'); const reasons = Array.isArray(body.reasons) ? body.reasons.map((r) => String(r).slice(0, 120)).slice(0, 10) : []; if (!body.eligible && !reasons.length) reasons.push('not_eligible'); return { eligible: body.eligible, reasons }; },
      /** failMode "closed" (default for high-stakes exams): an unreachable portal means not eligible now, with a retry hint. "open_flagged": candidate may proceed, but the check is recorded as unverified for staff. */
      async check({ examId, studentRef, failMode = 'closed', fetchImpl = ctx.fetchImpl || globalThis.fetch }) {
        if (!examId || !studentRef) throw badRequest('examId and studentRef required'); const key = `${examId}|${studentRef}`; const hit = cache.get(key); if (hit && ctx.clock.now() - hit.at < CACHE_MS) return { ...hit.value, cached: true };
        let value; if (!this.configured()) value = { eligible: failMode === 'open_flagged', verified: false, source: 'none', reasons: ['portal_not_configured'] };
        else { const path = `/v1/exams/${encodeURIComponent(examId)}/eligibility/${encodeURIComponent(studentRef)}`; const ts = ctx.clock.now();
          try { const res = await fetchImpl(ctx.config.channels.pullBaseUrl.replace(/\/$/, '') + path, { headers: { 'x-proctor-signature': `t=${ts},v1=${hmacHex(ctx.config.webhook.secret, `${ts}.${path}`)}` }, signal: AbortSignal.timeout(8000) }); if (!res.ok) throw new Error(`portal HTTP ${res.status}`); value = { ...this.normalise(await res.json()), verified: true, source: 'portal' }; }
          catch (e) { value = { eligible: failMode === 'open_flagged', verified: false, source: 'unavailable', reasons: ['portal_unreachable'], error: String(e.message).slice(0, 100), retryAfterSec: 30 }; } }
        await put(ctx, 'b7_eligibility_checks', { exam_id: examId, student_ref: studentRef, eligible: value.eligible ? 1 : 0, source: value.source, reason: value.reasons.join(',').slice(0, 200), at: nowIso(ctx) }); if (value.verified) cache.set(key, { at: ctx.clock.now(), value }); return value;
      },
      async last(examId, studentRef) { return one(ctx, 'SELECT eligible,source,reason,at FROM b7_eligibility_checks WHERE exam_id=$1 AND student_ref=$2 ORDER BY at DESC LIMIT 1', [examId, studentRef]); },
    };
  },
);
