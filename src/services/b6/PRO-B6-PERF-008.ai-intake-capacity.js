import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { isolatedContext, seedSessions, recordPerf, drive } from './_scenario.js';
import { stats, need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-008', key: 'b6AiIntakeCapacity', name: 'AI Intake Capacity Test', status: 'built' },
  (ctx) => ({
    /** Models run on the candidate's device in this architecture, so the server-side AI cost is the intake of indicators: validation, severity, tamper-evident append and rule evaluation per event. This measures that path (and the inference-metrics write) under concurrency. It does NOT measure model inference speed. */
    async run(principal, { sessions = 40, eventsPerSession = 50, concurrency = 8 } = {}) {
      need(ctx, principal, 'perf.run'); if (sessions * eventsPerSession > 20000) throw badRequest('capped at 20,000 events'); const t0 = Date.now(); const iso = await isolatedContext(); try {
        const ids = await seedSessions(iso.db, { ctx: iso.ctx, count: sessions, policyPatch: { ai: { acceptClientIndicators: true } } }); const TYPES = ['indicator_face_absent', 'indicator_head_pose', 'indicator_audio_activity', 'indicator_camera_obstructed'];
        const r = await drive(sessions * eventsPerSession, concurrency, async (i) => { const s = ids[i % sessions]; await iso.ctx.record(s, { type: TYPES[i % TYPES.length], source: 'client', confidence: 0.5 + (i % 50) / 100, modelRef: 'scenario-model@1', payload: { i }, clientKey: `k${i}` }); await iso.ctx.svc.b6InferenceMetrics.record({ model: 'scenario-model', capability: 'indicator', latencyMs: 1, ok: true }); });
        const rep = await iso.ctx.svc.b6InferenceMetrics.report({ sinceMs: 3600000 }); const results = { events: sessions * eventsPerSession, eventsPerSec: r.throughput * 1, latencyMs: stats(r.lat), errors: r.errors, errorKinds: r.errs, metricsRecorded: rep[0]?.calls ?? 0, serverSideInferenceMeasured: false };
        const id = await recordPerf(ctx, { kind: 'ai_intake_capacity', params: { sessions, eventsPerSession, concurrency }, results, ok: r.errors === 0, durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await iso.close(); }
    },
  }),
);
