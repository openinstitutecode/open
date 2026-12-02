import { defineService } from '../../kernel/define.js';

const TYPE_OK = (t, v) => (t === 'string' ? typeof v === 'string' : t === 'number' ? typeof v === 'number' && Number.isFinite(v) : t === 'boolean' ? typeof v === 'boolean' : t === 'object' ? v && typeof v === 'object' : false);

export default defineService(
  { code: 'PRO-B5-EVT-005', key: 'b5EventSchemas', name: 'Event Schema Validation', status: 'built' },
  () => {
    /** type -> { version, required: {field: type}, optional: {field: type}, sensitivity } */
    const reg = new Map([
      ['session.submitted', { version: 1, required: { sessionId: 'string', examId: 'string' }, optional: { reason: 'string', receipt: 'string' }, sensitivity: 'internal' }],
      ['incident.opened', { version: 1, required: { incidentId: 'string', sessionId: 'string' }, optional: { kind: 'string' }, sensitivity: 'restricted' }],
      ['evidence.sealed', { version: 1, required: { evidenceId: 'string', sessionId: 'string' }, optional: { kind: 'string' }, sensitivity: 'internal' }],
      ['job.dead', { version: 1, required: { jobId: 'string', jobType: 'string' }, optional: { attempts: 'number' }, sensitivity: 'internal' }],
    ]);
    return {
      get: (type) => reg.get(type) || null,
      types: () => [...reg].map(([type, s]) => ({ type, ...s })),
      set(type, schema) { reg.set(type, schema); },
      /** Rejects unknown types, wrong schema versions, missing required fields and wrong field types; unknown extra fields are tolerated (forward compatibility, see EVT-016). */
      validate(type, schemaVersion, payload) {
        const s = reg.get(type); if (!s) return [`unknown event type ${type}`];
        const problems = []; if (schemaVersion > s.version) problems.push(`schema version ${schemaVersion} is newer than supported ${s.version}`);
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return ['payload must be an object'];
        for (const [f, t] of Object.entries(s.required)) if (!(f in payload)) problems.push(`missing required field ${f}`); else if (!TYPE_OK(t, payload[f])) problems.push(`field ${f} must be ${t}`);
        for (const [f, t] of Object.entries(s.optional || {})) if (f in payload && !TYPE_OK(t, payload[f])) problems.push(`field ${f} must be ${t}`);
        return problems;
      },
    };
  },
);
