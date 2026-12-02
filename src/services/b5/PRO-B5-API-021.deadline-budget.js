import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';
import { currentRequest } from '../../kernel/reqctx.js';
import { withTimeout } from './_util.js';

export default defineService(
  { code: 'PRO-B5-API-021', key: 'b5DeadlineBudget', name: 'Downstream Timeout Budgets', status: 'built' },
  () => ({
    /** Milliseconds left in the current request's budget (Infinity outside a request). */
    remaining() { const rc = currentRequest(); return rc?.deadlineAt ? rc.deadlineAt - Date.now() : Infinity; },
    /** A nested call may never be given more time than the request has left (minus a reserve for building the response). */
    clamp(wantedMs, reserveMs = 250) { const left = this.remaining() - reserveMs; return Math.max(1, Math.min(wantedMs, Number.isFinite(left) ? left : wantedMs)); },
    async call(fn, { maxMs = 5000, label = 'downstream call' } = {}) {
      if (this.remaining() <= 0) throw new AppError(504, 'deadline_exceeded', 'No time left in this request for the downstream call');
      return withTimeout(Promise.resolve().then(fn), this.clamp(maxMs), label);
    },
  }),
);
