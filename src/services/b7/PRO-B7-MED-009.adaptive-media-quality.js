import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { one, put, nowIso } from './_util.js';

/** Quality ladders, best first. Tier N is never below the floor a proctoring purpose needs (a face must stay recognisable; speech must stay intelligible). */
export const LADDERS = {
  primary_cam: [{ height: 720, fps: 24, kbps: 1000 }, { height: 480, fps: 20, kbps: 500 }, { height: 360, fps: 15, kbps: 280 }, { height: 240, fps: 10, kbps: 140 }],
  secondary_cam: [{ height: 720, fps: 15, kbps: 700 }, { height: 480, fps: 12, kbps: 380 }, { height: 360, fps: 8, kbps: 200 }, { height: 240, fps: 5, kbps: 100 }],
  screen: [{ height: 1080, fps: 5, kbps: 900 }, { height: 720, fps: 4, kbps: 450 }, { height: 720, fps: 2, kbps: 220 }, { height: 540, fps: 1, kbps: 90 }],
  mic: [{ height: 0, fps: 0, kbps: 32 }, { height: 0, fps: 0, kbps: 24 }, { height: 0, fps: 0, kbps: 16 }],
};
export const DOWN_AFTER = 2, UP_AFTER = 6;

export default defineService(
  { code: 'PRO-B7-MED-009', key: 'b7AdaptiveMedia', name: 'Adaptive Media Quality', status: 'built' },
  (ctx) => ({
    ladder(kind) { if (!LADDERS[kind]) throw badRequest('unknown stream kind'); return LADDERS[kind]; },
    /** Steps down after two consecutive poor readings, up after six consecutive good ones, never past the ladder ends or the policy floor tier. */
    next({ kind, tier, level, goodStreak = 0, poorStreak = 0, floorTier }) {
      const max = this.ladder(kind).length - 1; const floor = Math.min(max, floorTier ?? max); let good = goodStreak, poor = poorStreak, to = tier, reason = 'hold';
      if (level === 'poor' || level === 'fair') { poor += level === 'poor' ? 1 : 0.5; good = 0; } else { good += 1; poor = 0; }
      if (poor >= DOWN_AFTER && tier < floor) { to = tier + 1; reason = 'sustained_poor_quality'; poor = 0; } else if (poor >= DOWN_AFTER && tier >= floor) { reason = 'at_policy_floor'; }
      else if (good >= UP_AFTER && tier > 0) { to = tier - 1; reason = 'sustained_good_quality'; good = 0; }
      return { tier: to, goodStreak: good, poorStreak: poor, changed: to !== tier, reason, target: this.ladder(kind)[to] };
    },
    async observe(sessionId, kind, level, { floorTier } = {}) {
      const st = (await one(ctx, 'SELECT tier,good_streak,poor_streak FROM b7_quality_state WHERE session_id=$1 AND stream_kind=$2', [sessionId, kind])) || { tier: 0, good_streak: 0, poor_streak: 0 };
      const r = this.next({ kind, tier: Number(st.tier), level, goodStreak: Number(st.good_streak), poorStreak: Number(st.poor_streak), floorTier });
      await ctx.db.query('INSERT INTO b7_quality_state (session_id,stream_kind,tier,good_streak,poor_streak,updated_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (session_id,stream_kind) DO UPDATE SET tier=$3, good_streak=$4, poor_streak=$5, updated_at=$6', [sessionId, kind, r.tier, r.goodStreak, r.poorStreak, nowIso(ctx)]);
      if (r.changed) await put(ctx, 'b7_quality_decisions', { session_id: sessionId, stream_kind: kind, from_tier: Number(st.tier), to_tier: r.tier, reason: r.reason, at: nowIso(ctx) });
      return r;
    },
  }),
);
