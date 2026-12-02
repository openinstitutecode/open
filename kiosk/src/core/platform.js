// Operating-system helpers. Everything that touches a child process goes through `run`, which never uses a shell.
import os from 'node:os';
import { execFile } from 'node:child_process';
import { KioskError } from './util.js';

export const PLATFORMS = { win32: 'windows', darwin: 'macos', linux: 'linux' };

export function platformInfo(proc = process, osmod = os) {
  return {
    id: PLATFORMS[proc.platform] || proc.platform,
    raw: proc.platform,
    arch: proc.arch,
    release: osmod.release(),
    version: typeof osmod.version === 'function' ? osmod.version() : '',
    hostname: osmod.hostname(),
    cpus: osmod.cpus().length,
    cpuModel: osmod.cpus()[0]?.model || '',
    totalMem: osmod.totalmem(),
  };
}

/** execFile with a hard timeout, a byte cap and no shell. Resolves { code, stdout, stderr }; rejects only when the program cannot be started. */
export function run(file, args = [], { timeoutMs = 8000, maxBytes = 4 * 1024 * 1024, input, env, windowsHide = true } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { timeout: timeoutMs, maxBuffer: maxBytes, windowsHide, env: env ? { ...process.env, ...env } : process.env, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err && (err.code === 'ENOENT' || err.code === 'EACCES')) return reject(new KioskError('spawn_failed', `${file}: ${err.code}`));
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: stdout || '', stderr: stderr || '', timedOut: !!err?.killed });
    });
    if (input !== undefined) child.stdin?.end(input);
  });
}

/** PowerShell one-liner for Windows probes. -NoProfile and Bypass only apply to this one command. */
export function powershell(script, opts = {}) {
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { timeoutMs: 15000, ...opts });
}

/** Splits CSV lines that may contain quoted commas (used for tasklist /FO CSV and wmic output). */
export function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

/** Parses `key=value` or `key: value` blocks separated by blank lines into an array of objects. */
export function parseKeyValueBlocks(text) {
  const blocks = [];
  let cur = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      if (Object.keys(cur).length) blocks.push(cur);
      cur = {};
      continue;
    }
    const m = /^([^=:]+?)\s*[=:]\s*(.*)$/.exec(line);
    if (m) cur[m[1].trim()] = m[2].trim();
  }
  if (Object.keys(cur).length) blocks.push(cur);
  return blocks;
}

export const isWindows = (info) => info.id === 'windows';
export const isMac = (info) => info.id === 'macos';
export const isLinux = (info) => info.id === 'linux';

/** First dotted number in a string ("Windows 10.0.19045" -> "10.0.19045"). */
export function versionIn(s) {
  return /\d+(?:\.\d+)+/.exec(String(s))?.[0] || '0';
}
