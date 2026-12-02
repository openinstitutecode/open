import { defineService } from '../../kernel/define.js';

export default defineService(
  { code: 'PRO-B5-EVT-016', key: 'b5EventEvolution', name: 'Event Schema Evolution', status: 'built' },
  (ctx) => {
    const upcasters = new Map(); // `${type}@${from}` -> fn(payload) => payload for from+1
    return {
      addUpcaster(type, fromVersion, fn) { upcasters.set(`${type}@${fromVersion}`, fn); },
      /** Brings an old stored event up to the current schema one version at a time so consumers only ever see the latest shape. */
      upcast(type, version, payload) { let v = version; let p = payload; const cur = ctx.svc.b5EventSchemas.get(type)?.version ?? v; while (v < cur) { const f = upcasters.get(`${type}@${v}`); if (!f) break; p = f(p); v++; } return p; },
      /** Backward-compatible change within a version: no required field removed, no type changed, no new required field. Anything else needs a new version plus an upcaster. */
      compatible(oldS, newS) {
        const problems = [];
        for (const [f, t] of Object.entries(oldS.required)) { if (!(f in newS.required) && !(f in (newS.optional || {}))) problems.push(`field ${f} was removed`); else if ((newS.required[f] || newS.optional?.[f]) !== t) problems.push(`field ${f} changed type`); }
        for (const f of Object.keys(newS.required)) if (!(f in oldS.required)) problems.push(`new required field ${f} breaks old producers`);
        return { compatible: problems.length === 0, problems };
      },
      /** Registers a changed schema: same version must be compatible; a higher version must have an upcaster for every older version. */
      evolve(type, newSchema) {
        const cur = ctx.svc.b5EventSchemas.get(type); if (!cur) { ctx.svc.b5EventSchemas.set(type, newSchema); return { ok: true, problems: [] }; }
        if (newSchema.version === cur.version) { const c = this.compatible(cur, newSchema); if (c.compatible) ctx.svc.b5EventSchemas.set(type, newSchema); return { ok: c.compatible, problems: c.problems }; }
        if (newSchema.version < cur.version) return { ok: false, problems: ['version cannot go backwards'] };
        for (let v = cur.version; v < newSchema.version; v++) if (!upcasters.has(`${type}@${v}`)) return { ok: false, problems: [`no upcaster from v${v}`] };
        ctx.svc.b5EventSchemas.set(type, newSchema); return { ok: true, problems: [] };
      },
    };
  },
);
