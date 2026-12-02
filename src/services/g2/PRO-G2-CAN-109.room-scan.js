import { defineService } from '../../kernel/define.js';
import {
  conflict,
  badRequest,
  candSession,
  policyOf,
  put,
  rows,
  one,
  nowIso,
  FINISHED,
  text,
  oneOfList,
} from './_g2.js';

const on = (m) => m && m !== 'off';

export default defineService(
  {
    code: 'PRO-G2-CAN-109',
    key: 'g2CanRoomScan',
    name: 'Guided Room Scan',
    status: 'ui_untested',
    limitations:
      'The steps and their completion are recorded and tested through the API. The service cannot see what the candidate showed to the camera; a person judges that from the recording where the policy keeps one.',
  },
  (ctx) => {
    function catalogue(pol) {
      const steps = [
        {
          key: 'desk',
          title: 'Your desk',
          instruction:
            'Slowly show the top of your desk, left to right. Remove papers, phones and books you may not use.',
          seconds: 10,
          required: true,
        },
        {
          key: 'under_desk',
          title: 'Under the desk',
          instruction:
            'Tilt the camera down so the space under your desk and your chair can be seen.',
          seconds: 6,
          required: true,
        },
        {
          key: 'walls',
          title: 'The walls around you',
          instruction:
            'Turn the camera slowly around the room. Notes or screens on the walls should be visible if they exist.',
          seconds: 15,
          required: true,
        },
        {
          key: 'door',
          title: 'The door',
          instruction: 'Show the door so it can be seen that you are alone. Close it if you can.',
          seconds: 5,
          required: false,
        },
      ];
      if (on(pol.secondaryCamera?.mode))
        steps.push({
          key: 'second_view',
          title: 'Second camera view',
          instruction:
            'Check that your phone shows your desk and both hands, as in the placement guide.',
          seconds: 8,
          required: pol.secondaryCamera.mode === 'required',
        });
      if (on(pol.screen?.mode))
        steps.push({
          key: 'screens',
          title: 'Other screens',
          instruction: 'Show that no other screen is switched on near you, or switch it off.',
          seconds: 6,
          required: true,
        });
      return steps;
    }
    return {
      async steps(p, sessionId) {
        const s = await candSession(ctx, p, sessionId);
        const done = await rows(
          ctx,
          'SELECT step_key, status, note, at FROM g2_room_scan WHERE session_id=$1',
          [sessionId],
        );
        const map = new Map(done.map((d) => [d.step_key, d]));
        const list = catalogue(policyOf(s)).map((st) => ({
          ...st,
          status: map.get(st.key)?.status || 'todo',
          at: map.get(st.key)?.at || null,
        }));
        const requiredLeft = list.filter((x) => x.required && x.status !== 'done').length;
        return { sessionId, steps: list, complete: requiredLeft === 0, requiredLeft };
      },

      async mark(p, sessionId, { stepKey, status = 'done', note } = {}) {
        const s = await candSession(ctx, p, sessionId);
        if (FINISHED.includes(s.state))
          throw conflict('Your session has ended.', 'session_finished');
        oneOfList(status, ['done', 'skipped'], 'status');
        const step = catalogue(policyOf(s)).find((x) => x.key === stepKey);
        if (!step)
          throw badRequest(
            'That step is not part of your room scan',
            { fields: ['stepKey'] },
            'unknown_step',
          );
        if (status === 'skipped' && step.required)
          throw conflict(
            'This step is required and cannot be skipped. Ask your invigilator if you cannot do it.',
            'step_required',
          );
        const n = text(note, 'note', { required: false, max: 300 });
        const prior = await one(
          ctx,
          'SELECT id FROM g2_room_scan WHERE session_id=$1 AND step_key=$2',
          [sessionId, stepKey],
        );
        if (prior)
          await ctx.db.query('UPDATE g2_room_scan SET status=$1, note=$2, at=$3 WHERE id=$4', [
            status,
            n || null,
            nowIso(ctx),
            prior.id,
          ]);
        else
          await put(ctx, 'g2_room_scan', {
            session_id: sessionId,
            step_key: stepKey,
            status,
            note: n || null,
            at: nowIso(ctx),
          });
        const after = await this.steps(p, sessionId);
        if (after.complete)
          await ctx
            .record(sessionId, {
              type: 'room_scan_completed',
              payload: { steps: after.steps.length },
            })
            .catch(() => {});
        return after;
      },

      async reset(p, sessionId) {
        await candSession(ctx, p, sessionId);
        const r = await ctx.db.query('DELETE FROM g2_room_scan WHERE session_id=$1', [sessionId]);
        return { cleared: r.rowCount };
      },
    };
  },
);
