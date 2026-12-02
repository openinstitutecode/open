import { defineService } from '../../kernel/define.js';

const DENY = /^(password|passwd|secret|api_?key|apikey|token_?hash|code_hash|signing_?key|wrapped_?dek|enc_key_id|iv|auth_tag|storage_key|private_?key|client_secret|credential|doc_hash|fingerprint_hash|hmac|salt)$/i;
const MASK = /(email|phone|msisdn)$/i;

export default defineService(
  { code: 'PRO-B7-SEC-010', key: 'b7ResponseMinimization', name: 'Sensitive Response Minimization', status: 'built' },
  () => ({
    /** Paths in a response object that hold secret or storage-internal fields. */
    scan(obj, path = '') { const out = []; if (Array.isArray(obj)) obj.slice(0, 200).forEach((v, i) => out.push(...this.scan(v, `${path}[${i}]`))); else if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) { if (DENY.test(k)) out.push(`${path}${path ? '.' : ''}${k}`); else out.push(...this.scan(v, `${path}${path ? '.' : ''}${k}`)); } return out; },
    /** Copy of the object with denied fields removed and contact details masked (a***@example.com, +254*****123). The original is not changed. */
    scrub(obj, { maskContacts = true, allow = [] } = {}) {
      if (Array.isArray(obj)) return obj.map((v) => this.scrub(v, { maskContacts, allow })); if (!obj || typeof obj !== 'object') return obj; const out = {};
      for (const [k, v] of Object.entries(obj)) { if (DENY.test(k) && !allow.includes(k)) continue; if (maskContacts && MASK.test(k) && typeof v === 'string') { out[k] = /@/.test(v) ? v.replace(/^(.).*(@.*)$/, '$1***$2') : v.replace(/^(\+?\d{0,3})\d*(\d{3})$/, '$1*****$2'); continue; } out[k] = this.scrub(v, { maskContacts, allow }); } return out;
    },
  }),
);
