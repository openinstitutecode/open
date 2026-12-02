// PR022 Pre-Flight System Check Engine. Runs before the exam starts and tells the candidate, in plain words, what to fix.
// Each check returns { status: pass|fail|warn|skip, detail, fix }. A failed `blocking` check stops the exam from starting.
import { cmpVersion, versionIn_ } from './util-version.js';
import { scoreVm, judgeVm } from './vm-detect.js';
import { collectVmSignals } from './probes.js';
import { norm } from './blocklist.js';

const C = (id, title, blocking, run) => ({ id, title, blocking, run });

export function buildChecks(d) {
  const { policy, info } = d;
  return [
    C('os', 'Operating system', true, async () => {
      const min = policy.preflight.minOs[info.id];
      if (!min) return { status: 'pass', detail: `${info.id} ${info.release}` };
      const have = info.id === 'macos' ? macVersion(info.release) : versionIn_(info.release);
      return cmpVersion(have, min) >= 0 ? { status: 'pass', detail: `${info.id} ${have}` } : { status: 'fail', detail: `${info.id} ${have} is older than ${min}`, fix: 'Update your operating system, then start again.' };
    }),
    C('integrity', 'Kiosk program files', true, async () => {
      const r = d.integrity ? await d.integrity.runAll() : null;
      if (!r) return { status: 'skip', detail: 'Integrity guard not running' };
      return r.ok ? { status: 'pass', detail: 'Program files are unchanged' } : { status: 'fail', detail: r.findings.map((f) => f.detail).join('; '), fix: 'Reinstall the exam app from the official download page. Do not run it under a debugger.' };
    }),
    C('privileges', 'Administrator rights', !!policy.preflight.requireAdminOff, async () => {
      const admin = d.isAdmin ? await d.isAdmin() : null;
      if (admin === null) return { status: 'skip', detail: 'Could not tell' };
      return admin ? { status: policy.preflight.requireAdminOff ? 'fail' : 'warn', detail: 'You are running as an administrator', fix: 'Sign in with a standard account if you can.' } : { status: 'pass', detail: 'Standard account' };
    }),
    C('displays', 'Screens', true, async () => {
      const n = d.displayCount();
      return n <= policy.displays.max ? { status: 'pass', detail: `${n} screen${n === 1 ? '' : 's'}` } : { status: policy.displays.action === 'flag' ? 'warn' : 'fail', detail: `${n} screens connected, ${policy.displays.max} allowed`, fix: 'Unplug extra monitors, projectors and screen-mirroring adapters.' };
    }),
    C('vm', 'Virtual machine', policy.vm.action === 'block', async () => {
      const s = await collectVmSignals(info, { native: d.native });
      const v = judgeVm(scoreVm(s), policy.vm);
      d.vmResult = v;
      if (v.decision === 'pass') return { status: 'pass', detail: 'Running on a physical computer' };
      return { status: v.decision === 'flag' ? 'warn' : 'fail', detail: `${v.name || 'A virtual machine'} detected (${v.confidence} confidence)`, fix: v.remote ? 'Run the exam on the computer itself, not through remote desktop.' : 'Run the exam on a physical computer, not inside a virtual machine.' };
    }),
    C('processes', 'Other programs', true, async () => {
      const procs = await d.listProcesses();
      const hits = [];
      for (const p of procs) {
        if (d.accessibility?.isApproved(p)) continue;
        const e = d.blocklist.match(p);
        if (e) hits.push({ name: p.name, entry: e });
      }
      for (const p of procs) if (policy.processes.extraBlocked.map(norm).includes(norm(p.name))) hits.push({ name: p.name, entry: { id: 'policy' } });
      d.processHits = hits;
      const names = [...new Set(hits.map((h) => h.name.replace(/\.exe$/i, '')))];
      return hits.length ? { status: 'fail', detail: `Close: ${names.slice(0, 8).join(', ')}`, fix: 'Close these programs (also check the system tray), then press Check again.' } : { status: 'pass', detail: 'No prohibited programs are running' };
    }),
    C('clock', 'Clock and time zone', policy.clock.action === 'lock', async () => {
      const r = d.clockGuard ? await d.clockGuard.check() : null;
      if (!r) return { status: 'skip', detail: 'Clock check unavailable' };
      if (!r.ok) return { status: 'warn', detail: 'Could not reach a time server', fix: 'Check your network connection.' };
      const skew = Math.round(r.offsetMs / 1000);
      return Math.abs(r.offsetMs) <= policy.clock.maxSkewMs ? { status: 'pass', detail: `Clock is ${skew}s from network time` } : { status: policy.clock.action === 'lock' ? 'fail' : 'warn', detail: `Your clock is ${skew}s away from network time`, fix: 'Turn on automatic date and time in system settings.' };
    }),
    C('network', 'Network and VPN', policy.network.vpn === 'block' || policy.network.proxy === 'block', async () => {
      if (!d.networkWatcher) return { status: 'skip', detail: 'Network watcher not running' };
      const r = await d.networkWatcher.check();
      if (r.block) return { status: 'fail', detail: r.reasons.join('; '), fix: 'Turn off your VPN or proxy and close tunnelling tools.' };
      return r.flag ? { status: 'warn', detail: r.reasons.join('; '), fix: 'Your exam team will be told about this.' } : { status: 'pass', detail: 'Direct connection' };
    }),
    C('bandwidth', 'Connection speed', true, async () => {
      if (!d.measureBandwidth) return { status: 'skip', detail: 'Speed test unavailable' };
      const r = await d.measureBandwidth();
      if (!r.ok) return { status: 'fail', detail: 'The exam server could not be reached', fix: 'Check your internet connection or try another network.' };
      const kbps = Math.round(r.kbps);
      return kbps >= policy.preflight.minBandwidthKbps ? { status: 'pass', detail: `${kbps} kbps, ${Math.round(r.rttMs)} ms` } : { status: 'fail', detail: `${kbps} kbps is below the ${policy.preflight.minBandwidthKbps} kbps needed`, fix: 'Move closer to the router or use a cable.' };
    }),
    C('media', 'Camera and microphone', policy.media.requireWebcam || policy.media.requireMic, async () => {
      if (!d.probeMedia) return { status: 'skip', detail: 'Media probe unavailable' };
      const r = await d.probeMedia();
      return r.ok ? { status: 'pass', detail: `${r.video?.label || 'no camera'} / ${r.audio?.label || 'no microphone'}` } : { status: 'fail', detail: r.problems.join('; '), fix: 'Connect a real webcam and microphone and allow access.' };
    }),
    C('usb', 'USB devices', policy.usb.storage === 'block_launch' || policy.usb.action === 'block_launch', async () => {
      if (!d.listUsb) return { status: 'skip', detail: 'USB list unavailable' };
      const list = await d.listUsb();
      const storage = list.filter((x) => /storage|disk|flash|drive/i.test(`${x.class} ${x.name}`));
      return storage.length ? { status: policy.usb.storage === 'block_launch' ? 'fail' : 'warn', detail: `Storage device connected: ${storage.map((s) => s.name).slice(0, 3).join(', ')}`, fix: 'Remove USB drives and memory cards.' } : { status: 'pass', detail: `${list.length} USB device(s), no storage` };
    }),
  ];
}

function macVersion(darwinRelease) {
  const major = Number.parseInt(String(darwinRelease), 10);
  return Number.isFinite(major) && major >= 20 ? `${major - 9}.0` : '0';
}

export class PreflightEngine {
  constructor({ deps, bus, logger, clock = { now: () => Date.now() } }) {
    this.d = deps;
    this.bus = bus;
    this.logger = logger;
    this.clock = clock;
    this.last = null;
  }

  async run({ only = null } = {}) {
    const results = [];
    for (const c of buildChecks(this.d)) {
      if (only && !only.includes(c.id)) continue;
      this.bus.emit('preflight.progress', { id: c.id, title: c.title, state: 'running' });
      let r;
      try {
        r = await c.run();
      } catch (e) {
        r = { status: c.blocking ? 'fail' : 'warn', detail: `The check could not finish: ${e.message}`, fix: 'Press Check again. If it keeps happening, call the exam helpline.' };
      }
      const row = { id: c.id, title: c.title, blocking: c.blocking, ...r };
      results.push(row);
      this.bus.emit('preflight.progress', { id: c.id, title: c.title, state: row.status, detail: row.detail });
    }
    const merged = only && this.last ? this.last.checks.filter((x) => !only.includes(x.id)).concat(results) : results;
    const blocking = merged.filter((r) => r.status === 'fail' && r.blocking).map((r) => r.id);
    this.last = { at: this.clock.now(), canStart: blocking.length === 0, blocking, checks: merged, warnings: merged.filter((r) => r.status === 'warn').map((r) => r.id) };
    this.logger.append('kiosk_preflight_result', { canStart: this.last.canStart, blocking, warnings: this.last.warnings, results: merged.map((r) => ({ id: r.id, status: r.status })) });
    return this.last;
  }

  /** The shape the server's preflight endpoint accepts (see PRO-KSK-004). Contains no file names, process lists or personal data. */
  report() {
    const l = this.last;
    return l ? { canStart: l.canStart, at: l.at, checks: l.checks.map(({ id, status, blocking }) => ({ id, status, blocking })), vm: this.d.vmResult ? { isVm: this.d.vmResult.isVm, score: this.d.vmResult.score, vendor: this.d.vmResult.vendor } : null } : null;
  }
}
