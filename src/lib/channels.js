// Outbound delivery channels beyond the portal webhook: e-mail (SMTP), SMS and pager/chat through a generic HTTP provider (PRO-INTG-007/006, PRO-ADM-014, PRO-ID-009).
import { sendMail } from './smtp.js';

/** Renders a provider body from a template: {{to}} {{text}} {{subject}} are JSON-escaped values; the template itself is operator-supplied JSON. */
export function renderTemplate(tpl, vars) {
  const walk = (v) => (typeof v === 'string' ? v.replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? '')) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v);
  return walk(tpl);
}

export async function sendHttpProvider({ url, token, template, vars, fetchImpl = globalThis.fetch, timeoutMs = 10000 }) {
  const body = JSON.stringify(template ? renderTemplate(template, vars) : vars);
  const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`provider HTTP ${res.status}`);
  return { accepted: true };
}
export { sendMail };
