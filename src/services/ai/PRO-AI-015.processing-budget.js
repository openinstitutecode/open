import { defineService } from '../../kernel/define.js';

const WINDOW = 60000, MAX_PER_WINDOW = 30;

export default defineService(
  { code: 'PRO-AI-015', key: 'processingBudget', name: 'Processing Efficiency', status: 'built' },
  (ctx) => ({
    /**
     * Admission budget for client-supplied AI indicators: at most 30 per session per minute, and identical (type) indicators closer than 2 s are collapsed.
     * Bounds the storage and rule-evaluation work a noisy or hostile detector can cause. Counts are in memory (single node, see LIMITATIONS).
     */
    admit(sessionId, type) {
      const now = ctx.clock.now();
      const st = (ctx._aiBudget ||= new Map());
      const cur = st.get(sessionId) || { times: [], last: {} };
      cur.times = cur.times.filter((t) => now - t < WINDOW);
      if (cur.last[type] !== undefined && now - cur.last[type] < 2000) { st.set(sessionId, cur); return { ok: false, reason: 'ai_duplicate_collapsed' }; }
      if (cur.times.length >= MAX_PER_WINDOW) { st.set(sessionId, cur); return { ok: false, reason: 'ai_rate_limited' }; }
      cur.times.push(now); cur.last[type] = now; st.set(sessionId, cur);
      return { ok: true };
    },
    limits: () => ({ windowMs: WINDOW, maxPerWindow: MAX_PER_WINDOW, collapseMs: 2000 }),
  }),
);
