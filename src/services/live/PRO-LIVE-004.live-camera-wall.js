import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';
import { gate } from './_media.js';

const MAX_TILES = 12;

export default defineService(
  { code: 'PRO-LIVE-004', key: 'cameraWall', name: 'Live Camera Wall', status: 'blackbox',
    limitations: 'The server half is tested: it chooses which candidates appear on a wall (assigned only for invigilators, risk-ordered, capped at 12 tiles, only feeds the policy allows to be viewed live) and reports each tile\'s join path. Rendering the grid and subscribing to feeds is public/invigilator-wall.js, which has NOT been run in a browser. Joining is explicit per tile, so opening the wall never silently starts viewing.' },
  (ctx) => ({
    /** Layout request: columns 1-6, tiles are the highest-priority sessions that have a live-viewable primary camera. */
    async forExam(principal, examId, { columns = 3, maxTiles = 9 } = {}) {
      const all = ctx.svc.rbac.hasPermission(principal, 'live.media.view');
      if (!all && !ctx.svc.rbac.hasPermission(principal, 'live.media.view.assigned')) throw forbidden('live.media.view required');
      const cols = Math.min(6, Math.max(1, Math.floor(Number(columns) || 3)));
      const limit = Math.min(MAX_TILES, Math.max(1, Math.floor(Number(maxTiles) || 9)));
      const sessions = (await ctx.db.query("SELECT s.*, r.state AS room_state, r.id AS room_id FROM proctoring_sessions s LEFT JOIN media_rooms r ON r.session_id = s.id AND r.kind='primary_cam' WHERE s.exam_id=$1 AND s.institution_id=$2 AND s.state IN ('active','paused','disconnected','locked') ORDER BY s.risk_score DESC, s.created_at", [examId, principal.inst])).rows;
      const tiles = []; const skipped = [];
      for (const s of sessions) {
        if (!all) { const a = await ctx.svc.assignment.current(s.id); if (a?.invigilator !== principal.userRef) continue; }
        const g = gate(pj(s.policy_snapshot), 'primary_cam');
        if (!g.allowed) { skipped.push({ sessionId: s.id, reason: g.reason }); continue; }
        if (tiles.length >= limit) { skipped.push({ sessionId: s.id, reason: 'tile_limit' }); continue; }
        tiles.push({ sessionId: s.id, studentRef: s.student_ref, state: s.state, riskScore: s.risk_score, feed: s.room_state && s.room_state !== 'closed' ? s.room_state : 'not_started', joinPath: `/v1/sessions/${s.id}/media/primary_cam/join` });
      }
      return { examId, columns: cols, rows: Math.ceil(tiles.length / cols) || 0, tiles, skipped, privacyNote: 'Opening a tile records who watched and why; feeds are not stored by this view.' };
    },
  }),
);
