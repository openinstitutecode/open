import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { need } from './_util.js';
import { UNITS } from '../../lib/service-manifest.js';

/** Recovery order: a unit cannot start before what it needs. Minutes are planning estimates for an installation of this size, to be replaced by measured times from drills (recovery_drills). */
const STEPS = [
  { unit: 'database', title: 'Restore the PostgreSQL database from the latest verified backup and run pending migrations', minutes: 45, verify: 'SELECT COUNT(*) FROM proctoring_sessions; node scripts/migrate.js --status' },
  { unit: 'evidence-store', title: 'Restore the encrypted evidence volume (restoreEvidence) and confirm the master keys are available from their separate store', minutes: 30, verify: 'verifyBackup(<dir>) and a test decrypt of one item' },
  { unit: 'proctor-api', title: 'Start the API against the restored database', minutes: 10, verify: 'GET /v1/health and /v1/ready' },
  { unit: 'job-worker', title: 'Start the job worker; confirm leases are reaped and schedules resume', minutes: 10, verify: 'GET /v1/admin/jobs/stats shows no stuck leases' },
  { unit: 'integration-gateway', title: 'Re-enable portal delivery; replay events that did not deliver', minutes: 15, verify: 'integration outbox drains; no dead rows' },
  { unit: 'media-signalling', title: 'Confirm signalling and relay servers; test a candidate connection', minutes: 10, verify: 'ICE probe (b7IceConfig.check) reaches STUN/TURN' },
  { unit: 'notification-service', title: 'Confirm e-mail, SMS and pager channels deliver a test message', minutes: 10, verify: 'send a test notice; check delivery receipts' },
  { unit: 'ai-intake', title: 'Confirm the kill switch state and model pins', minutes: 5, verify: 'GET /v1/admin/ai/status' },
];

export default defineService(
  { code: 'PRO-B7-DEP-016', key: 'b7DrRunbook', name: 'Disaster Recovery Runbook Generator', status: 'built' },
  (ctx) => ({
    /** Builds the ordered recovery runbook for this installation from its declared units, checks the estimated total against the recovery-time objective, and states the data-loss window implied by the backup interval against the recovery-point objective. */
    generate({ rtoMinutes = 240, rpoMinutes = 60, backupIntervalMinutes = 1440, walArchiving = false } = {}) {
      if (![rtoMinutes, rpoMinutes, backupIntervalMinutes].every((n) => Number.isInteger(n) && n > 0)) throw badRequest('rtoMinutes, rpoMinutes and backupIntervalMinutes must be positive integers'); const known = new Set(UNITS.map((u) => u.id)); const steps = STEPS.filter((s) => known.has(s.unit)).map((s, i) => ({ order: i + 1, ...s })); const total = steps.reduce((a, s) => a + s.minutes, 0); const worstLossMinutes = walArchiving ? 5 : backupIntervalMinutes;
      return { objectives: { rtoMinutes, rpoMinutes }, steps, estimatedMinutes: total, meetsRto: total <= rtoMinutes, worstCaseDataLossMinutes: worstLossMinutes, meetsRpo: worstLossMinutes <= rpoMinutes, gaps: [...(total > rtoMinutes ? [`estimated recovery ${total} min exceeds the ${rtoMinutes} min objective: parallelise steps or pre-stage a standby`] : []), ...(worstLossMinutes > rpoMinutes ? [`a ${backupIntervalMinutes}-minute backup interval can lose up to ${worstLossMinutes} minutes of work; enable WAL archiving or back up more often`] : [])], assumptions: 'Step durations are estimates; replace them with times measured in recovery drills.' };
    },
    /** Saves the generated runbook in the runbook registry so it is found from the "disaster" trigger. */
    async store(principal, opts = {}) { need(ctx, principal, 'ops.manage'); const g = this.generate(opts); const rb = await ctx.svc.b7Runbooks.upsert(principal, { code: 'RB-DISASTER-RECOVERY', title: 'Disaster recovery', triggerKind: 'disaster', steps: g.steps.map((s) => `${s.order}. [${s.unit}] ${s.title} (about ${s.minutes} min). Verify: ${s.verify}`), source: 'generated' }); return { runbook: rb.code, ...g }; },
  }),
);
