import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { put, rows, one, nowIso } from './_util.js';
import { pj } from '../../kernel/util.js';
import { gate } from '../live/_media.js';

const VIEW_PERM = { primary_cam: 'live.media.view', secondary_cam: 'live.media.view', screen: 'live.media.view', mic: 'audio.live.view' };
const FINISHED = ['submitted', 'closed', 'terminated', 'abandoned'];

export default defineService(
  { code: 'PRO-B7-MED-021', key: 'b7LiveViewAuthz', name: 'Live-View Authorization', status: 'built' },
  (ctx) => ({
    /** One decision for "may this person watch this feed of this session now?": role permission, assignment for assigned-only roles, institution, session still running, examination policy allows streaming, and a stated purpose. Every decision (allow or deny) is recorded. */
    async decide(principal, sessionId, kind, { purpose = '' } = {}) {
      const reasons = []; const perm = VIEW_PERM[kind]; if (!perm) reasons.push('unknown_stream_kind');
      const s = await one(ctx, 'SELECT id,institution_id,state,policy_snapshot FROM proctoring_sessions WHERE id=$1', [sessionId]); if (!s) reasons.push('unknown_session');
      if (perm && s) {
        try { await ctx.svc.rbac.authorize(principal, perm, { sessionId }); } catch (e) { reasons.push(String(e.message).includes('assigned') ? 'not_assigned' : String(e.message).includes('institution') ? 'other_institution' : 'role_not_permitted'); }
        if (FINISHED.includes(s.state)) reasons.push('session_finished'); const g = gate(pj(s.policy_snapshot), kind); if (!g.allowed) reasons.push(g.reason); if (String(purpose).trim().length < 5) reasons.push('purpose_required');
      }
      const allowed = reasons.length === 0; await put(ctx, 'b7_live_view_decisions', { actor: principal.userRef, session_id: sessionId, stream_kind: String(kind).slice(0, 20), allowed: allowed ? 1 : 0, reason: allowed ? 'allowed' : reasons.join(','), at: nowIso(ctx) });
      return { allowed, reasons };
    },
    async require(principal, sessionId, kind, opts) { const d = await this.decide(principal, sessionId, kind, opts); if (!d.allowed) throw forbidden(`Live view refused: ${d.reasons.join(', ')}`, 'live_view_denied'); return d; },
    async denials({ sinceIso = null, limit = 100 } = {}) { return (await rows(ctx, `SELECT actor,session_id,stream_kind,reason,at FROM b7_live_view_decisions WHERE allowed=0 ${sinceIso ? 'AND at >= $2' : ''} ORDER BY at DESC LIMIT $1`, sinceIso ? [Math.min(500, limit), sinceIso] : [Math.min(500, limit)])); },
  }),
);
