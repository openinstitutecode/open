import { defineService } from '../../kernel/define.js';
import { conflict, candSession, put, one, nowIso, FINISHED, text, flag } from './_g2.js';

/** Finishing with this much time left asks the candidate to type a word first. */
const EARLY_MS = 10 * 60 * 1000;
const PHRASE = 'FINISH';

export default defineService(
  {
    code: 'PRO-G2-CAN-142',
    key: 'g2CanSubmitReview',
    name: 'Review Before Submit and Early-Finish Confirmation',
    status: 'ui_untested',
    limitations:
      "The typed word is a guard against accidental clicks, checked here and recorded. The final submission still goes through the existing live submission route, which does not require the word, so this is a safeguard in the candidate's page, not a lock in the server.",
  },
  (ctx) => ({
    /** What is unanswered or flagged, how much time is left, and whether a typed confirmation will be asked. */
    async review(p, sessionId) {
      const s = await candSession(ctx, p, sessionId);
      if (FINISHED.includes(s.state)) throw conflict('Your session has ended.', 'session_finished');
      const nav = await ctx.svc.g2CanNavigator.navigator(p, sessionId);
      const t = await ctx.svc.g2CanNavigator.time(p, sessionId);
      const early = t.remainingMs !== null && t.remainingMs > EARLY_MS;
      return {
        sessionId,
        remainingMs: t.remainingMs,
        totals: nav.totals,
        unanswered: nav.items
          .filter((x) => !x.answered)
          .map((x) => ({ ref: x.ref, number: x.number })),
        flagged: nav.items.filter((x) => x.flagged).map((x) => ({ ref: x.ref, number: x.number })),
        earlyFinish: early,
        phrase: early ? PHRASE : null,
        warning: nav.totals.unanswered
          ? `${nav.totals.unanswered} question${nav.totals.unanswered === 1 ? ' is' : 's are'} not answered.`
          : null,
        irreversible: 'After you submit you cannot go back or change any answer.',
      };
    },

    /** Records that the candidate confirmed. The page then calls the live submit route. */
    async confirm(p, sessionId, { typed } = {}) {
      const r = await this.review(p, sessionId);
      const ok =
        !r.earlyFinish ||
        String(typed || '')
          .trim()
          .toUpperCase() === PHRASE;
      if (!ok)
        throw conflict(`Type ${PHRASE} to confirm you want to finish early.`, 'phrase_required');
      await put(ctx, 'g2_submit_intents', {
        session_id: sessionId,
        time_left_ms: Math.max(0, Math.round(r.remainingMs || 0)),
        phrase_required: flag(r.earlyFinish),
        phrase_ok: flag(ok),
        unanswered: r.totals.unanswered,
        flagged: r.totals.flagged,
        at: nowIso(ctx),
      });
      await ctx
        .record(sessionId, {
          type: 'early_finish_intent',
          payload: { early: r.earlyFinish, unanswered: r.totals.unanswered },
        })
        .catch(() => {});
      return { confirmed: true, proceed: 'submit', note: text(null, 'n', { required: false }) };
    },

    async lastIntent(p, sessionId) {
      await candSession(ctx, p, sessionId);
      return one(
        ctx,
        'SELECT time_left_ms, unanswered, flagged, at FROM g2_submit_intents WHERE session_id=$1 ORDER BY at DESC',
        [sessionId],
      );
    },
  }),
);
