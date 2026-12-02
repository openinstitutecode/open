// Build-time and install-time configuration. This is NOT exam policy (that comes signed from the server); it is what the kiosk
// needs before it can trust anyone: where the server is, which signing keys to pin, where to keep local data.
import fs from 'node:fs';
import path from 'node:path';
import { KioskError, merge, isPlainObject } from './util.js';

export const DEFAULT_CONFIG = Object.freeze({
  apiBase: '',
  pinnedKeys: [],
  dataDir: '',
  devMode: false,
  clockServers: ['time.cloudflare.com', 'time.google.com', 'pool.ntp.org'],
  launchScheme: 'measur-kiosk',
  allowedApiHosts: [],
  allowedUpdateHosts: [], // empty means the API host only
  signerPin: null, // publisher name the installer's code signature must carry
  heartbeatFloorSec: 5,
  maxOfflineMinutes: 15,
  uiLanguage: 'en',
});

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new KioskError('bad_config', `Cannot read ${file}: ${e.message}`);
  }
}

/** Order of precedence (low to high): defaults, packaged config, install config, environment (dev only). */
export function loadConfig({ packagedPath, installPath, env = process.env, dataDirFallback } = {}) {
  let cfg = { ...DEFAULT_CONFIG };
  for (const p of [packagedPath, installPath]) {
    const j = p && readJson(p);
    if (j) {
      if (!isPlainObject(j)) throw new KioskError('bad_config', `${p} must hold a JSON object`);
      cfg = merge(cfg, j);
    }
  }
  const dev = cfg.devMode === true && env.MEASUR_KIOSK_DEV === '1';
  if (dev) {
    if (env.MEASUR_KIOSK_API) cfg.apiBase = env.MEASUR_KIOSK_API;
    if (env.MEASUR_KIOSK_DATA) cfg.dataDir = env.MEASUR_KIOSK_DATA;
  } else {
    cfg.devMode = false; // dev mode is honoured only when both the config and the environment ask for it
  }
  if (!cfg.dataDir) cfg.dataDir = dataDirFallback || path.join(process.cwd(), '.kiosk-data');
  return validateConfig(cfg);
}

export function validateConfig(cfg) {
  const problems = [];
  let url = null;
  try {
    url = new URL(cfg.apiBase);
  } catch {
    problems.push('apiBase must be a full URL');
  }
  if (url) {
    if (!cfg.devMode && url.protocol !== 'https:') problems.push('apiBase must use https');
    if (cfg.allowedApiHosts.length && !cfg.allowedApiHosts.includes(url.host)) problems.push(`apiBase host ${url.host} is not in allowedApiHosts`);
  }
  if (!Array.isArray(cfg.pinnedKeys) || (!cfg.devMode && cfg.pinnedKeys.length === 0)) problems.push('at least one pinned server key is required');
  for (const k of cfg.pinnedKeys || []) if (!k?.kid || !k?.publicKey) problems.push('every pinned key needs kid and publicKey');
  if (!Number.isFinite(cfg.maxOfflineMinutes) || cfg.maxOfflineMinutes < 1) problems.push('maxOfflineMinutes must be at least 1');
  if (problems.length) throw new KioskError('bad_config', `Kiosk configuration is invalid: ${problems.join('; ')}`, { problems });
  return Object.freeze({ ...cfg, apiOrigin: url.origin, apiHost: url.host });
}

/** Parses measur-kiosk://start?lt=...&api=... and refuses anything that does not match the configured server. */
export function parseLaunchUrl(raw, cfg) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new KioskError('bad_launch', 'Launch link is not a valid URL');
  }
  if (u.protocol !== `${cfg.launchScheme}:`) throw new KioskError('bad_launch', 'Launch link uses the wrong scheme');
  const lt = u.searchParams.get('lt');
  if (!lt || lt.length > 2048 || !/^[\w.\-]+$/.test(lt)) throw new KioskError('bad_launch', 'Launch link carries no valid token');
  const api = u.searchParams.get('api');
  if (api && new URL(api).origin !== cfg.apiOrigin) throw new KioskError('bad_launch', 'Launch link points at a different server');
  return { launchToken: lt, examId: u.searchParams.get('exam') || null };
}
