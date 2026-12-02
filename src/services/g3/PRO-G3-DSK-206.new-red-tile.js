import { defineService } from '../../kernel/define.js';
import { need, ownerOf, rows, nowIso, boardTiles, prefsRow } from './_g3.js';
import { whyWords as whyOf } from './PRO-G3-DSK-202.board-query.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-206',
    key: 'g3DskBoardAttention',
    name: 'New Red Tile Announcer',
    status: 'blackbox',
    limitations:
      'The server decides which tiles are newly critical and records that the person was told. The sound itself (Web Audio) and the screen flash were NOT heard or seen by a person; they need a real browser with sound.',
  },
  (ctx) => ({
    /**
     * Returns tiles that are critical now and that this person has not been told about at their current band.
     * Calling it marks them as seen, so each tile announces once per time it turns red, not on every refresh.
     * A tile that stops being critical is forgotten, so it announces again if it turns red later.
     */
    async poll(p, { markSeen = true } = {}) {
      need(ctx, p, 'live.board.view');
      const owner = ownerOf(p);
      const prefs = await prefsRow(ctx, owner);
      const tiles = await boardTiles(ctx, p, null);
      const critical = tiles.filter((t) => t.band === 'critical');
      const seen = new Map(
        (
          await rows(ctx, 'SELECT session_id, band FROM g3_attention_seen WHERE owner=$1', [owner])
        ).map((r) => [r.session_id, r.band]),
      );
      const fresh = critical.filter((t) => seen.get(t.sessionId) !== 'critical');

      if (markSeen) {
        const now = nowIso(ctx);
        for (const t of fresh) {
          await ctx.db.query(
            `INSERT INTO g3_attention_seen (owner, session_id, band, seen_at) VALUES ($1,$2,'critical',$3)
             ON CONFLICT (owner, session_id) DO UPDATE SET band='critical', seen_at=$3`,
            [owner, t.sessionId, now],
          );
        }
        const stillCritical = new Set(critical.map((t) => t.sessionId));
        for (const [sid] of seen) {
          if (!stillCritical.has(sid))
            await ctx.db.query('DELETE FROM g3_attention_seen WHERE owner=$1 AND session_id=$2', [
              owner,
              sid,
            ]);
        }
      }
      return {
        newCritical: fresh.map((t) => ({
          sessionId: t.sessionId,
          studentRef: t.studentRef,
          examId: t.examId,
          why: whyOf(t),
        })),
        criticalNow: critical.length,
        cue: { sound: !!Number(prefs.sound), flash: !!Number(prefs.flash) },
        checkedAt: nowIso(ctx),
        nowMs: ctx.clock.now(),
      };
    },

    /** Forget what was announced (used by the person's "announce everything again" button). */
    async resetSeen(p) {
      need(ctx, p, 'live.board.view');
      await ctx.db.query('DELETE FROM g3_attention_seen WHERE owner=$1', [ownerOf(p)]);
      return { reset: true };
    },
  }),
);
