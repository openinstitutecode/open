import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, notFound } from '../../kernel/errors.js';

const sha256 = (d) => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const safeKey = (k) => { if (typeof k !== 'string' || !k || k.length > 512 || k.includes('\0') || k.split('/').some((p) => p === '..' || p === '.') || k.startsWith('/')) throw badRequest('invalid storage key'); return k; };

/** AWS Signature Version 4 for S3-compatible object stores (works with MinIO, Wasabi, R2 path-style). Exported so it can be checked against AWS's published test vector. */
export function sigV4({ method, host, path: p, query = '', headers = {}, payloadHash, region, service = 's3', accessKey, secretKey, amzDate }) {
  const date = amzDate.slice(0, 8); const hs = { ...headers, host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate }; const names = Object.keys(hs).map((x) => x.toLowerCase()).sort(); const canonHeaders = names.map((n) => `${n}:${String(Object.entries(hs).find(([k]) => k.toLowerCase() === n)[1]).trim()}\n`).join(''); const signed = names.join(';');
  const canonical = [method, p.split('/').map((s) => enc(decodeURIComponent(s))).join('/'), query, canonHeaders, signed, payloadHash].join('\n'); const scope = `${date}/${region}/${service}/aws4_request`; const sts = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${secretKey}`, date), region), service), 'aws4_request'); const signature = crypto.createHmac('sha256', key).update(sts).digest('hex');
  return { authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signed}, Signature=${signature}`, signature, headers: hs };
}

export default defineService(
  { code: 'PRO-B7-EVD-015', key: 'b7StorageProviders', name: 'Storage Provider Abstraction', status: 'blackbox', limitations: 'The provider interface, the filesystem and memory providers and the SigV4 request signer (checked against AWS\'s published test vector) are tested. The S3-compatible provider was NOT run against a real bucket or MinIO: request construction, XML listing and error mapping are untested end to end.' },
  (ctx) => {
    const memory = new Map();
    const providers = {
      memory: { name: 'memory', async put(k, b) { memory.set(safeKey(k), Buffer.from(b)); }, async get(k) { const v = memory.get(safeKey(k)); if (!v) throw notFound('No such object'); return Buffer.from(v); }, async delete(k) { memory.delete(safeKey(k)); }, async list(prefix = '') { return [...memory.keys()].filter((k) => k.startsWith(prefix)).sort(); }, async health() { return { ok: true }; } },
      filesystem: (() => { const root = () => ctx.config.evidenceDir; const full = (k) => path.join(root(), safeKey(k)); return { name: 'filesystem', async put(k, b) { const f = full(k); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b, { mode: 0o600 }); }, async get(k) { const f = full(k); if (!fs.existsSync(f)) throw notFound('No such object'); return fs.readFileSync(f); }, async delete(k) { fs.rmSync(full(k), { force: true }); }, async list(prefix = '') { const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push(path.relative(root(), p).split(path.sep).join('/')); } }; if (fs.existsSync(root())) walk(root()); return out.filter((k) => k.startsWith(prefix)).sort(); }, async health() { try { fs.accessSync(root(), fs.constants.W_OK); return { ok: true }; } catch (e) { return { ok: false, detail: String(e.message).slice(0, 100) }; } } }; })(),
    };
    const s3 = (cfg) => { const base = new URL(cfg.endpoint); const call = async (method, key, { body = Buffer.alloc(0), query = '' } = {}) => { const p = `/${cfg.bucket}${key ? `/${safeKey(key).split('/').map(enc).join('/')}` : ''}`; const amzDate = new Date(ctx.clock.now()).toISOString().replace(/[:-]|\.\d{3}/g, ''); const s = sigV4({ method, host: base.host, path: p, query, payloadHash: sha256(body), region: cfg.region || 'us-east-1', accessKey: cfg.accessKey, secretKey: cfg.secretKey, amzDate });
      const res = await (cfg.fetchImpl || ctx.fetchImpl || globalThis.fetch)(`${base.origin}${p}${query ? `?${query}` : ''}`, { method, headers: { ...s.headers, authorization: s.authorization }, body: ['PUT', 'POST'].includes(method) ? body : undefined, signal: AbortSignal.timeout(20000) }); return res; };
      return { name: 's3', async put(k, b) { const r = await call('PUT', k, { body: Buffer.from(b) }); if (!r.ok) throw new Error(`S3 PUT ${r.status}`); }, async get(k) { const r = await call('GET', k); if (r.status === 404) throw notFound('No such object'); if (!r.ok) throw new Error(`S3 GET ${r.status}`); return Buffer.from(await r.arrayBuffer()); }, async delete(k) { const r = await call('DELETE', k); if (!r.ok && r.status !== 404) throw new Error(`S3 DELETE ${r.status}`); },
        async list(prefix = '') { const r = await call('GET', '', { query: `list-type=2&prefix=${enc(prefix)}` }); if (!r.ok) throw new Error(`S3 LIST ${r.status}`); return [...(await r.text()).matchAll(/<Key>([^<]*)<\/Key>/g)].map((m) => m[1].replace(/&amp;/g, '&')).sort(); }, async health() { try { const r = await call('GET', '', { query: 'list-type=2&max-keys=1' }); return { ok: r.ok, detail: r.ok ? undefined : `HTTP ${r.status}` }; } catch (e) { return { ok: false, detail: String(e.message).slice(0, 100) }; } } }; };
    return {
      sizeOfFile(f) { return fs.statSync(f).size; },
      get(name = 'filesystem', cfg = null) { if (name === 's3') { if (!cfg?.endpoint || !cfg?.bucket || !cfg?.accessKey || !cfg?.secretKey) throw badRequest('s3 needs endpoint, bucket, accessKey and secretKey'); return s3(cfg); } const p = providers[name]; if (!p) throw badRequest(`unknown provider ${String(name).slice(0, 20)}`); return p; },
      names() { return [...Object.keys(providers), 's3']; },
      /** Writes, reads back, compares hashes, lists and deletes a probe object: proves the provider round-trips before anything real is moved onto it. */
      async verifyRoundTrip(provider, prefix = 'b7-probe') { const key = `${prefix}/${crypto.randomBytes(6).toString('hex')}.bin`; const data = crypto.randomBytes(2048); const steps = {}; try { await provider.put(key, data); steps.put = true; steps.get = sha256(await provider.get(key)) === sha256(data); steps.list = (await provider.list(prefix)).includes(key); await provider.delete(key); steps.deleted = !(await provider.list(prefix)).includes(key); } catch (e) { steps.error = String(e.message).slice(0, 120); } return { ok: steps.put && steps.get && steps.list && steps.deleted, steps }; },
      /** Copies a key between providers and verifies the hash at the destination. */
      async copy(from, to, key) { const b = await from.get(key); await to.put(key, b); const back = await to.get(key); if (sha256(back) !== sha256(b)) throw new Error('copy verification failed'); return { bytes: b.length, sha256: sha256(b) }; },
      sigV4,
    };
  },
);
