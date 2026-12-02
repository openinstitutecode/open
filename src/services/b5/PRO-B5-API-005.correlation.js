import { defineService } from '../../kernel/define.js';
import { uuid } from '../../kernel/util.js';
import { currentRequest } from '../../kernel/reqctx.js';

const VALID = /^[A-Za-z0-9_.:-]{8,64}$/;

export default defineService(
  { code: 'PRO-B5-API-005', key: 'b5Correlation', name: 'Request Correlation Identifiers', status: 'built' },
  () => ({
    /** Accepts a well-formed caller id, otherwise issues a new one; malformed ids are replaced, never echoed (header injection). */
    begin(req) {
      const given = req.headers['x-correlation-id'];
      const correlationId = typeof given === 'string' && VALID.test(given) ? given : uuid();
      return { correlationId, adopted: correlationId === given };
    },
    current: () => currentRequest()?.correlationId || null,
  }),
);
