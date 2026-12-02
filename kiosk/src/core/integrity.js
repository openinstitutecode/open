// PR016 Debugger & Code Injection Defense.
//  * verifyManifest: every shipped file is hashed and compared with a signed manifest (typ "integrity"); extra files under the
//    code directories count as injected code.
//  * AntiDebug: Node/Chromium inspector flags, remote-debugging switches, tracer attached (/proc TracerPid), native debugger checks,
//    and injected-library environment variables (LD_PRELOAD, DYLD_INSERT_LIBRARIES, NODE_OPTIONS).
//  * Signature: the installed binary's code signature is checked through the native addon and compared with the pinned publisher.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import inspector from 'node:inspector';
import { canonical } from './util.js';

export async function hashFile(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

function* walk(dir, base = dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') yield* walk(full, base); } else if (e.isFile()) yield path.relative(base, full).split(path.sep).join('/');
  }
}

export const CODE_EXT = /\.(?:js|mjs|cjs|node|json|html|css|dll|dylib|so|exe)$/i;

/** manifest = verified payload { files: { "src/main/main.js": "<sha256>" }, version }. Returns { ok, missing, changed, extra }. */
export async function verifyManifest(root, manifest, { codeDirs = ['src', 'native/build/Release'], ignore = [] } = {}) {
  const missing = [];
  const changed = [];
  for (const [rel, want] of Object.entries(manifest.files || {})) {
    const f = path.join(root, rel);
    if (!fs.existsSync(f)) { missing.push(rel); continue; }
    if ((await hashFile(f)) !== want) changed.push(rel);
  }
  const extra = [];
  for (const d of codeDirs) {
    const dir = path.join(root, d);
    if (!fs.existsSync(dir)) continue;
    for (const rel of walk(dir, root)) if (CODE_EXT.test(rel) && !(rel in manifest.files) && !ignore.includes(rel)) extra.push(rel);
  }
  return { ok: !missing.length && !changed.length && !extra.length, missing, changed, extra, checked: Object.keys(manifest.files || {}).length };
}

/** Builds the manifest payload for a directory (used by the build script and by tests). */
export async function buildManifest(root, { codeDirs = ['src'], version = '0.0.0', now = Date.now() } = {}) {
  const files = {};
  for (const d of codeDirs) {
    const dir = path.join(root, d);
    if (!fs.existsSync(dir)) continue;
    for (const rel of walk(dir, root)) if (CODE_EXT.test(rel)) files[rel] = await hashFile(path.join(root, rel));
  }
  return { typ: 'integrity', version, iat: now, files };
}

export const manifestDigest = (m) => crypto.createHash('sha256').update(canonical(m.files)).digest('hex');

/** Pure checks over a process description so they can be tested with fake values. */
export function antiDebugFindings({ execArgv = process.execArgv, argv = process.argv, env = process.env, inspectorUrl = safeInspectorUrl(), tracerPid = readTracerPid(), platform = process.platform, electronSwitches = [] } = {}) {
  const f = [];
  const add = (kind, detail, severity = 'critical') => f.push({ kind, detail, severity });
  if (inspectorUrl) add('inspector_open', `Node inspector is listening at ${inspectorUrl}`);
  for (const a of [...execArgv, ...argv]) {
    if (/^--(?:inspect|inspect-brk|inspect-wait|inspect-port|debug|debug-brk|remote-debugging-port|remote-debugging-pipe|remote-allow-origins|js-flags|enable-logging=file|no-sandbox|disable-web-security|disable-site-isolation-trials)\b/.test(a)) add('debug_flag', `Command line contains ${a.split('=')[0]}`);
  }
  for (const s of electronSwitches) add('electron_switch', `Electron switch ${s} is set`);
  if (env.NODE_OPTIONS && /--(?:inspect|require|import|loader|experimental-loader)\b|-r\s/.test(env.NODE_OPTIONS)) add('node_options', 'NODE_OPTIONS loads code or opens the inspector');
  if (env.ELECTRON_RUN_AS_NODE) add('run_as_node', 'ELECTRON_RUN_AS_NODE is set', 'high');
  if (env.ELECTRON_ENABLE_LOGGING || env.ELECTRON_ENABLE_STACK_DUMPING) add('electron_debug_env', 'Electron debug logging is enabled', 'medium');
  if (platform === 'linux' && env.LD_PRELOAD) add('ld_preload', `LD_PRELOAD=${env.LD_PRELOAD}`);
  if (platform === 'darwin' && (env.DYLD_INSERT_LIBRARIES || env.DYLD_LIBRARY_PATH || env.DYLD_FRAMEWORK_PATH)) add('dyld_inject', 'DYLD_* environment injects libraries');
  if (tracerPid > 0) add('tracer_attached', `Process is being traced by pid ${tracerPid}`);
  return f;
}

function safeInspectorUrl() {
  try { return inspector.url() || null; } catch { return null; }
}

export function readTracerPid(file = '/proc/self/status') {
  try {
    const m = /^TracerPid:\s+(\d+)/m.exec(fs.readFileSync(file, 'utf8'));
    return m ? Number(m[1]) : 0;
  } catch { return 0; }
}

export class IntegrityGuard {
  constructor({ policy, bus, logger, native = null, root, keyRing = null, manifestDoc = null, expectedSigner = null, electronApp = null, intervalMs = null, env = process.env }) {
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.native = native;
    this.root = root;
    this.keyRing = keyRing;
    this.manifestDoc = manifestDoc;
    this.expectedSigner = expectedSigner;
    this.electronApp = electronApp;
    this.intervalMs = intervalMs || policy.integrity.intervalMs;
    this.env = env;
    this.timer = null;
    this.last = null;
    this.failedOnce = new Set();
  }

  async start() {
    this.stop();
    const r = await this.runAll();
    this.timer = setInterval(() => this.runLight().catch(() => {}), this.intervalMs);
    this.timer.unref?.();
    return r;
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  async runAll() {
    const findings = [...this.#debug(), ...(await this.#files()), ...this.#signature(), ...this.#modules()];
    return this.#report(findings, 'full');
  }

  /** The cheap checks, repeated on a timer. File hashing runs only at start. */
  async runLight() {
    return this.#report([...this.#debug(), ...this.#modules()], 'light');
  }

  #debug() {
    if (!this.policy.integrity.antiDebug) return [];
    const sw = [];
    for (const s of ['remote-debugging-port', 'remote-debugging-pipe', 'inspect', 'inspect-brk', 'js-flags']) if (this.electronApp?.commandLine?.hasSwitch?.(s)) sw.push(s);
    const out = antiDebugFindings({ env: this.env, electronSwitches: sw });
    if (this.native?.debuggerPresent) {
      try {
        const d = this.native.debuggerPresent();
        if (d?.present) out.push({ kind: 'native_debugger', detail: d.detail || 'A debugger is attached to the kiosk process', severity: 'critical' });
      } catch { /* addon error: treated as no information */ }
    }
    return out;
  }

  async #files() {
    if (!this.policy.integrity.verifyFiles || !this.manifestDoc) return this.policy.integrity.verifyFiles && !this.manifestDoc ? [{ kind: 'no_manifest', detail: 'No signed integrity manifest is present', severity: 'critical' }] : [];
    let manifest;
    try {
      manifest = this.keyRing.open(this.manifestDoc, { type: 'integrity' });
    } catch (e) {
      return [{ kind: 'manifest_invalid', detail: e.message, severity: 'critical' }];
    }
    const r = await verifyManifest(this.root, manifest);
    const out = [];
    if (r.changed.length) out.push({ kind: 'file_changed', detail: `Changed: ${r.changed.slice(0, 5).join(', ')}`, severity: 'critical' });
    if (r.missing.length) out.push({ kind: 'file_missing', detail: `Missing: ${r.missing.slice(0, 5).join(', ')}`, severity: 'critical' });
    if (r.extra.length) out.push({ kind: 'file_added', detail: `Unexpected code: ${r.extra.slice(0, 5).join(', ')}`, severity: 'critical' });
    return out;
  }

  #signature() {
    if (!this.expectedSigner || !this.native?.verifyCodeSignature) return [];
    try {
      const s = this.native.verifyCodeSignature(process.execPath);
      if (!s.valid) return [{ kind: 'bad_signature', detail: `The kiosk binary has no valid code signature (${s.reason || 'unknown'})`, severity: 'critical' }];
      if (s.signer !== this.expectedSigner) return [{ kind: 'wrong_signer', detail: `Signed by "${s.signer}", expected "${this.expectedSigner}"`, severity: 'critical' }];
    } catch (e) {
      return [{ kind: 'signature_check_failed', detail: String(e.message), severity: 'high' }];
    }
    return [];
  }

  /** Loaded libraries that are neither inside the install directory nor signed by the operating system or the pinned publisher. */
  #modules() {
    if (!this.policy.integrity.blockInjection || !this.native?.listModules) return [];
    try {
      const mods = this.native.listModules();
      const root = path.resolve(this.root).toLowerCase();
      // A library is acceptable when it lives in the install directory, is signed by the operating system, carries any valid code signature (graphics
      // drivers, input-method editors and security software are signed by their vendors), or is the pinned publisher. Unsigned or badly signed
      // code in the process is what injection looks like.
      const bad = mods.filter((m) => !String(m.path).toLowerCase().startsWith(root) && !m.systemSigned && m.valid !== true && !(this.expectedSigner && m.signer === this.expectedSigner) && !(m.allowed === true));
      return bad.length ? [{ kind: 'foreign_module', detail: `Unsigned or foreign libraries loaded: ${bad.slice(0, 4).map((m) => path.basename(m.path)).join(', ')}`, severity: 'critical', modules: bad.slice(0, 10).map((m) => m.path) }] : [];
    } catch { return []; }
  }

  #report(findings, mode) {
    this.last = { at: Date.now(), mode, ok: findings.length === 0, findings };
    for (const f of findings) {
      const k = `${f.kind}:${f.detail}`;
      const type = ['file_changed', 'file_missing', 'file_added', 'manifest_invalid', 'no_manifest', 'bad_signature', 'wrong_signer', 'signature_check_failed'].includes(f.kind) ? 'kiosk_integrity_failed' : 'kiosk_debugger_detected';
      if (!this.failedOnce.has(k)) {
        this.failedOnce.add(k);
        this.logger.append(type, { kind: f.kind, detail: f.detail, modules: f.modules }, { severity: f.severity });
      }
    }
    if (findings.length) this.bus.emit('integrity.failed', { findings, mode });
    else this.bus.emit('integrity.ok', { mode });
    return this.last;
  }
}
