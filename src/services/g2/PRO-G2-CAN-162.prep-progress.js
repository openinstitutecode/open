import { defineService } from '../../kernel/define.js';
import { candSession, loadSession, policyOf, rows, one, ms, FINISHED, percentDone } from './_g2.js';

const on = (m) => m && m !== 'off';

export default defineService(
  {
    code: 'PRO-G2-CAN-162',
    key: 'g2CanPrep',
    name: 'Preparation Progress and Multi-Exam Home',
    status: 'ui_untested',
    limitations:
      'Progress is computed from records the other services keep. A step counts as done only when its own record exists; it cannot tell whether the candidate really understood a step.',
  },
  (ctx) => {
    async function steps(p, s) {
      const pol = policyOf(s);
      const full = await loadSession(ctx, s.id);
      const receipt = await one(ctx, 'SELECT id FROM g2_instruction_receipts WHERE session_id=$1', [
        s.id,
      ]);
      const acked = await one(
        ctx,
        "SELECT id FROM b8_cand_acks WHERE session_id=$1 AND key LIKE 'instructions%'",
        [s.id],
      ).catch(() => null);
      const identity = await ctx.svc.identityStatus.satisfied(full);
      const net = await one(
        ctx,
        'SELECT id FROM g2_network_tests WHERE session_id=$1 ORDER BY at DESC',
        [s.id],
      );
      const scan = await ctx.svc.g2CanRoomScan.steps(p, s.id);
      const req = await ctx.svc.waitingRoom.requirements(full);
      const ok = (id) => req.items.find((r) => r.id === id)?.ok;
      return [
        {
          key: 'instructions',
          label: 'Read the instructions',
          done: !!(receipt || acked),
          path: 'instructions',
        },
        {
          key: 'consent',
          label: 'Confirm what is recorded',
          done: !!ok('consent'),
          path: 'consent',
        },
        { key: 'identity', label: 'Check your identity', done: !!identity.ok, path: 'identity' },
        { key: 'devices', label: 'Check your equipment', done: !!ok('preflight'), path: 'devices' },
        { key: 'network', label: 'Test your connection', done: !!net, path: 'network' },
        {
          key: 'pair',
          label: 'Connect your phone camera',
          done: !!ok('secondary_camera'),
          applies: pol.secondaryCamera?.mode === 'required',
          path: 'pair',
        },
        {
          key: 'seb',
          label: 'Open Safe Exam Browser',
          done: !!ok('seb'),
          applies: pol.lockdown?.mode === 'seb',
          path: 'seb',
        },
        {
          key: 'room',
          label: 'Scan your room',
          done: scan.complete,
          applies: on(pol.webcam?.mode),
          path: 'room',
        },
        {
          key: 'ready',
          label: 'Say you are ready',
          done: ['admitted', 'active', 'paused'].includes(s.state),
          path: 'waiting',
        },
      ];
    }
    return {
      async progress(p, sessionId) {
        const s = await candSession(ctx, p, sessionId);
        const list = await steps(p, s);
        const next = list.find((x) => x.applies !== false && !x.done) || null;
        return {
          sessionId,
          percent: percentDone(list),
          steps: list.map((x) => ({ ...x, path: `/candidate/session/${sessionId}/${x.path}` })),
          next: next
            ? {
                key: next.key,
                label: next.label,
                path: `/candidate/session/${sessionId}/${next.path}`,
              }
            : null,
        };
      },

      /** Every attempt the candidate has, newest first, with what to do next. */
      async home(p) {
        const list = await rows(
          ctx,
          `SELECT s.id, s.state, s.exam_id, s.attempt_no, s.created_at, x.title, x.opens_at, x.closes_at, x.duration_minutes
          FROM proctoring_sessions s JOIN portal_exams x ON x.exam_id=s.exam_id WHERE s.student_ref=$1 AND s.institution_id=$2 ORDER BY x.opens_at DESC`,
          [p.studentRef, p.inst],
        );
        const now = ctx.clock.now();
        const items = [];
        for (const r of list) {
          const finished = FINISHED.includes(r.state);
          let percent = finished ? 100 : null;
          let next = null;
          if (!finished) {
            const pr = await this.progress(p, r.id);
            percent = pr.percent;
            next = pr.next;
          }
          const opensIn = ms(r.opens_at) - now;
          items.push({
            sessionId: r.id,
            exam: r.title,
            state: r.state,
            attempt: Number(r.attempt_no),
            opensAt: r.opens_at,
            closesAt: r.closes_at,
            durationMinutes: Number(r.duration_minutes),
            group: finished
              ? 'past'
              : r.state === 'active' || r.state === 'paused' || r.state === 'disconnected'
                ? 'now'
                : opensIn > 0
                  ? 'upcoming'
                  : 'ready',
            opensInMs: opensIn > 0 ? opensIn : 0,
            percent,
            next,
          });
        }
        return {
          items,
          counts: {
            now: items.filter((i) => i.group === 'now').length,
            ready: items.filter((i) => i.group === 'ready').length,
            upcoming: items.filter((i) => i.group === 'upcoming').length,
            past: items.filter((i) => i.group === 'past').length,
          },
        };
      },
    };
  },
);
