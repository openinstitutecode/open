// PR002 Native Assessment API Integration.
//  macOS   : AEAssessmentSession (Automatic Assessment Configuration). While a session runs, macOS itself disables Spaces, Mission
//            Control, Siri, screen sharing, dictation, autocorrect and app switching. Needs the entitlement
//            com.apple.developer.automatic-assessment-configuration on the signed app.
//  Windows : Take a Test (ms-edu-secureassessment:) is a separate locked browser. It is offered only as a fallback launch mode for
//            institutions that cannot install the kiosk; it provides no kiosk telemetry. When the kiosk itself runs under Assigned
//            Access / Shell Launcher that is detected and reported, since the shell is then already restricted.
import { run } from '../core/platform.js';

export const takeATestUri = (url) => `ms-edu-secureassessment:!${url}#enforceLockdown`;

export class NativeMode {
  constructor({ info, native, policy, bus, logger, journal, runner = run }) {
    this.info = info;
    this.native = native;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.journal = journal;
    this.run = runner;
    this.active = false;
    this.kind = 'none';
    this.assignedAccess = false;
  }

  async detectWindowsShell() {
    if (this.info.id !== 'windows') return false;
    const r = await this.run('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\AssignedAccessConfiguration']).catch(() => ({ code: 1 }));
    const s = await this.run('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Winlogon', '/v', 'Shell']).catch(() => ({ code: 1, stdout: '' }));
    this.assignedAccess = r.code === 0 || (s.code === 0 && /measur/i.test(s.stdout));
    return this.assignedAccess;
  }

  /** Starts the operating-system exam mode where one exists. Returns { ok, kind, reason }. */
  async begin({ examName = 'MEASUR Exam' } = {}) {
    if (!this.policy.nativeMode.use) return { ok: false, kind: 'none', reason: 'disabled_by_policy' };
    if (this.info.id === 'macos') {
      if (!this.native.startAssessment) return this.#fail('addon_missing', 'The macOS assessment API is not available in this build');
      this.journal?.record('assessment', { op: 'assessment_end' }, 'Assessment session started');
      try {
        await new Promise((resolve, reject) => {
          this.native.startAssessment({ name: examName, allowsKeyboardShortcuts: false, allowsSpellCheck: false, allowsPredictiveKeyboard: false, allowsAccessibilitySpeech: this.policy.accessibility.allow, allowsDictation: false, allowsActivityContinuation: false, allowsPasswordAutoFill: false }, (ev) => {
            if (ev.type === 'began') resolve();
            else if (ev.type === 'failed') reject(new Error(ev.reason || 'failed'));
            else if (ev.type === 'interrupted') { this.logger.append('kiosk_native_mode_failed', { reason: ev.reason || 'interrupted' }); this.bus.emit('native.interrupted', ev); } else if (ev.type === 'stopped') { this.active = false; this.bus.emit('native.stopped', ev); }
          });
        });
        this.active = true;
        this.kind = 'aea';
        this.logger.append('kiosk_native_mode', { kind: 'aea', state: 'began' });
        return { ok: true, kind: 'aea' };
      } catch (e) {
        return this.#fail('start_failed', e.message, this.policy.nativeMode.requireOnMac);
      }
    }
    if (this.info.id === 'windows') {
      await this.detectWindowsShell();
      this.kind = this.assignedAccess ? 'assigned_access' : 'none';
      this.logger.append('kiosk_native_mode', { kind: this.kind, state: this.assignedAccess ? 'detected' : 'not_available' });
      return { ok: this.assignedAccess, kind: this.kind, reason: this.assignedAccess ? undefined : 'no_native_kiosk' };
    }
    return { ok: false, kind: 'none', reason: 'unsupported_platform' };
  }

  #fail(reason, message, fatal = false) {
    this.logger.append('kiosk_native_mode_failed', { reason, message });
    return { ok: false, kind: 'none', reason, message, fatal };
  }

  async end() {
    if (!this.active) return;
    try { await this.native.endAssessment?.(); } catch { /* the session may already be over */ }
    this.active = false;
    this.logger.append('kiosk_native_mode', { kind: this.kind, state: 'ended' });
  }

  /** Windows fallback: hand the exam over to Take a Test. The kiosk then quits; telemetry is not available in this mode. */
  takeATestLaunch(examUrl, shell) {
    return shell.openExternal(takeATestUri(examUrl));
  }
}
