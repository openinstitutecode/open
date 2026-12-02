import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

const POISON = new Set(['__proto__', 'constructor', 'prototype']);

export default defineService(
  { code: 'PRO-B6-SEC-008', key: 'b6SafeParse', name: 'Unsafe Deserialization Protection', status: 'built' },
  () => ({
    /** Parses untrusted JSON: size-capped, depth-capped, keys that can poison prototypes rejected (not silently dropped), non-finite or oversized numbers refused. */
    parse(text, { maxBytes = 262144, maxDepth = 12, maxKeys = 2000, maxArray = 5000 } = {}) {
      const s = typeof text === 'string' ? text : Buffer.isBuffer(text) ? text.toString('utf8') : null; if (s === null) throw badRequest('input must be text'); if (Buffer.byteLength(s) > maxBytes) throw badRequest('input too large', { maxBytes }, 'payload_too_large');
      let v; try { v = JSON.parse(s); } catch { throw badRequest('input is not valid JSON'); } let keys = 0;
      const walk = (x, d) => {
        if (d > maxDepth) throw badRequest('input is nested too deeply', { maxDepth }); if (x === null || typeof x !== 'object') { if (typeof x === 'number' && (!Number.isFinite(x) || Math.abs(x) > Number.MAX_SAFE_INTEGER)) throw badRequest('number out of range'); return; }
        if (Array.isArray(x)) { if (x.length > maxArray) throw badRequest('array too long', { maxArray }); for (const i of x) walk(i, d + 1); return; }
        for (const k of Object.keys(x)) { if (POISON.has(k)) throw badRequest(`forbidden key "${k}"`, undefined, 'forbidden_key'); if (++keys > maxKeys) throw badRequest('too many keys', { maxKeys }); walk(x[k], d + 1); }
      }; walk(v, 0); return v;
    },
    /** Deep copy into prototype-less plain objects so later merges cannot reach Object.prototype. */
    sanitise(v) { if (Array.isArray(v)) return v.map((x) => this.sanitise(x)); if (v && typeof v === 'object') { const o = Object.create(null); for (const [k, x] of Object.entries(v)) if (!POISON.has(k)) o[k] = this.sanitise(x); return o; } return v; },
  }),
);
