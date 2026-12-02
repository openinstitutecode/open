import { defineService } from '../../kernel/define.js';
import {
  need,
  oneScoped,
  rows,
  one,
  put,
  nowIso,
  text,
  oneOfList,
  conflict,
  notFound,
  audit,
  MINUTE,
  ms,
  policyOf,
} from './_g3.js';

const KINDS = {
  screen: { perm: ['live.media.view', 'live.media.view.assigned'], minutes: 10, label: 'screen' },
  secondary: {
    perm: ['live.media.view', 'live.media.view.assigned'],
    minutes: 15,
    label: 'second camera',
  },
};
const MAX_OPEN_PER_PERSON = 3;

export default defineService(
  {
    code: 'PRO-G3-DSK-217',
    key: 'g3DskLiveViews',
    name: 'Screen and Second-Camera Viewing Grants',
    status: 'blackbox',
    limitations:
      'The server decides whether a view is allowed, time-boxes it, limits how many one person can hold and records it. The live video itself runs through the media service and was NOT watched in a browser. Covers FE-DSK-217 (screen) and FE-DSK-218 (second camera).',
  },
  (ctx) => {
    const panelFor = (p, sid, kind) =>
      kind === 'screen'
        ? ctx.svc.b8InvScreen.panel(p, sid)
        : ctx.svc.b8InvSecondary.monitor(p, sid);

    /** Whether policy allows staff to watch this kind of feed, with the reason when it does not. */
    function policyAllows(s, kind) {
      const pol = policyOf(s);
      if (kind === 'screen') {
        if (!pol.screen || pol.screen.mode === 'off')
          return { ok: false, why: "This exam does not record or share the candidate's screen." };
        if (pol.screen.staffView === false)
          return {
            ok: false,
            why: 'The policy for this exam does not let staff watch the screen live.',
          };
      } else {
        const mode = pol.secondaryCamera?.mode || 'off';
        if (mode === 'off') return { ok: false, why: 'This exam does not use a second camera.' };
        if (pol.secondaryCamera?.staffView === false)
          return {
            ok: false,
            why: 'The policy for this exam does not let staff watch the second camera live.',
          };
      }
      return { ok: true, why: null };
    }

    return {
      /** Everything the page needs before it asks to watch: the panel, whether policy allows it, and any grant you already hold. */
      async status(p, sessionId, kind) {
        oneOfList(kind, Object.keys(KINDS), 'kind');
        need(ctx, p, 'live.board.view');
        const s = await oneScoped(ctx, p, sessionId);
        const allowed = policyAllows(s, kind);
        const now = nowIso(ctx);
        const grant = await one(
          ctx,
          'SELECT * FROM g3_live_views WHERE session_id=$1 AND actor=$2 AND kind=$3 AND ended_at IS NULL AND expires_at>$4 ORDER BY started_at DESC LIMIT 1',
          [sessionId, p.userRef, kind, now],
        );
        const canView =
          ctx.svc.rbac.hasPermission(p, 'live.media.view') ||
          ctx.svc.rbac.hasPermission(p, 'live.media.view.assigned');
        return {
          sessionId,
          kind,
          label: KINDS[kind].label,
          panel: await panelFor(p, sessionId, kind),
          policy: allowed,
          permitted: canView,
          grant: grant && {
            id: grant.id,
            expiresAt: grant.expires_at,
            secondsLeft: Math.max(0, Math.round((ms(grant.expires_at) - ctx.clock.now()) / 1000)),
          },
          grantMinutes: KINDS[kind].minutes,
        };
      },

      async request(p, sessionId, { kind, reason } = {}) {
        oneOfList(kind, Object.keys(KINDS), 'kind');
        need(ctx, p, ...KINDS[kind].perm);
        const s = await oneScoped(ctx, p, sessionId);
        const allowed = policyAllows(s, kind);
        if (!allowed.ok) throw conflict(allowed.why, 'view_not_allowed');
        if (['waiting', 'submitted', 'closed', 'terminated', 'abandoned'].includes(s.state))
          throw conflict(
            `The ${KINDS[kind].label} cannot be watched while the session is ${s.state}.`,
            'session_not_live',
          );
        const why = text(reason, 'reason', { min: 5, max: 200 });
        const now = nowIso(ctx);
        const open = await rows(
          ctx,
          'SELECT id, session_id, kind FROM g3_live_views WHERE actor=$1 AND ended_at IS NULL AND expires_at>$2',
          [p.userRef, now],
        );
        if (open.length >= MAX_OPEN_PER_PERSON)
          throw conflict(
            `You are already watching ${open.length} feeds. Stop one first.`,
            'too_many_views',
          );
        const same = open.find((o) => o.session_id === sessionId && o.kind === kind);
        if (same) return { id: same.id, alreadyOpen: true };
        const expires = new Date(ctx.clock.now() + KINDS[kind].minutes * MINUTE).toISOString();
        const id = await put(ctx, 'g3_live_views', {
          session_id: sessionId,
          actor: p.userRef,
          kind,
          reason: why,
          started_at: now,
          expires_at: expires,
          ended_at: null,
        });
        await ctx
          .record(sessionId, { type: 'staff_live_view_started', payload: { kind, by: p.userRef } })
          .catch(() => {});
        await audit(ctx, p, 'desk.live_view', 'session', sessionId, { kind, reason: why });
        return { id, kind, expiresAt: expires, minutes: KINDS[kind].minutes };
      },

      async end(p, viewId) {
        need(ctx, p, 'live.board.view');
        const v = await one(ctx, 'SELECT * FROM g3_live_views WHERE id=$1 AND actor=$2', [
          viewId,
          p.userRef,
        ]);
        if (!v) throw notFound('No such view');
        if (!v.ended_at)
          await ctx.db.query('UPDATE g3_live_views SET ended_at=$1 WHERE id=$2', [
            nowIso(ctx),
            viewId,
          ]);
        return { ended: true };
      },

      /** Who has watched this session's screen or second camera. Supervisors see everyone, others see their own. */
      async history(p, sessionId) {
        need(ctx, p, 'live.board.view');
        await oneScoped(ctx, p, sessionId);
        const all = ctx.svc.rbac.hasPermission(p, 'oversight.view');
        const list = await rows(
          ctx,
          `SELECT * FROM g3_live_views WHERE session_id=$1 ${all ? '' : 'AND actor=$2'} ORDER BY started_at DESC LIMIT 100`,
          all ? [sessionId] : [sessionId, p.userRef],
        );
        return {
          scope: all ? 'everyone' : 'you',
          items: list.map((r) => ({
            id: r.id,
            by: r.actor,
            kind: r.kind,
            reason: r.reason,
            startedAt: r.started_at,
            endedAt: r.ended_at,
            expiresAt: r.expires_at,
          })),
        };
      },
    };
  },
);
