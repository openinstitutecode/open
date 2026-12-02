#!/usr/bin/env node
// First-run check for the compiled native addon. Loads native/build/Release/measur_native.node and calls ONLY the read-only functions
// (nothing that hooks keys, hides the taskbar or kills a process). Prints what each returned so a person can compare it with reality
// (is the display count right? is isAdmin right? does listProcesses include this node.exe?). Exit code 1 if the addon cannot be loaded.
// Run:  npm run native:verify        Add --json to print one JSON document (paste it back when reporting a problem).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadNative, NATIVE_FUNCTIONS } from '../src/main/native-bridge.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = process.argv.includes('--json');
const logs = [];
const native = loadNative({ root, log: (m) => logs.push(m) });
const report = { platform: process.platform, arch: process.arch, node: process.version, loaded: native.loaded, file: native.file, loadMessages: logs };

if (!native.loaded) {
  report.problem = 'The addon was not loaded. Build it first (npm run native:build) and read loadMessages for the reason.';
  out(report);
  process.exit(1);
}

const want = NATIVE_FUNCTIONS.filter((f) => !(process.platform === 'win32' && ['setPresentationOptions', 'startAssessment', 'endAssessment', 'screenRecordingActive', 'frontmostApp'].includes(f)));
report.missingFunctions = want.filter((f) => typeof native[f] !== 'function');
report.capabilities = native.capabilities();

const safe = (name, fn) => { try { return fn(); } catch (e) { return { threw: e.message }; } };
const brief = (v, n = 3) => (Array.isArray(v) ? { count: v.length, first: v.slice(0, n) } : v);
const calls = {
  isAdmin: () => native.isAdmin?.(),
  debuggerPresent: () => native.debuggerPresent?.(),
  displays: () => brief(native.displays?.(), 4),
  vmSignals: () => native.vmSignals?.(),
  listProcesses: () => { const p = native.listProcesses?.() || []; return { count: p.length, includesThisProcess: p.some((x) => x.pid === process.pid), sample: p.slice(0, 3) }; },
  listModules: () => brief(native.listModules?.(), 3),
  listListeners: () => brief(native.listListeners?.(), 5),
  listUsb: () => brief(native.listUsb?.(), 5),
  verifyCodeSignature: () => native.verifyCodeSignature?.(process.execPath),
};
report.results = {};
for (const [name, fn] of Object.entries(calls)) report.results[name] = typeof native[name] === 'function' ? safe(name, fn) : 'not exported';
out(report);
process.exit(report.missingFunctions.length ? 1 : 0);

function out(r) { process.stdout.write(json ? `${JSON.stringify(r, null, 2)}\n` : `${format(r)}\n`); }
function format(r) {
  const lines = [`Native addon check on ${r.platform}/${r.arch}, node ${r.node}`, `loaded: ${r.loaded}${r.file ? `  (${r.file})` : ''}`];
  for (const m of r.loadMessages) lines.push(`  load message: ${m}`);
  if (r.problem) lines.push(r.problem);
  if (r.missingFunctions) lines.push(`missing functions: ${r.missingFunctions.length ? r.missingFunctions.join(', ') : 'none'}`);
  if (r.capabilities) lines.push(`capabilities: ${Object.entries(r.capabilities).map(([k, v]) => `${k}=${v}`).join(' ')}`);
  for (const [k, v] of Object.entries(r.results || {})) lines.push(`${k}: ${JSON.stringify(v)}`);
  return lines.join('\n');
}
