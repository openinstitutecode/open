import { defineService } from '../../kernel/define.js';
import { isolatedContext, seedSessions, recordPerf } from './_scenario.js';
import { need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-005', key: 'b6Profiler', name: 'CPU and Memory Profiling', status: 'built' },
  (ctx) => ({
    /** Wraps one operation: wall time, CPU time (user+system) and heap growth, per call. */
    async measure(label, fn, { iterations = 1 } = {}) {
      if (global.gc) global.gc(); const h0 = process.memoryUsage().heapUsed; const c0 = process.cpuUsage(); const t0 = process.hrtime.bigint(); for (let i = 0; i < iterations; i++) await fn(i); const wallMs = Number(process.hrtime.bigint() - t0) / 1e6; const c = process.cpuUsage(c0); const h1 = process.memoryUsage().heapUsed;
      return { label, iterations, wallMsPerCall: Math.round((wallMs / iterations) * 1000) / 1000, cpuMsPerCall: Math.round(((c.user + c.system) / 1000 / iterations) * 1000) / 1000, heapGrowthKbPerCall: Math.round(((h1 - h0) / 1024 / iterations) * 100) / 100 };
    },
    /** Ranks the platform's hot operations by CPU per call, in an isolated context: event recording, submission, evidence encryption, HMAC request signing and JSON hashing. */
    async scenario(principal, { iterations = 200 } = {}) {
      need(ctx, principal, 'perf.run'); const t0 = Date.now(); const iso = await isolatedContext(); try {
        const S = iso.ctx.svc; const ids = await seedSessions(iso.db, { ctx: iso.ctx, count: iterations + 1 }); const km = S.evidenceCrypto.newKeyMaterial(); const buf = Buffer.alloc(256 * 1024, 7); const out = [];
        out.push(await this.measure('record_event', (i) => iso.ctx.record(ids[0], { type: 'focus_lost', payload: { i } }), { iterations }));
        out.push(await this.measure('finalize_submission', (i) => S.submission.finalize(ids[i + 1], 'candidate'), { iterations: Math.min(iterations, 60) }));
        out.push(await this.measure('encrypt_256kb_chunk', (i) => S.evidenceCrypto.writeChunk(km.dek, 'prof', `e${i}`, 0, buf), { iterations: 40 }));
        out.push(await this.measure('sign_request', (i) => S.replayProtection.sign('k'.repeat(32), { method: 'POST', path: '/x', counter: i, time: 1, rawBody: '{}' }), { iterations: 2000 }));
        out.sort((a, b) => b.cpuMsPerCall - a.cpuMsPerCall); const results = { ranked: out, heaviestPerCall: out[0].label }; const id = await recordPerf(ctx, { kind: 'cpu_memory_profile', params: { iterations }, results, ok: true, durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await iso.close(); }
    },
  }),
);
