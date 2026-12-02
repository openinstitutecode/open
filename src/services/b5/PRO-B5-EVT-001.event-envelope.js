import { defineService } from '../../kernel/define.js';
import { iso, uuid } from '../../kernel/util.js';

const TYPE = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*)+$/;

export default defineService(
  { code: 'PRO-B5-EVT-001', key: 'b5EventEnvelope', name: 'Versioned Event Envelope', status: 'built' },
  (ctx) => ({
    /** Standard envelope: id, type, schemaVersion, partitionKey, producer, correlationId, source, sensitivity, occurredAt, payload. */
    build({ type, producer, partitionKey, payload, correlationId = null, source = {}, sensitivity, occurredAt, schemaVersion }) {
      const schema = ctx.svc.b5EventSchemas.get(type);
      return { id: uuid(), type, schemaVersion: schemaVersion ?? schema?.version ?? 1, partitionKey, producer, correlationId, source, sensitivity: sensitivity ?? schema?.sensitivity ?? 'internal', occurredAt: occurredAt || iso(ctx.clock.now()), payload };
    },
    validate(env) {
      const p = [];
      if (!env || typeof env !== 'object') return ['envelope must be an object'];
      if (!/^[0-9a-f-]{36}$/.test(String(env.id))) p.push('id must be a UUID'); if (!TYPE.test(String(env.type))) p.push('type must look like domain.event_name');
      if (!Number.isInteger(env.schemaVersion) || env.schemaVersion < 1) p.push('schemaVersion must be a positive integer');
      if (!env.partitionKey || String(env.partitionKey).length > 128) p.push('partitionKey is required (max 128)'); if (!env.producer) p.push('producer is required');
      if (!['public', 'internal', 'restricted'].includes(env.sensitivity)) p.push('sensitivity must be public|internal|restricted');
      if (Number.isNaN(Date.parse(env.occurredAt))) p.push('occurredAt must be an ISO timestamp');
      if (JSON.stringify(env.payload ?? null).length > 65536) p.push('payload exceeds 64 KB');
      return p;
    },
  }),
);
