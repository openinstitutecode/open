/**
 * Background sweeps. Each job is independent; a failure in one is logged and reported to health monitoring and never stops the others.
 * Single-instance assumption: run ONE worker (PROCTOR_JOBS=1) per database, or add an advisory lock if you scale out (see DEPLOYMENT.md).
 */
import { mediaFor } from '../services/live/_media.js';

export function jobList(ctx) {
  const S = ctx.svc;
  return [
    ['heartbeat', 5000, () => S.heartbeat.sweep()],
    ['audio', 5000, () => S.audioInterruption.sweep()],
    ['screen', 5000, () => S.screenInterruption.sweep()],
    ['primary_cam', 5000, () => S.cameraDisconnect.sweep()],
    ['secondary_cam', 5000, () => S.secondaryLoss.sweep()],
    ['timer', 5000, () => S.timer.sweep()],
    ['pause_expiry', 5000, () => S.pauseRules.sweepExpired()],
    ['abandoned', 30000, () => S.abandoned.sweep()],
    ['risk', 15000, () => S.riskScore.recomputeLive()],
    ['outbox', 5000, () => S.webhooks.deliverDue()],
    ['reconcile', 60000, () => S.attemptReconciliation.run()],
    // retention now runs as the durable, replay-controlled job 'retention.sweep' (PRO-B5-JOB-015) scheduled by b5JobSchedules
    ['evidence_integrity', 900000, () => S.evidenceIntegrity.sweep()],
    ['media', 5000, () => mediaFor(ctx).sweep()],
    ['ai_jobs', 3000, () => S.aiIsolation.drain()],
    ['audio_listen_cap', 60000, () => S.liveAudio.enforceCap()],
    ['audio_retention_cap', 3600000, () => S.audioRetention.enforceCaps()],
    ['shared_limits_prune', 600000, () => (ctx.config.sharedRateLimits ? S.rateLimit.pruneShared() : null)],
    ['selfcheck', 60000, () => S.health.selfCheck()],
    ['jwks', 600000, () => S.portalAuth.refreshKeys()],
    ['portal_pull', 300000, () => S.portalPull.runAll()],
    // ── Batch 5 ──
    ['b5_job_worker', 2000, () => S.b5JobQueue.runOnce({ worker: S.b5JobShutdownRecovery.worker })],
    ['b5_job_schedules', 15000, () => S.b5JobSchedules.tick()],
    ['b5_job_leases', 15000, () => S.b5JobLeases.reapExpired()],
    ['b5_job_stuck', 60000, () => S.b5JobStuck.detect()],
    ['b5_events', 2000, () => S.b5EventDelivery.dispatchDue()],
    ['b5_event_lag', 60000, () => S.b5EventLag.lag()],
    ['b5_event_retention', 3600000, () => S.b5EventRetention.purge()],
    ['b5_notifications', 5000, () => S.b5NotifOutbox.dispatchDue()],
    ['b5_review_deadlines', 600000, () => S.b5ReviewDeadlines.scan()],
    ['b5_capacity', 3600000, () => S.b5Capacity.sample()],
    ['b5_idempotency_prune', 3600000, () => S.b5Idempotency.prune()],
  ];
}

export function startJobs(ctx) {
  const timers = [];
  const running = new Set();
  for (const [name, every, fn] of jobList(ctx)) {
    const tick = async () => {
      if (running.has(name)) return; // never overlap a slow run
      running.add(name);
      try {
        // Failure isolation (PRO-B5-SVC-017): repeated failure quarantines this one job for a cooldown; every other job keeps running.
        const r = ctx.svc.b5FailureIsolation ? await ctx.svc.b5FailureIsolation.run(`job:${name}`, fn, { threshold: 5, cooldownMs: 60000 }) : { value: await fn() };
        if (r.error) throw new Error(r.error);
      } catch (e) {
        ctx.log.error?.(`[job:${name}] ${e.message}`);
        await ctx.svc.health.report(`job:${name}`, 'degraded', { error: e.message }).catch(() => {});
      } finally { running.delete(name); }
    };
    const t = setInterval(tick, every);
    t.unref?.();
    timers.push(t);
  }
  return () => timers.forEach(clearInterval);
}
