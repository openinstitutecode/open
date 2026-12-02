import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { forbidden } from '../../kernel/errors.js';
import { stable } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-B5-EVT-006', key: 'b5EventProducerAuth', name: 'Event Producer Authentication', status: 'built' },
  (ctx) => {
    const allowed = new Map([['proctor-api', new Set(['session.submitted', 'incident.opened', 'evidence.sealed'])], ['job-worker', new Set(['job.dead'])], ['reconciler', new Set(['session.submitted', 'incident.opened'])]]);
    const key = (producer) => crypto.createHmac('sha256', ctx.config.tokenSecret).update(`b5-event-producer:${producer}`).digest();
    const body = (env) => stable({ id: env.id, type: env.type, schemaVersion: env.schemaVersion, partitionKey: env.partitionKey, producer: env.producer, occurredAt: env.occurredAt, payload: env.payload });
    return {
      allow(producer, type) { (allowed.get(producer) || allowed.set(producer, new Set()).get(producer)).add(type); },
      /** A producer may publish only the event types it owns. */
      authorize(producer, type) { if (!allowed.get(producer)?.has(type)) throw forbidden(`producer ${String(producer).slice(0, 40)} may not publish ${type}`, 'producer_not_authorized'); },
      /** Per-producer key (HKDF-style derivation from the server secret): events from outside the process carry this signature. */
      sign(env) { return crypto.createHmac('sha256', key(env.producer)).update(body(env)).digest('hex'); },
      verify(env, signature) { try { const a = Buffer.from(this.sign(env), 'hex'); const b = Buffer.from(String(signature), 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); } catch { return false; } },
    };
  },
);
