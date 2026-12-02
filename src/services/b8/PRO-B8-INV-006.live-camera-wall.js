import { defineService } from '../../kernel/define.js';
import { need, scopedSessions, LIVE_STATES, badRequest } from './_b8.js';
import { signalsFor } from './_attention.js';

/** Approximate cost of showing one camera tile at each quality tier (kbps). */
export const TILE_KBPS = { high: 600, medium: 250, low: 90, still: 12 };
export default defineService(
  { code: 'PRO-B8-INV-006', key: 'b8InvWall', name: 'Live Camera Wall Planner', status: 'ui_untested', limitations: 'The tile plan (who is shown, at what quality, within the viewer\'s bandwidth) is tested through the API; real video subscription and layout (public/invigilator-wall.js) were NOT run in a browser.' },
  (ctx) => ({
    /** Chooses which candidates to show, most in need first, and the quality of each, so the wall never exceeds the invigilator's downlink. Candidates whose policy does not allow live view are listed as not shown, never silently dropped. */
    async plan(p, { examId = null, downlinkKbps = 4000, maxTiles = 16 } = {}) {
      need(ctx, p, 'live.board.view'); const budget = Number(downlinkKbps); if (!Number.isFinite(budget) || budget < 50) throw badRequest('downlinkKbps must be at least 50'); const cap = Math.min(48, Math.max(1, Number(maxTiles) || 16));
      const sessions = await scopedSessions(ctx, p, { examId, states: ['active', 'paused', 'locked'] }); const sig = await signalsFor(ctx, sessions); const allowed = []; const notShown = [];
      for (const s of sessions) { const pol = typeof s.policy_snapshot === 'string' ? JSON.parse(s.policy_snapshot) : s.policy_snapshot; const live = pol?.webcam?.liveView === true || pol?.webcam?.mode === 'live' || pol?.webcam?.liveView === 'enabled'; (live ? allowed : notShown).push({ s, g: sig.get(s.id) }); }
      allowed.sort((a, b) => b.g.score - a.g.score); const shown = []; let left = budget; const tiers = ['high', 'medium', 'low', 'still'];
      for (const a of allowed.slice(0, cap)) { const want = a.g.band === 'critical' ? 0 : a.g.band === 'attention' ? 1 : 2; let tier = null; for (let i = want; i < tiers.length; i++) if (TILE_KBPS[tiers[i]] <= left) { tier = tiers[i]; break; } if (!tier) break; left -= TILE_KBPS[tier]; shown.push({ sessionId: a.s.id, studentRef: a.s.student_ref, quality: tier, kbps: TILE_KBPS[tier], band: a.g.band, requiresPurpose: true }); }
      const shownIds = new Set(shown.map((x) => x.sessionId));
      return { downlinkKbps: budget, usedKbps: budget - left, tiles: shown, notShown: [...allowed.filter((a) => !shownIds.has(a.s.id)).map((a) => ({ sessionId: a.s.id, reason: 'over_budget_or_limit' })), ...notShown.map((n) => ({ sessionId: n.s.id, reason: 'live_view_not_enabled_by_policy' }))] };
    },
  }),
);
