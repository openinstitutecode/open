import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { j, ms, pj, uuid } from '../../kernel/util.js';

const PER_SESSION_QUEUE = 5, GLOBAL_QUEUE = 200, DEFAULT_TTL_SEC = 30, OPEN_AFTER = 3, COOL_MS = 60000, MAX_ATTEMPTS = 2;
const SINKS = { face_presence: 'facePresenceModel', face_count: 'multipleFaceIndicator', head_pose: 'headPose', obstruction: 'obstructionModel' };
const SINK_METHOD = { face_presence: 'report', face_count: 'report', head_pose: 'report', obstruction: 'observe' };

export default defineService(
  { code: 'PRO-AI-017', key: 'aiIsolation', name: 'AI Service Isolation', status: 'built' },
  (ctx) => ({
    /** Adapter for a separately deployed CV service. `fetcher` is injectable. The runner receives {sessionId, detector, payload} and must return the detector's report object. */
    httpRunner(url, { fetcher = fetch, timeoutMs = 4000 } = {}) {
      return async (job) => {
        const res = await fetcher(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: j(job), signal: AbortSignal.timeout(timeoutMs) });
        if (!res.ok) throw new Error(`cv service ${res.status}`);
        return res.json();
      };
    },
    registerRunner(detector, fn) { if (!SINKS[detector]) throw badRequest(`unknown detector ${detector}`); (ctx._aiRunners ||= new Map()).set(detector, fn); },
    hasRunner: (detector) => !!ctx._aiRunners?.get(detector),

    /** Request path: validate and INSERT a row. No inference ever runs here, so a slow or dead CV service cannot slow an exam request. */
    async enqueue(session, detector, payload, { ttlSec = DEFAULT_TTL_SEC } = {}) {
      if (!SINKS[detector]) throw badRequest(`detector must be one of ${Object.keys(SINKS).join(', ')}`);
      if (ctx.svc.b5AiKillSwitch && !(await ctx.svc.b5AiKillSwitch.isEnabled(detector))) return { queued: false, reason: 'disabled_by_operator' };
      if (!pj(session.policy_snapshot).ai.acceptClientIndicators) return { queued: false, reason: 'client_indicators_not_accepted' };
      if (payload?.frame !== undefined && !(await ctx.svc.onDevice.framesAllowed(session.id))) return { queued: false, reason: 'frames_not_allowed_in_current_mode' };
      const circuit = await this.circuit(detector);
      if (circuit.state === 'open') { await this.noteDegraded(session, detector); return { queued: false, reason: 'service_unavailable' }; }
      const budget = ctx.svc.processingBudget.admit(session.id, `job:${detector}`);
      if (!budget.ok) return { queued: false, reason: budget.reason };
      const mine = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM ai_jobs WHERE session_id=$1 AND status='queued'", [session.id])).rows[0].n);
      const all = Number((await ctx.db.query("SELECT COUNT(*) AS n FROM ai_jobs WHERE status='queued'")).rows[0].n);
      if (mine >= PER_SESSION_QUEUE || all >= GLOBAL_QUEUE) return { queued: false, reason: 'queue_full' };
      const id = uuid();
      await ctx.db.query("INSERT INTO ai_jobs (id, session_id, detector, payload, status, attempts, created_at, deadline_at) VALUES ($1,$2,$3,$4,'queued',0,$5,$6)", [id, session.id, detector, j(payload ?? {}), ctx.nowIso(), new Date(ctx.clock.now() + Math.min(120, Math.max(5, ttlSec)) * 1000).toISOString()]);
      return { queued: true, jobId: id };
    },

    async circuit(detector) {
      const c = (await ctx.db.query('SELECT * FROM ai_circuits WHERE detector=$1', [detector])).rows[0];
      if (!c) return { state: 'closed', failures: 0 };
      if (c.state === 'open' && ctx.clock.now() - ms(c.opened_at) >= COOL_MS) return { state: 'half_open', failures: c.consecutive_failures };
      return { state: c.state, failures: c.consecutive_failures };
    },
    async _setCircuit(detector, state, failures) {
      const exists = (await ctx.db.query('SELECT detector FROM ai_circuits WHERE detector=$1', [detector])).rows[0];
      const openedAt = state === 'open' ? ctx.nowIso() : null;
      if (exists) await ctx.db.query('UPDATE ai_circuits SET state=$1, consecutive_failures=$2, opened_at=$3, updated_at=$4 WHERE detector=$5', [state, failures, openedAt, ctx.nowIso(), detector]);
      else await ctx.db.query('INSERT INTO ai_circuits (detector, state, consecutive_failures, opened_at, updated_at) VALUES ($1,$2,$3,$4,$5)', [detector, state, failures, openedAt, ctx.nowIso()]);
    },
    async noteDegraded(session, detector) {
      await ctx.record(session.id, { type: 'ai_service_degraded', payload: { detector, effect: 'no analysis result exists for this period; absence of indicators is not evidence of absence' }, clientKey: `degraded:${detector}:${Math.floor(ctx.clock.now() / 600000)}` });
    },

    /** Worker (scheduler): expires stale jobs, runs due ones with a hard timeout, feeds results through the normal detector gates. */
    async drain({ maxJobs = 10, timeoutMs = 5000 } = {}) {
      const stats = { done: 0, failed: 0, expired: 0, retried: 0, skippedOpen: 0 };
      const exp = await ctx.db.query("UPDATE ai_jobs SET status='expired', finished_at=$1 WHERE status='queued' AND deadline_at < $1", [ctx.nowIso()]);
      stats.expired = exp.rowCount;
      const jobs = (await ctx.db.query("SELECT * FROM ai_jobs WHERE status='queued' ORDER BY created_at, id LIMIT $1", [maxJobs])).rows;
      for (const job of jobs) {
        const circuit = await this.circuit(job.detector);
        if (circuit.state === 'open') { stats.skippedOpen++; continue; }
        const run = ctx._aiRunners?.get(job.detector);
        const claim = await ctx.db.query("UPDATE ai_jobs SET status='running', started_at=$1, attempts=attempts+1 WHERE id=$2 AND status='queued'", [ctx.nowIso(), job.id]);
        if (!claim.rowCount) continue;
        const t0 = Date.now();
        try {
          if (!run) throw new Error('no runner registered for ' + job.detector);
          const result = await Promise.race([run({ sessionId: job.session_id, detector: job.detector, payload: pj(job.payload, {}) }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs).unref?.())]);
          const session = (await ctx.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [job.session_id])).rows[0];
          const out = session ? await ctx.svc[SINKS[job.detector]][SINK_METHOD[job.detector]](session, result) : { skipped: 'session_gone' };
          await ctx.db.query("UPDATE ai_jobs SET status='done', result=$1, finished_at=$2 WHERE id=$3", [j(out), ctx.nowIso(), job.id]);
          await ctx.svc.b6InferenceMetrics?.record({ model: job.detector, capability: job.detector, latencyMs: Date.now() - t0, ok: true }).catch(() => {});
          await this._setCircuit(job.detector, 'closed', 0);
          await ctx.svc.aiHealth.report(job.detector, 'ok');
          stats.done++;
        } catch (e) {
          await ctx.svc.b6InferenceMetrics?.record({ model: job.detector, capability: job.detector, latencyMs: Date.now() - t0, ok: false, error: e.message }).catch(() => {});
          const failures = circuit.failures + 1;
          const final = job.attempts + 1 >= MAX_ATTEMPTS;
          await ctx.db.query('UPDATE ai_jobs SET status=$1, error=$2, finished_at=$3 WHERE id=$4', [final ? 'failed' : 'queued', String(e.message).slice(0, 200), final ? ctx.nowIso() : null, job.id]);
          final ? stats.failed++ : stats.retried++;
          if (failures >= OPEN_AFTER || circuit.state === 'half_open') { await this._setCircuit(job.detector, 'open', failures); await ctx.svc.aiHealth.report(job.detector, 'down', { error: String(e.message).slice(0, 100) }); }
          else await this._setCircuit(job.detector, 'closed', failures);
        }
      }
      return stats;
    },
    async stats() {
      const rows = (await ctx.db.query('SELECT status, COUNT(*) AS n FROM ai_jobs GROUP BY status')).rows;
      return { jobs: Object.fromEntries(rows.map((r) => [r.status, Number(r.n)])), runners: [...(ctx._aiRunners?.keys() || [])] };
    },
  }),
);
