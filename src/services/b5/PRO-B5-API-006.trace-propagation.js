import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { currentRequest } from '../../kernel/reqctx.js';

const TP = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const hex = (n) => crypto.randomBytes(n).toString('hex');

export default defineService(
  { code: 'PRO-B5-API-006', key: 'b5TracePropagation', name: 'Distributed Trace Propagation', status: 'built' },
  () => ({
    /** W3C trace-context: continues a valid inbound traceparent with a new span, otherwise starts a trace. */
    begin(req) {
      const m = TP.exec(String(req.headers.traceparent || ''));
      const valid = m && !/^0+$/.test(m[1]) && !/^0+$/.test(m[2]);
      const traceId = valid ? m[1] : hex(16); const parentSpanId = valid ? m[2] : null; const spanId = hex(8); const flags = valid ? m[3] : '01';
      return { traceId, parentSpanId, spanId, flags, header: `00-${traceId}-${spanId}-${flags}`, continued: !!valid };
    },
    /** Headers to put on a call to another service: same trace, a fresh child span, and the correlation id. Outside a request (jobs) a new root trace is started. */
    outboundHeaders() {
      const rc = currentRequest(); const traceId = rc?.trace?.traceId || hex(16);
      const h = { traceparent: `00-${traceId}-${hex(8)}-${rc?.trace?.flags || '01'}` };
      if (rc?.correlationId) h['x-correlation-id'] = rc.correlationId;
      return h;
    },
  }),
);
