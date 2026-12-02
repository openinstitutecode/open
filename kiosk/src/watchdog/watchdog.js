// Entry point of the watchdog process. Started by the kiosk as a detached child; configuration arrives as one JSON line on stdin so
// the session credentials never appear on a command line or in the environment.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Watchdog, relaunchEnv } from './watchdog-core.js';
import { ApiClient } from '../core/api-client.js';
import { RecoveryJournal, Restorer } from '../core/crash-recovery.js';
import { platformInfo } from '../core/platform.js';
import { loadNative } from '../main/native-bridge.js';
import { fileURLToPath } from 'node:url';

const line = await new Promise((resolve) => {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => { buf += d; if (buf.includes('\n')) resolve(buf.split('\n')[0]); });
  process.stdin.on('end', () => resolve(buf));
});
const cfg = JSON.parse(line);
const info = platformInfo();
const api = new ApiClient({ base: cfg.apiBase, persist: null });
api.setSession({ token: cfg.token, signingKey: cfg.signingKey });
api.counter = (cfg.counterBase || 0) + 100000; // the watchdog signs with its own range so it can never collide with the kiosk's counter
const journal = new RecoveryJournal(cfg.journalFile);
const log = (m) => process.stderr.write(`[watchdog ${new Date().toISOString()}] ${m}\n`);
// The restorer needs the same native addon the kiosk used (un-hiding the taskbar, for one). The addon is N-API, so it loads under ELECTRON_RUN_AS_NODE.
// Without it the restorer falls back to commands (see crash-recovery.js), but the native path is exact.
let native = null;
try { native = loadNative({ root: fileURLToPath(new URL('../../', import.meta.url)), log }); } catch (e) { log(`native addon not loaded: ${e.message}`); }
const restorer = new Restorer({ info, native: native?.loaded ? native : null });

const wd = new Watchdog({
  sockPath: cfg.sockPath,
  secret: cfg.secret,
  parentPid: cfg.parentPid,
  intervalMs: cfg.intervalMs,
  missedBeats: cfg.missedBeats,
  log,
  onAlert: ({ reason, silentMs }) => api.watchdogAlert({ reason, silentMs, instanceId: cfg.instanceId, at: Date.now() }),
  onRestore: async () => {
    const done = [];
    for (const e of [...journal.read()].reverse()) if (await restorer.apply(e)) { journal.clearEntry(e.id); done.push(e.kind); }
    return { restored: done };
  },
  // The watchdog itself runs with ELECTRON_RUN_AS_NODE=1; a relaunched kiosk must not inherit it or Electron would start as plain Node and ignore the app.
  onRelaunch: cfg.relaunch ? () => { spawn(cfg.relaunch.file, cfg.relaunch.args || [], { detached: true, stdio: 'ignore', env: relaunchEnv() }).unref(); return { relaunched: true }; } : null,
});
await wd.start();
process.stdout.write(JSON.stringify({ ready: true, sock: path.basename(cfg.sockPath) }) + '\n');
const finish = async () => { await wd.stop(); process.exit(0); };
const poll = setInterval(() => { if (wd.clean || wd.fired) { clearInterval(poll); setTimeout(finish, 3000); } }, 500);
process.on('SIGTERM', finish);
