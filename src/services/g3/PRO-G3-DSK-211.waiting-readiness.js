import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, one, asJson, policyOf, ms, minutesOf } from './_g3.js';

const words = (k) =>
  String(k)
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
import { loadSession } from '../../kernel/loaders.js';

const OK = 'ok';
const WAIT = 'waiting';
const PROBLEM = 'problem';
const INFO = 'info';

/**
 * Everything a person at the desk would want to know before letting this candidate in, as a list of checks.
 * A check has a state: ok, waiting (not done yet), problem (done and wrong) or info (nothing required).
 */
export async function readinessOf(ctx, s) {
  const checks = [];
  const add = (key, label, state, detail, required = true) =>
    checks.push({ key, label, state, detail, required });

  const idc = await one(
    ctx,
    'SELECT status, method, reviewer, updated_at FROM identity_checks WHERE session_id=$1 ORDER BY updated_at DESC LIMIT 1',
    [s.id],
  );
  if (!idc) add('identity', 'Identity', WAIT, 'No identity check has been made yet.');
  else if (['passed', 'manual_passed'].includes(idc.status))
    add(
      'identity',
      'Identity',
      OK,
      idc.status === 'manual_passed' ? `Checked by ${idc.reviewer || 'staff'}.` : 'Passed.',
    );
  else if (idc.status === 'failed')
    add(
      'identity',
      'Identity',
      PROBLEM,
      'The identity check failed. A person must review it before admission.',
    );
  else add('identity', 'Identity', WAIT, 'The identity check is waiting for a decision.');

  const consent = await one(
    ctx,
    'SELECT accepted_at FROM consents WHERE session_id=$1 ORDER BY accepted_at DESC LIMIT 1',
    [s.id],
  );
  add(
    'consent',
    'Consent',
    consent ? OK : WAIT,
    consent ? 'Notice accepted.' : 'The candidate has not accepted the monitoring notice.',
  );

  const read = await one(ctx, 'SELECT at FROM g2_instruction_receipts WHERE session_id=$1', [s.id]);
  add(
    'instructions',
    'Instructions',
    read ? OK : INFO,
    read ? 'Read in full.' : 'Not confirmed as read. Admission does not depend on it.',
    false,
  );

  const streams = await rows(
    ctx,
    'SELECT kind, state, last_frame_at FROM proctoring_streams WHERE session_id=$1',
    [s.id],
  );
  const labels = {
    primary_cam: 'Camera',
    mic: 'Microphone',
    screen: 'Screen',
    secondary_cam: 'Second camera',
  };
  for (const kind of Object.keys(labels)) {
    const st = streams.find((x) => x.kind === kind);
    if (!st) add(kind, labels[kind], INFO, 'Not used for this exam, or not started.', false);
    else if (st.state === 'live') add(kind, labels[kind], OK, 'Sending.');
    else if (st.state === 'lost') add(kind, labels[kind], PROBLEM, 'The feed stopped.');
    else add(kind, labels[kind], WAIT, 'Expected, not sending yet.');
  }

  const net = await one(
    ctx,
    'SELECT verdict, median_ms, loss_pct, down_kbps, at FROM g2_network_tests WHERE session_id=$1 ORDER BY at DESC LIMIT 1',
    [s.id],
  );
  if (!net)
    add('network', 'Network test', INFO, 'The candidate has not run the network test.', false);
  else
    add(
      'network',
      'Network test',
      net.verdict === 'unusable' ? PROBLEM : net.verdict === 'poor' ? WAIT : OK,
      `${net.verdict} (${Math.round(net.median_ms ?? 0)} ms, ${Number(net.loss_pct).toFixed(1)}% loss).`,
      false,
    );

  const pre = asJson(s.preflight, null);
  if (!pre) add('preflight', 'Device check', WAIT, 'The device check has not run.');
  else
    add(
      'preflight',
      'Device check',
      pre.canEnter === false ? PROBLEM : OK,
      pre.canEnter === false
        ? `Blocked: ${(pre.blocking || []).join(', ') || 'see details'}.`
        : 'Passed.',
    );

  const arr = await one(
    ctx,
    'SELECT outcome, note FROM g2_arrangement_confirms WHERE session_id=$1',
    [s.id],
  );
  if (arr?.outcome === 'incorrect')
    add(
      'arrangements',
      'Arrangements',
      PROBLEM,
      `The candidate says their arrangements are wrong${arr.note ? `: ${arr.note}` : ''}.`,
    );
  else
    add(
      'arrangements',
      'Arrangements',
      arr ? OK : INFO,
      arr ? 'Confirmed by the candidate.' : 'Not confirmed by the candidate.',
      false,
    );

  const pol = policyOf(s);
  const req = await ctx.svc.waitingRoom.requirements(await loadSession(ctx, s.id));
  // The waiting-room rules decide what is required for this exam. Our own records add detail and can only make a check stricter.
  const reqById = new Map(req.items.map((i) => [i.id, i]));
  for (const c of checks) {
    const r = reqById.get(c.key);
    if (!r) {
      c.required = false;
      continue;
    }
    c.required = true;
    if (r.ok) {
      c.state = c.state === PROBLEM ? PROBLEM : OK;
      if (c.state === OK && c.detail.startsWith('No ')) c.detail = r.detail;
    } else if (c.state === OK) {
      c.state = WAIT;
      c.detail = r.detail;
    }
  }
  // Anything the rules require that none of the checks above covers still has to show.
  for (const r of req.items) {
    if (!checks.some((c) => c.key === r.id))
      add(r.id, words(r.id), r.ok ? OK : WAIT, r.detail, true);
  }
  const blockers = checks.filter((c) => c.required && c.state !== OK);
  return {
    checks,
    ready: !!req.ok && blockers.length === 0,
    systemReady: !!req.ok,
    blockers: blockers.map((c) => c.key),
    requirements: req.items,
    profile: s.profile,
    extraMinutes: Number(s.extra_minutes || 0),
    policyNotes: pol.camera?.required === false ? ['Camera is optional under this policy.'] : [],
  };
}

export default defineService(
  {
    code: 'PRO-G3-DSK-211',
    key: 'g3DskReadiness',
    name: 'Waiting-Room Readiness Details',
    status: 'ui_untested',
    limitations:
      'Combines the waiting-room rules with identity, consent, device, stream and network records. It reports; it never admits anyone. Tested through the API with seeded sessions; real camera feeds were not part of the test.',
  },
  (ctx) => ({
    async details(p, sessionId) {
      need(ctx, p, 'live.board.view');
      const s = await oneScoped(ctx, p, sessionId);
      const r = await readinessOf(ctx, s);
      const waitingMs = ctx.clock.now() - ms(s.updated_at);
      return {
        sessionId,
        studentRef: s.student_ref,
        examId: s.exam_id,
        state: s.state,
        waitingMinutes: minutesOf(waitingMs),
        ...r,
      };
    },
  }),
);
