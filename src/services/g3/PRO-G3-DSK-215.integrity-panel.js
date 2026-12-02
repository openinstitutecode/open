import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, one, ms, round } from './_g3.js';

const CLOCK_WARN_MS = 2000;
const CLOCK_BAD_MS = 10000;
const TAMPER =
  /tamper|devtools|dev_tools|extension|integrity_violation|debugger|virtual_machine|remote_control|automation/i;

export default defineService(
  {
    code: 'PRO-G3-DSK-215',
    key: 'g3DskIntegrityPanel',
    name: 'Session Integrity Panel',
    status: 'ui_untested',
    limitations:
      "Three sections: clock agreement, signs of tampering and upload health. Clock and upload figures come from what the candidate's device reported; the server cannot see what the device really did. Tested through the API with seeded records.",
  },
  (ctx) => ({
    async panel(p, sessionId) {
      need(ctx, p, 'live.board.view');
      const s = await oneScoped(ctx, p, sessionId);
      const now = ctx.clock.now();

      // Clock
      const skews = await rows(
        ctx,
        'SELECT skew_ms, at FROM b7_client_skew WHERE session_id=$1 ORDER BY at DESC LIMIT 20',
        [sessionId],
      );
      const offsets = await rows(
        ctx,
        'SELECT offset_ms, rtt_ms, at FROM b7_clock_samples WHERE session_id=$1 ORDER BY at DESC LIMIT 20',
        [sessionId],
      );
      const values = [
        ...skews.map((r) => Math.abs(Number(r.skew_ms))),
        ...offsets.map((r) => Math.abs(Number(r.offset_ms))),
      ];
      const worst = values.length ? Math.max(...values) : null;
      const clock = {
        state:
          worst === null
            ? 'unknown'
            : worst >= CLOCK_BAD_MS
              ? 'problem'
              : worst >= CLOCK_WARN_MS
                ? 'watch'
                : 'ok',
        samples: values.length,
        worstGapSeconds: worst === null ? null : round(worst / 1000, 1),
        sentence:
          worst === null
            ? "The candidate's device has not reported its clock yet."
            : worst >= CLOCK_BAD_MS
              ? `The device clock was ${round(worst / 1000, 1)} seconds away from the server. The server clock decides the deadline.`
              : worst >= CLOCK_WARN_MS
                ? 'The device clock is a little off. This does not change the deadline.'
                : 'The device clock agrees with the server.',
      };

      // Tamper: the hash chain, sealed evidence and any integrity events
      const record = await ctx.svc.b8InvIntegrity.indicator(p, sessionId);
      const signs = (
        await rows(
          ctx,
          "SELECT type, severity, occurred_at FROM proctoring_events WHERE session_id=$1 AND category='integrity' ORDER BY occurred_at DESC LIMIT 100",
          [sessionId],
        )
      ).filter((e) => TAMPER.test(e.type));
      const tamper = {
        state:
          record.state === 'broken'
            ? 'problem'
            : signs.length
              ? 'watch'
              : record.state === 'degraded'
                ? 'watch'
                : 'ok',
        recordState: record.state,
        eventsChecked: record.eventChain?.checked ?? null,
        evidenceChecked: record.evidence?.checked ?? 0,
        evidenceFailed: record.evidence?.failed?.length ?? 0,
        signs: signs
          .slice(0, 10)
          .map((e) => ({ type: e.type, severity: e.severity, at: e.occurred_at })),
        sentence:
          record.state === 'broken'
            ? "A check on the record failed. Do not rely on this session's record; tell a supervisor."
            : signs.length
              ? `${signs.length} sign${signs.length === 1 ? '' : 's'} of tampering were reported. Each one is a prompt to look, not a finding.`
              : 'The record re-checked clean and no tampering was reported.',
      };

      // Upload
      const ev = await rows(
        ctx,
        'SELECT state, expected_bytes, received_bytes FROM proctoring_evidence WHERE session_id=$1',
        [sessionId],
      );
      const uploading = ev.filter((e) => e.state === 'uploading');
      const stuck = uploading.filter((e) => Number(e.received_bytes) < Number(e.expected_bytes));
      const lastSealed = await one(
        ctx,
        "SELECT captured_at FROM proctoring_evidence WHERE session_id=$1 AND state='sealed' ORDER BY captured_at DESC LIMIT 1",
        [sessionId],
      );
      const sinceSealed = lastSealed ? now - ms(lastSealed.captured_at) : null;
      const live = ['active', 'paused', 'disconnected', 'locked'].includes(s.state);
      const upload = {
        state:
          stuck.length > 3
            ? 'problem'
            : stuck.length || (live && sinceSealed !== null && sinceSealed > 10 * 60000)
              ? 'watch'
              : 'ok',
        sealed: ev.filter((e) => e.state === 'sealed').length,
        uploading: uploading.length,
        behindBytes: stuck.reduce(
          (a, e) => a + Number(e.expected_bytes) - Number(e.received_bytes),
          0,
        ),
        minutesSinceLastSealed: sinceSealed === null ? null : Math.round(sinceSealed / 60000),
        sentence: stuck.length
          ? `${stuck.length} upload${stuck.length === 1 ? ' is' : 's are'} still arriving. A slow connection is the usual reason.`
          : live && sinceSealed !== null && sinceSealed > 10 * 60000
            ? 'Nothing new has been saved for more than ten minutes.'
            : 'Evidence is arriving and being sealed normally.',
      };

      const rank = { ok: 0, unknown: 0, watch: 1, problem: 2 };
      const worstState = [clock, tamper, upload].reduce(
        (a, b) => (rank[b.state] > rank[a] ? b.state : a),
        'ok',
      );
      return { sessionId, overall: worstState, clock, tamper, upload };
    },
  }),
);
