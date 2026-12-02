import { defineService } from '../../kernel/define.js';

/** Variables that must never travel in a message (examination integrity and AI material). */
const FORBIDDEN_VARS = /^(riskScore|risk|findings?|alerts?|answers?|answersHash|evidence\w*|ipAddress|photo|biometric\w*|token\w*|secret\w*|password\w*)$/i;

export default defineService(
  { code: 'PRO-B5-NOT-017', key: 'b5NotifRedaction', name: 'Safe Notification Redaction', status: 'built' },
  () => ({
    dropForbiddenVars(vars) { const kept = {}; const dropped = []; for (const [k, v] of Object.entries(vars || {})) { if (FORBIDDEN_VARS.test(k)) dropped.push(k); else kept[k] = v; } return { vars: kept, dropped }; },
    /** Masks anything that looks like an e-mail, phone number, long identifier or credential in the FINAL text (a defence in depth even when variables were clean). */
    redact(text) {
      return String(text)
        .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email removed]')
        .replace(/https?:\/\/\S*[?&](?:token|lt|sig|key)=\S+/gi, '[link removed]')
        .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[token removed]')
        .replace(/(?<![\w-])\+?\d[\d\s().-]{8,}\d(?![\w-])/g, '[number removed]');
    },
  }),
);
