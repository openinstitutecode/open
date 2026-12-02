import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, one, asJson, ms, minutesOf, policyOf } from './_g3.js';
import { readinessOf } from './PRO-G3-DSK-211.waiting-readiness.js';
import { connectionOf } from './PRO-G3-DSK-202.board-query.js';

export default defineService(
  {
    code: 'PRO-G3-DSK-212',
    key: 'g3DskSessionOverview',
    name: 'Session Overview Cards',
    status: 'ui_untested',
    limitations:
      'Reads records the system already holds. Tested through the API with a seeded active session; the layout on a small screen was not judged.',
  },
  (ctx) => ({
    /** Four cards that answer: who is this, what are they using, how is the line, and where are they in the exam. */
    async cards(p, sessionId) {
      need(ctx, p, 'live.board.view');
      const s = await oneScoped(ctx, p, sessionId);
      const now = ctx.clock.now();
      const ready = await readinessOf(ctx, s);
      const identity = ready.checks.find((c) => c.key === 'identity');
      const idRow = await one(
        ctx,
        'SELECT method, status, reviewer, updated_at FROM identity_checks WHERE session_id=$1 ORDER BY updated_at DESC LIMIT 1',
        [sessionId],
      );

      const streams = await rows(
        ctx,
        'SELECT kind, state, last_frame_at, lost_since, last_metrics FROM proctoring_streams WHERE session_id=$1 ORDER BY kind',
        [sessionId],
      );
      const battery = await one(
        ctx,
        'SELECT level, charging, at FROM g2_device_battery WHERE session_id=$1 ORDER BY at DESC LIMIT 1',
        [sessionId],
      );
      const net = await one(
        ctx,
        'SELECT verdict, median_ms, loss_pct, down_kbps, at FROM g2_network_tests WHERE session_id=$1 ORDER BY at DESC LIMIT 1',
        [sessionId],
      );

      const heartbeatAgeMs = s.last_heartbeat_at ? now - ms(s.last_heartbeat_at) : null;
      const lostNow = streams.filter((x) => x.state === 'lost').map((x) => x.kind);
      const tile = { heartbeatAgeMs, streams: { lost: lostNow }, connection: null };
      const drops = await rows(
        ctx,
        "SELECT occurred_at FROM proctoring_events WHERE session_id=$1 AND type IN ('heartbeat_lost','stream_lost') ORDER BY occurred_at DESC LIMIT 20",
        [sessionId],
      );

      const total =
        s.deadline_at && s.started_at
          ? ms(s.deadline_at) - ms(s.started_at) - Number(s.paused_total_ms || 0)
          : null;
      const left = s.deadline_at
        ? Math.max(0, ms(s.deadline_at) - (s.paused_at ? ms(s.paused_at) : now))
        : null;
      const accom = await rows(
        ctx,
        "SELECT kind, params FROM proctoring_accommodations WHERE student_ref=$1 AND status='approved' AND (exam_id IS NULL OR exam_id=$2)",
        [s.student_ref, s.exam_id],
      );
      return {
        sessionId,
        studentRef: s.student_ref,
        examId: s.exam_id,
        state: s.state,
        attemptNo: s.attempt_no,
        identity: {
          state: identity?.state || 'waiting',
          detail: identity?.detail,
          method: idRow?.method || null,
          reviewer: idRow?.reviewer || null,
          checkedAt: idRow?.updated_at || null,
        },
        equipment: {
          userAgent: s.user_agent || null,
          streams: streams.map((x) => ({
            kind: x.kind,
            state: x.state,
            lastFrameAgeSeconds: x.last_frame_at
              ? Math.round((now - ms(x.last_frame_at)) / 1000)
              : null,
            lostSinceMinutes: x.lost_since ? minutesOf(now - ms(x.lost_since)) : null,
          })),
          battery: battery && {
            level: Math.round(Number(battery.level) * 100),
            charging: !!Number(battery.charging),
            at: battery.at,
          },
          preflight: asJson(s.preflight, null)?.canEnter ?? null,
        },
        connection: {
          class: connectionOf(tile),
          heartbeatAgeSeconds: heartbeatAgeMs === null ? null : Math.round(heartbeatAgeMs / 1000),
          lostStreams: lostNow,
          dropsRecorded: drops.length,
          lastDropAt: drops[0]?.occurred_at || null,
          network: net && {
            verdict: net.verdict,
            medianMs: Math.round(net.median_ms ?? 0),
            lossPct: Number(net.loss_pct),
            downKbps: net.down_kbps,
            at: net.at,
          },
        },
        clock: {
          startedAt: s.started_at,
          deadlineAt: s.deadline_at,
          timeLeftMs: left,
          examLengthMs: total,
          pausedCount: Number(s.pause_count || 0),
          pausedTotalMs: Number(s.paused_total_ms || 0),
          extraMinutes: Number(s.extra_minutes || 0),
        },
        arrangements: accom.map((a) => ({ kind: a.kind, params: asJson(a.params, {}) })),
        policy: { profile: s.profile, pauseAllowed: policyOf(s).session?.pauseAllowed ?? null },
      };
    },
  }),
);
