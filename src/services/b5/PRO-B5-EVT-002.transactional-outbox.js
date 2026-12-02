import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso, j } from '../../kernel/util.js';
import { RANK } from './_util.js';

export default defineService(
  { code: 'PRO-B5-EVT-002', key: 'b5EventOutbox', name: 'Transactional Outbox', status: 'built' },
  (ctx) => {
    const S = () => ctx.svc;
    return {
      /**
       * Call INSIDE the database transaction that changes state: the event row and its per-consumer delivery rows commit or roll back with that change,
       * so a state change can never exist without its event (or the reverse). Delivery happens later (EVT-004).
       */
      async publish({ type, producer, partitionKey, payload, sensitivity, correlationId, source, occurredAt, signature }) {
        const env = S().b5EventEnvelope.build({ type, producer, partitionKey, payload, sensitivity, correlationId: correlationId ?? S().b5EventProvenance.capture(producer).correlationId, source: { ...S().b5EventProvenance.capture(producer), ...(source || {}) }, occurredAt });
        const bad = [...S().b5EventEnvelope.validate(env), ...S().b5EventSchemas.validate(type, env.schemaVersion, payload)]; if (bad.length) throw badRequest('event rejected', { problems: bad }, 'invalid_event');
        S().b5EventProducerAuth.authorize(producer, type);
        if (signature !== undefined && !S().b5EventProducerAuth.verify(env, signature)) throw badRequest('event signature invalid', undefined, 'bad_event_signature');
        await S().b5EventDelivery.ensureConsumers();
        let seq; let tries = 0;
        for (;;) {
          seq = await S().b5EventOrdering.nextSeq(partitionKey);
          try { await ctx.db.query('INSERT INTO b5_events (id,type,schema_version,partition_key,seq,producer,correlation_id,source,payload,sensitivity,occurred_at,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)', [env.id, type, env.schemaVersion, partitionKey, seq, producer, env.correlationId, j(env.source), j(payload), env.sensitivity, env.occurredAt, iso(ctx.clock.now())]); break; }
          catch (e) { if (ctx.db.isUniqueViolation(e) && ++tries < 6) continue; throw e; }
        }
        const delivered = [];
        for (const c of await S().b5EventBoundaries.consumers()) if (S().b5EventBoundaries.allows(c, env)) {
          await ctx.db.query("INSERT INTO b5_event_deliveries (event_id,consumer,partition_key,seq,status,attempts,next_attempt_at) VALUES ($1,$2,$3,$4,'pending',0,$5)", [env.id, c.name, partitionKey, seq, iso(ctx.clock.now())]); delivered.push(c.name);
        }
        S().b5EventMetrics.count('published');
        return { id: env.id, seq, consumers: delivered, _rank: RANK[env.sensitivity] };
      },
    };
  },
);
