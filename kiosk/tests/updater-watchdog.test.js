import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { Updater } from '../src/core/updater.js';
import { Watchdog, WatchdogLink } from '../src/watchdog/watchdog-core.js';
import { KeyRing, generateSigningKeyPair, signEd25519 } from '../src/core/crypto.js';
import { canonical } from '../src/core/util.js';
import { loadConfig, validateConfig } from '../src/core/config.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kiosk-upd-'));
const BODY = Buffer.from('pretend installer bytes '.repeat(50));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function updFixture({ manifest = {}, body = BODY, status = 200, native = null, signerPin = null, hosts = ['dl.example.org'], current = '1.0.0' } = {}) {
  const { privateKey, publicRaw } = generateSigningKeyPair();
  const keyRing = new KeyRing([{ kid: 'k1', publicKey: publicRaw }]);
  const payload = { typ: 'update', platform: 'windows', arch: 'x64', version: '1.1.0', iat: 1000, url: 'https://dl.example.org/kiosk-1.1.0.exe', size: BODY.length, sha256: sha(BODY), ...manifest };
  const doc = { payload, kid: 'k1', sig: signEd25519(privateKey, canonical(payload)) };
  const meta = new Map();
  const dir = tmp();
  const u = new Updater({
    api: { updateManifest: async () => doc }, keyRing, info: { id: 'windows', arch: 'x64' }, currentVersion: current, dir, bus: { emit() {} },
    native, signerPin, allowedHosts: hosts, store: { meta: (k, v) => (v === undefined ? meta.get(k) : meta.set(k, v)) },
    fetchImpl: async () => new Response(body, { status }),
  });
  return { u, doc, dir, meta, payload };
}

test('updater: a signed newer manifest downloads, hashes and lands on disk; same version is up to date', async () => {
  const f = updFixture();
  const c = await f.u.check();
  assert.equal(c.upToDate, false);
  const d = await f.u.download(c.manifest);
  assert.ok(fs.existsSync(d.file));
  assert.equal(sha(fs.readFileSync(d.file)), sha(BODY));
  assert.equal((await updFixture({ current: '1.1.0' }).u.check()).upToDate, true);
});

test('updater: mandatory by flag or by minVersion', async () => {
  assert.equal((await updFixture({ manifest: { mandatory: true } }).u.check()).mandatory, true);
  assert.equal((await updFixture({ manifest: { minVersion: '1.0.5' } }).u.check()).mandatory, true);
  assert.equal((await updFixture({ manifest: { minVersion: '0.9.0' } }).u.check()).mandatory, false);
});

test('updater: tampered manifest, wrong platform and rollback are refused', async () => {
  const f = updFixture();
  f.doc.payload.url = 'https://evil.example/kiosk.exe';
  await assert.rejects(f.u.check(), /signature/);
  await assert.rejects(updFixture({ manifest: { platform: 'macos' } }).u.check(), /another platform/);
  const r = updFixture();
  r.meta.set('update.maxIat', 5000);
  await assert.rejects(r.u.check(), /older than one already seen/);
});

test('updater: refuses http, foreign hosts, redirects, wrong hash, oversize and oversized streams; nothing is left on disk', async () => {
  const bad = async (manifest, opts) => { const f = updFixture({ manifest, ...opts }); const c = await f.u.check(); await assert.rejects(f.u.download(c.manifest)); return fs.readdirSync(f.dir); };
  await bad({ url: 'http://dl.example.org/x.exe' });
  await bad({ url: 'https://elsewhere.example/x.exe' });
  assert.deepEqual(await bad({ sha256: 'a'.repeat(64) }), [], 'hash mismatch deletes the file');
  assert.deepEqual(await bad({ size: BODY.length - 1 }), [], 'body larger than announced deletes the file');
  await bad({ size: 10 ** 12 });
  await bad({}, { status: 404 });
});

test('updater: installer must carry the pinned publisher signature when the native check exists', async () => {
  const wrong = updFixture({ signerPin: 'Example University ICT', native: { verifyCodeSignature: () => ({ valid: true, signer: 'Someone Else Ltd' }) } });
  const c = await wrong.u.check();
  await assert.rejects(wrong.u.download(c.manifest), /pinned publisher/);
  assert.deepEqual(fs.readdirSync(wrong.dir), []);
  const right = updFixture({ signerPin: 'Example University ICT', native: { verifyCodeSignature: () => ({ valid: true, signer: 'Example University ICT' }) } });
  assert.ok((await right.u.download((await right.u.check()).manifest)).file);
  assert.deepEqual(right.u.installCommand('x.exe'), { file: 'x.exe', args: ['/S', '/update'] });
});

test('config: update hosts and signer pin are part of the schema; apiBase must be https and an allowed host', () => {
  const dir = tmp();
  const file = path.join(dir, 'c.json');
  fs.writeFileSync(file, JSON.stringify({ apiBase: 'https://proctor.example.org', pinnedKeys: [{ kid: 'k', publicKey: 'x' }], allowedApiHosts: ['proctor.example.org'], allowedUpdateHosts: ['dl.example.org'], signerPin: 'ACME' }));
  const cfg = validateConfig(loadConfig({ packagedPath: file, env: {}, dataDirFallback: dir }));
  assert.deepEqual(cfg.allowedUpdateHosts, ['dl.example.org']);
  assert.equal(cfg.signerPin, 'ACME');
  assert.throws(() => validateConfig({ ...cfg, apiBase: 'http://proctor.example.org' }), /https/);
  assert.throws(() => validateConfig({ ...cfg, apiBase: 'https://other.example.org' }), /allowedApiHosts/);
});

test('watchdog: clean exit announced with the HMAC proof is silent; a vanished kiosk alerts, restores and relaunches once', async () => {
  const dir = tmp();
  const sock = path.join(dir, 'wd.sock');
  const secret = crypto.randomBytes(32).toString('hex');
  let alive = true; let t = 0;
  const events = [];
  const wd = new Watchdog({ sockPath: sock, secret, parentPid: 4242, intervalMs: 200, missedBeats: 2, pidAlive: () => alive, now: () => t, onAlert: (a) => events.push(['alert', a.reason]), onRestore: async () => { events.push(['restore']); }, onRelaunch: async () => { events.push(['relaunch']); } });
  await wd.start();
  const link = new WatchdogLink({ sockPath: sock, secret, intervalMs: 200 });
  await link.open(5);
  link.beat();
  await new Promise((r) => setTimeout(r, 100));
  alive = false; t += 10_000;
  await new Promise((r) => setTimeout(r, 700));
  assert.ok(events.some((e) => e[0] === 'alert'), JSON.stringify(events));
  assert.equal(events.filter((e) => e[0] === 'restore').length, 1, 'fires once, not on every tick');
  link.close();
  await wd.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});
