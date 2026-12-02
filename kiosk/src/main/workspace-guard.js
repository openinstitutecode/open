// PR004 Virtual Desktop & Space Blocking. Switching shortcuts are swallowed by the shortcut guard; this guard removes the other
// routes: touchpad and touch-screen swipes (Windows registry plus native gesture blocking, macOS presentation options and the
// assessment session) and the Task View button. Every change is journaled first so PR026 can undo it.
import { WindowsPolicyLock } from '../core/crash-recovery.js';

export class WorkspaceGuard {
  constructor({ info, native, policy, bus, logger, journal, runner }) {
    this.info = info;
    this.native = native;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.journal = journal;
    this.lock = info.id === 'windows' ? new WindowsPolicyLock({ journal, runner }) : null;
    this.applied = false;
    this.failed = [];
  }

  async start() {
    if (this.policy.mode !== 'enforce' || !this.policy.workspace.blockSwitching) return { applied: false };
    if (this.lock) {
      const r = await this.lock.apply();
      this.failed = r.failed;
    }
    // Windows: AllowEdgeSwipe is part of the journaled registry lock above (previous value on disk, undone by the watchdog after a crash).
    // The native call is only for other platforms; using it on Windows as well would record the already-changed value as "previous".
    if (this.policy.workspace.blockGestures && this.native.setGestureBlocking && this.info.id !== 'windows') {
      this.journal.record('gesture', { op: 'gesture_restore' }, 'Touch and trackpad gestures were disabled');
      this.native.setGestureBlocking(true);
    }
    this.applied = true;
    return { applied: true, failed: this.failed };
  }

  async stop() {
    this.applied = false;
  }

  status() {
    return { applied: this.applied, failed: this.failed };
  }
}
