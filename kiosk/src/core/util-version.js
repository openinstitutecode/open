// Version helpers split out so preflight and updater share one implementation.
export { cmpVersion } from './util.js';
export const versionIn_ = (s) => /\d+(?:\.\d+)+/.exec(String(s))?.[0] || '0';
