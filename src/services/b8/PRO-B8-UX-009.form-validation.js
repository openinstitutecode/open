import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

/** One definition per form; the page fetches it and validates identically before it ever calls the server. */
export const FORMS = {
  explanation: { text: { type: 'string', min: 20, max: 2000, label: 'Your explanation' } },
  appeal: { grounds: { type: 'string', min: 30, max: 2000, label: 'Grounds for appeal' } },
  pause_request: { reason: { type: 'string', min: 10, max: 500, label: 'Reason' }, kind: { type: 'enum', values: ['technical', 'accessibility', 'welfare'], label: 'Type of pause' } },
  warning: { message: { type: 'string', min: 5, max: 300, label: 'Message to the candidate' } },
  escalation: { reason: { type: 'string', min: 15, max: 500, label: 'Reason' }, severity: { type: 'enum', values: ['normal', 'urgent'], label: 'Urgency' } },
  support_request: { kind: { type: 'enum', values: ['camera', 'microphone', 'screen', 'network', 'browser', 'other'], label: 'Problem' }, detail: { type: 'string', min: 10, max: 1000, label: 'What happened' } },
  maintenance: { title: { type: 'string', min: 5, max: 120, label: 'Title' }, minutes: { type: 'integer', min: 5, max: 1440, label: 'Duration (minutes)' } },
  origin: { origin: { type: 'origin', label: 'Origin' }, purpose: { type: 'string', min: 10, max: 200, label: 'Purpose' } },
};
export default defineService(
  { code: 'PRO-B8-UX-009', key: 'b8UxValidation', name: 'Form Validation', status: 'ui_untested', limitations: 'Rules and messages are tested through the API and are served to the page so both validate identically; the page code that shows messages beside fields was not run in a browser.' },
  () => ({
    forms() { return Object.keys(FORMS); },
    schema(form) { const f = FORMS[form]; if (!f) throw badRequest(`unknown form ${form}`); return { form, fields: Object.entries(f).map(([name, r]) => ({ name, ...r })) }; },
    /** Returns {ok, errors:{field: message}, values}. Text is trimmed and control characters removed before the rules apply. */
    validate(form, input = {}) {
      const f = FORMS[form]; if (!f) throw badRequest(`unknown form ${form}`); const errors = {}; const values = {};
      for (const [name, r] of Object.entries(f)) {
        let v = input[name]; if (r.type === 'string' || r.type === 'origin') v = typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim() : v;
        if (v === undefined || v === null || v === '') { errors[name] = `${r.label} is required.`; continue; }
        if (r.type === 'string') { if (typeof v !== 'string') errors[name] = `${r.label} must be text.`; else if (v.length < r.min) errors[name] = `${r.label} must be at least ${r.min} characters (now ${v.length}).`; else if (v.length > r.max) errors[name] = `${r.label} must be at most ${r.max} characters (now ${v.length}).`; }
        else if (r.type === 'integer') { const n = Number(v); if (!Number.isInteger(n)) errors[name] = `${r.label} must be a whole number.`; else if (n < r.min || n > r.max) errors[name] = `${r.label} must be between ${r.min} and ${r.max}.`; else v = n; }
        else if (r.type === 'enum') { if (!r.values.includes(v)) errors[name] = `${r.label} must be one of: ${r.values.join(', ')}.`; }
        else if (r.type === 'origin') { try { const u = new URL(v); if (!['https:', 'http:'].includes(u.protocol) || u.origin !== v.replace(/\/$/, '')) errors[name] = `${r.label} must be an origin such as https://portal.example.ac.ke (no path).`; else if (u.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(u.hostname)) errors[name] = `${r.label} must use https.`; } catch { errors[name] = `${r.label} is not a valid origin.`; } }
        values[name] = v;
      }
      return { ok: Object.keys(errors).length === 0, errors, values };
    },
    assert(form, input) { const r = this.validate(form, input); if (!r.ok) throw badRequest('Please correct the highlighted fields', r.errors, 'validation_failed'); return r.values; },
  }),
);
