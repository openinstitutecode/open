// Master-key custody (PRO-SEC-021). PROCTOR_KEY_PROVIDER = env (default) | file | vault.
// The provider only supplies key material at start-up; evidence keys stay envelope-wrapped by PRO-EVD-003 and rotation is PRO-SEC-021.
import fs from 'node:fs';

export async function resolveKeyEnv(env = process.env, { fetchImpl = globalThis.fetch, readFile = fs.readFileSync, statFile = fs.statSync } = {}) {
  const provider = env.PROCTOR_KEY_PROVIDER || 'env';
  if (provider === 'env') return env;
  let doc;
  if (provider === 'file') {
    const f = env.PROCTOR_KEY_FILE; if (!f) throw new Error('PROCTOR_KEY_FILE is required for the file key provider');
    const mode = statFile(f).mode & 0o777;
    if ((mode & 0o077) && env.PROCTOR_KEY_FILE_ALLOW_LOOSE !== '1') throw new Error(`key file ${f} must not be readable by group or others (mode ${mode.toString(8)}); chmod 600`);
    doc = JSON.parse(readFile(f, 'utf8'));
  } else if (provider === 'vault') {
    const addr = env.VAULT_ADDR, path = env.PROCTOR_VAULT_PATH; if (!addr || !path) throw new Error('VAULT_ADDR and PROCTOR_VAULT_PATH are required for the vault key provider');
    const token = env.VAULT_TOKEN || (env.VAULT_TOKEN_FILE ? readFile(env.VAULT_TOKEN_FILE, 'utf8').trim() : null); if (!token) throw new Error('VAULT_TOKEN or VAULT_TOKEN_FILE is required');
    const res = await fetchImpl(`${addr.replace(/\/$/, '')}/v1/${path.replace(/^\//, '')}`, { headers: { 'x-vault-token': token }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`vault returned HTTP ${res.status}`);
    const body = await res.json(); doc = body?.data?.data?.keys ? body.data.data : body?.data; // KV v2 nests under data.data
  } else throw new Error(`unknown PROCTOR_KEY_PROVIDER "${provider}"`);
  if (!doc?.keys || !doc.active) throw new Error('key provider returned no keys/active');
  return { ...env, PROCTOR_KEYS: JSON.stringify(doc.keys), PROCTOR_ACTIVE_KEY: doc.active };
}
