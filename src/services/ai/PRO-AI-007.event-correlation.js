import { defineService } from '../../kernel/define.js';
import { j, ms, uuid } from '../../kernel/util.js';

/** Cross-channel patterns. Each needs signals from at least TWO independent channels inside the window. */
export const PATTERNS = [
  { id: 'C-FACE-AND-FOCUS', windowSec: 60, needs: [['face_absence_prolonged', 'indicator_face_absent'], ['focus_lost', 'visibility_hidden', 'fullscreen_exit']], title: 'Face not visible and window focus lost close together' },
  { id: 'C-AUDIO-AND-FACE', windowSec: 45, needs: [['audio_activity_sustained', 'indicator_audio_activity'], ['indicator_head_pose', 'head_pose_sustained', 'face_absence_prolonged', 'indicator_multiple_faces', 'multiple_faces_sustained']], title: 'Sustained audio activity with a camera indicator' },
  { id: 'C-DISPLAY-AND-SCREEN', windowSec: 60, needs: [['display_change'], ['screen_share_stopped', 'focus_lost']], title: 'Display change with screen-share/focus change' },
];

export default defineService(
  {
    code: 'PRO-AI-007', key: 'correlation', name: 'Event Correlation', status: 'blackbox',
    limitations: 'Rule-based correlation is complete and tested with simulated events; it is only as good as the indicator feeds, and the client detectors have not run on real video here.',
  },
  (ctx) => ({
    /** Looks back from `ev` for the complementary signals of each pattern; creates ONE correlated review alert per pattern per bucket. */
    async evaluate(session, ev) {
      const made = [];
      for (const p of PATTERNS) {
        const mine = p.needs.findIndex((group) => group.includes(ev.type));
        if (mine < 0) continue;
        const since = new Date(ev.occurredAt - p.windowSec * 1000).toISOString();
        const until = new Date(ev.occurredAt + 1000).toISOString();
        const found = [{ id: ev.id, seq: ev.seq, type: ev.type, severity: ev.severity }];
        let complete = true;
        for (let i = 0; i < p.needs.length; i++) {
          if (i === mine) continue;
          const ph = p.needs[i].map((_, k) => `$${k + 4}`).join(',');
          const other = (await ctx.db.query(`SELECT id, seq, type, severity FROM proctoring_events WHERE session_id=$1 AND occurred_at >= $2 AND occurred_at <= $3 AND type IN (${ph}) ORDER BY occurred_at DESC LIMIT 1`, [session.id, since, until, ...p.needs[i]])).rows[0];
          if (!other) { complete = false; break; }
          found.push({ id: other.id, seq: Number(other.seq), type: other.type, severity: other.severity });
        }
        if (!complete) continue;
        const bucket = Math.floor(ev.occurredAt / (p.windowSec * 1000));
        try {
          await ctx.db.query("INSERT INTO proctoring_alerts (id, session_id, rule_id, dedupe_key, kind, severity, title, explanation, confidence, status, created_at) VALUES ($1,$2,$3,$4,'ai_indicator','medium',$5,$6,NULL,'open',$7)",
            [uuid(), session.id, p.id, `${p.id}:${bucket}`, p.title, j({ rule: p.id, contributingEvents: found, source: 'correlation', note: 'Two independent signals close together; still only a prompt for human review' }), ctx.nowIso()]);
          made.push(p.id);
        } catch (e) { if (!ctx.db.isUniqueViolation(e)) throw e; }
      }
      return made;
    },
  }),
);
