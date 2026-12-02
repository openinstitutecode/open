import { defineService } from '../../kernel/define.js';
import { AppError } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-B5-API-022', key: 'b5RequestComplexity', name: 'Request Size and Complexity Controls', status: 'built' },
  (ctx) => ({
    /** Iterative walk (no recursion, so a hostile document cannot blow the stack): depth, node count, array length, object width and string length are all bounded. */
    check(body, { maxArray = 5000, maxKeys = 500, maxString = 262144 } = {}) {
      const { maxJsonDepth, maxJsonNodes } = ctx.config.b5; let nodes = 0;
      const stack = [[body, 1]]; const fail = (why) => { throw new AppError(422, 'request_too_complex', `Request body is too complex: ${why}`); };
      while (stack.length) {
        const [v, d] = stack.pop(); nodes++;
        if (nodes > maxJsonNodes) fail(`more than ${maxJsonNodes} values`); if (d > maxJsonDepth) fail(`nesting deeper than ${maxJsonDepth}`);
        if (typeof v === 'string') { if (v.length > maxString) fail('a text value is too long'); }
        else if (Array.isArray(v)) { if (v.length > maxArray) fail(`an array has more than ${maxArray} items`); for (const x of v) stack.push([x, d + 1]); }
        else if (v && typeof v === 'object') { const ks = Object.keys(v); if (ks.length > maxKeys) fail(`an object has more than ${maxKeys} keys`); for (const k of ks) stack.push([v[k], d + 1]); }
      }
      return { nodes };
    },
  }),
);
