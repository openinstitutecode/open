import { badRequest } from '../../kernel/errors.js';
import { pj } from '../../kernel/util.js';

/** Shared plumbing for the lockdown policy evaluators (PRO-SEB-007..014). */
export const lockdownOf = (session) => pj(session.policy_snapshot).lockdown || {};

/** The evaluators judge what the client REPORTS. SEB itself is the enforcement point; these services make the policy decision, keep the
 *  audit trail and raise human-review alerts. Silence from a client proves nothing, so none of this is treated as proof of absence. */
export function requireLockdown(session) {
  const l = lockdownOf(session);
  return { l, active: pj(session.policy_snapshot).lockdown?.mode === 'seb' };
}

export function str(v, name, max = 2048) {
  if (typeof v !== 'string' || !v.length || v.length > max) throw badRequest(`${name} must be a non-empty string of at most ${max} characters`);
  return v;
}

const LIST_KEYS = ['urlAllowlist', 'prohibitedApps', 'transferTypes'];
const MODE_KEYS = { clipboard: ['block', 'within_exam', 'allow'], printing: ['block', 'allow'], downloads: ['block', 'allow_types'], uploads: ['block', 'allow_types'], screenCapture: ['block', 'allow'], virtualMachines: ['block', 'flag', 'allow'] };

/** Strict validation of the lockdown policy block (used by PRO-CORE-004). */
export function validateLockdown(settings, add) {
  const l = settings.lockdown || {};
  for (const k of LIST_KEYS) {
    if (l[k] === undefined) continue;
    if (!Array.isArray(l[k]) || l[k].length > 200 || l[k].some((x) => typeof x !== 'string' || !x.length || x.length > 300)) add('error', `lockdown.${k}`, `${k} must be a list of at most 200 non-empty strings`);
  }
  for (const [k, ok] of Object.entries(MODE_KEYS)) if (l[k] !== undefined && !ok.includes(l[k])) add('error', `lockdown.${k}`, `${k} must be one of ${ok.join('/')}`);
  const n = l.navigation;
  if (n !== undefined) {
    if (typeof n !== 'object' || n === null) add('error', 'lockdown.navigation', 'navigation must be an object');
    else for (const k of ['newWindows', 'backForward', 'addressBar', 'reload']) if (n[k] !== undefined && !['allow', 'block'].includes(n[k])) add('error', `lockdown.navigation.${k}`, `${k} must be allow or block`);
  }
  if (l.transferMaxBytes !== undefined && !(Number.isInteger(l.transferMaxBytes) && l.transferMaxBytes > 0 && l.transferMaxBytes <= 104857600)) add('error', 'lockdown.transferMaxBytes', 'transferMaxBytes must be an integer between 1 and 104857600');
  for (const e of l.urlAllowlist || []) { if (typeof e === 'string' && /^[a-z]+:\/\//i.test(e) && !/^https:\/\//i.test(e)) add('error', 'lockdown.urlAllowlist', `Allowlist entry "${e}" must use https`); }
}
