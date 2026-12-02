import fs from 'node:fs';
import { defineService } from '../../kernel/define.js';
import { areaOf, UNITS } from '../../lib/service-manifest.js';

export default defineService(
  { code: 'PRO-B5-SVC-013', key: 'b5StartupOrder', name: 'Service Startup Ordering', status: 'built' },
  (ctx) => ({
    plan() { const g = ctx.svc.b5DependencyGraph.graph(); if (!g.startOrder) throw new Error('dependency cycle among mandatory dependencies: ' + g.cycles.join('; ')); return g.startOrder; },
    /** Initialises units dependency-first and STOPS at the first unit whose own readiness fails, so nothing starts against an absent mandatory dependency. `probes` can override per-unit checks (tests). */
    async run(probes = {}) {
      const order = this.plan(); const initialized = []; const failedMandatory = new Set();
      const defaults = {
        database: () => ctx.db.query('SELECT 1'),
        'evidence-store': () => { fs.mkdirSync(ctx.config.evidenceDir, { recursive: true }); fs.accessSync(ctx.config.evidenceDir, fs.constants.W_OK); },
      };
      for (const id of order) {
        const u = UNITS.find((x) => x.id === id);
        const blocked = u.mandatory.find((m) => failedMandatory.has(m));
        if (blocked) return { ok: false, failedAt: id, reason: `mandatory dependency ${blocked} is unavailable`, initialized };
        const probe = probes[id] || defaults[id] || (() => { const n = ctx.registry.filter((s) => u.areas.includes(areaOf(s.code))).length; if (u.kind === 'service' && n === 0) throw new Error('no services loaded for this unit'); });
        try { await ctx.svc.b5DependencyTimeout.run(`start:${id}`, () => probe(), { timeoutMs: 5000 }); initialized.push(id); }
        catch (e) { failedMandatory.add(id); if (UNITS.some((x) => x.mandatory.includes(id))) return { ok: false, failedAt: id, reason: String(e.message).slice(0, 160), initialized }; }
      }
      return { ok: true, initialized };
    },
  }),
);
