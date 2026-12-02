import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

export const CLASSES = { live_alert: 0, session: 1, review: 2, batch: 3 };
const AGING_MS = 5000;

export default defineService(
  { code: 'PRO-B7-AIM-023', key: 'b7InferencePriority', name: 'Real-Time Inference Prioritization', status: 'built' },
  (ctx) => {
    const state = (ctx.b7InferQueue ||= { q: [], running: 0, limit: 2, maxQueue: 500, dropped: 0 });
    const pump = () => { while (state.running < state.limit && state.q.length) { const now = ctx.clock.now(); state.q.sort((a, b) => (a.cls - Math.floor((now - a.at) / AGING_MS)) - (b.cls - Math.floor((now - b.at) / AGING_MS)) || a.at - b.at); const job = state.q.shift(); state.running++; Promise.resolve().then(job.fn).then(job.resolve, job.reject).finally(() => { state.running--; pump(); }); } };
    return {
      /** Runs fn when a slot is free. Lower class numbers go first; a waiting job gains one class level every 5 s so batch work is delayed but never starved. When the queue is full, new batch/review work is refused first, while live alerts are always admitted (the oldest batch job is dropped to make room). */
      submit(cls, fn) {
        if (!(cls in CLASSES)) throw badRequest(`class must be one of ${Object.keys(CLASSES).join(', ')}`); const rank = CLASSES[cls];
        if (state.q.length >= state.maxQueue) { if (rank >= CLASSES.review) { state.dropped++; return Promise.reject(Object.assign(new Error('inference queue full'), { code: 'queue_full' })); } const i = state.q.map((j) => j.cls).lastIndexOf(CLASSES.batch); if (i >= 0) { const [d] = state.q.splice(i, 1); state.dropped++; d.reject(Object.assign(new Error('dropped for a higher-priority request'), { code: 'preempted' })); } }
        return new Promise((resolve, reject) => { state.q.push({ cls: rank, fn, resolve, reject, at: ctx.clock.now() }); pump(); });
      },
      configure({ limit, maxQueue }) { if (limit) state.limit = Math.max(1, Math.min(32, limit)); if (maxQueue) state.maxQueue = Math.max(1, maxQueue); return this.stats(); },
      stats() { const by = {}; for (const j of state.q) { const k = Object.keys(CLASSES).find((x) => CLASSES[x] === j.cls); by[k] = (by[k] || 0) + 1; } return { running: state.running, limit: state.limit, queued: state.q.length, byClass: by, dropped: state.dropped, maxQueue: state.maxQueue }; },
    };
  },
);
