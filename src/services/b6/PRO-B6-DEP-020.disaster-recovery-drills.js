import { defineService } from '../../kernel/define.js';
import { need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-DEP-020', key: 'b6RecoveryDrills', name: 'Disaster Recovery Drills', status: 'built' },
  (ctx) => ({
    /** Executes the drills this system can run itself (storage failure, database outage, backup restore) and records each one in the drill history with its measured time and corrective actions. Drills needing real infrastructure (a PostgreSQL restore, a site failover) are run by people and recorded with the same history service. */
    async run(principal, { which = ['storage_failure', 'database_outage', 'evidence_restore'] } = {}) {
      need(ctx, principal, 'recovery.manage'); const S = ctx.svc; const out = [];
      const runners = { storage_failure: () => S.b6StorageRecovery.drill(), database_outage: () => S.b6DbOutageRecovery.drill(), evidence_restore: () => S.b6BackupRestoreTest.run(principal) };
      for (const kind of which) { const fn = runners[kind]; if (!fn) { out.push({ kind, skipped: 'not automated' }); continue; } const d = await S.b6DrillHistory.start(principal, { kind, scenario: `automated ${kind.replace('_', ' ')} drill in an isolated context` });
        let res; try { res = await fn(); } catch (e) { res = { ok: false, steps: [{ name: 'drill crashed', ok: false, note: e.message }] }; } for (const s of res.steps) await S.b6DrillHistory.step(principal, d.id, { name: s.name, ok: s.ok, note: s.note || s.detail });
        const fin = await S.b6DrillHistory.finish(principal, d.id, {}); out.push({ kind, drillId: d.id, outcome: fin.outcome, measuredRtoMin: fin.measuredRtoMin, correctiveActions: fin.correctiveActions }); }
      return { drills: out, allPassed: out.every((o) => o.outcome === 'passed') };
    },
  }),
);
