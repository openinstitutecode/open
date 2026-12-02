// PR006 Controlled Exit Workflow (decision logic).
// The kiosk releases its locks only for: (1) a server-signed exit token bound to this session, (2) a supervisor override PIN that the
// SERVER verifies (rate limited here and there), (3) a signed terminate command, or (4) a session the server reports as finished.
// Anything else is refused, logged, and the candidate is told whom to ask.
import { canonical } from './util.js';

export class ExitPolicy {
  constructor({ keyRing, api, logger, policy, sessionIdRef, instanceId, clock = { now: () => Date.now() } }) {
    this.keyRing = keyRing;
    this.api = api;
    this.logger = logger;
    this.policy = policy;
    this.sessionIdRef = sessionIdRef;
    this.instanceId = instanceId;
    this.clock = clock;
    this.pinFailures = 0;
    this.pinLockedUntil = 0;
    this.usedTokens = new Set();
  }

  /** Verifies a signed exit document without contacting the server (works offline, e.g. an emergency permit read out by phone). */
  verifyToken(doc) {
    const p = this.keyRing.open(doc, { type: 'exit' });
    if (p.sid !== this.sessionIdRef()) return { ok: false, reason: 'wrong_session' };
    if (p.inst && p.inst !== this.instanceId) return { ok: false, reason: 'wrong_device' };
    if (this.usedTokens.has(p.jti)) return { ok: false, reason: 'already_used' };
    this.usedTokens.add(p.jti);
    return { ok: true, payload: p, reason: p.reason || 'exit_token' };
  }

  /** Asks the server whether the candidate may leave. Returns { ok, via, token? } or { ok: false, guidance }. */
  async requestExit({ submitted = false } = {}) {
    try {
      const r = await this.api.exitRequest({ submitted });
      if (r.allowed && r.token) {
        const v = this.verifyToken(r.token);
        if (!v.ok) return this.#refuse(`token_${v.reason}`);
        this.logger.append('kiosk_exit_released', { via: 'server_token', reason: v.reason });
        return { ok: true, via: 'token' };
      }
      return this.#refuse('exam_in_progress', r.guidance);
    } catch (e) {
      return this.#refuse(e.network ? 'offline' : e.code || 'error', e.network ? 'The exam server cannot be reached. Ask an invigilator for an exit code.' : undefined);
    }
  }

  async enterPin(pin) {
    const now = this.clock.now();
    if (!this.policy.exit.allowPin) return { ok: false, reason: 'pin_disabled' };
    if (now < this.pinLockedUntil) return { ok: false, reason: 'pin_locked', retryInMs: this.pinLockedUntil - now };
    if (!/^\d{6,10}$/.test(String(pin))) return { ok: false, reason: 'pin_format' };
    try {
      const r = await this.api.exitPin({ pin: String(pin) });
      if (r.ok && r.token) {
        const v = this.verifyToken(r.token);
        if (v.ok) {
          this.pinFailures = 0;
          this.logger.append('kiosk_exit_released', { via: 'supervisor_pin' });
          return { ok: true, via: 'pin' };
        }
      }
    } catch (e) {
      if (e.network) return { ok: false, reason: 'offline' };
    }
    this.pinFailures += 1;
    this.logger.append('kiosk_exit_pin_failed', { attempt: this.pinFailures });
    if (this.pinFailures >= this.policy.exit.pinAttempts) {
      this.pinLockedUntil = now + this.policy.exit.pinLockMs;
      this.pinFailures = 0;
      return { ok: false, reason: 'pin_locked', retryInMs: this.policy.exit.pinLockMs };
    }
    return { ok: false, reason: 'pin_wrong', attemptsLeft: this.policy.exit.pinAttempts - this.pinFailures };
  }

  /** The candidate pastes a code from the invigilator (a serialised signed exit document). */
  enterCode(text) {
    let doc;
    try { doc = JSON.parse(Buffer.from(String(text).trim(), 'base64url').toString()); } catch { return { ok: false, reason: 'code_format' }; }
    try {
      const v = this.verifyToken(doc);
      if (v.ok) this.logger.append('kiosk_exit_released', { via: 'offline_code', reason: v.reason });
      return v.ok ? { ok: true, via: 'code' } : { ok: false, reason: v.reason };
    } catch (e) {
      this.logger.append('kiosk_exit_pin_failed', { attempt: 0, code: e.code });
      return { ok: false, reason: e.code || 'code_invalid' };
    }
  }

  #refuse(reason, guidance) {
    this.logger.append('kiosk_exit_refused', { reason });
    return { ok: false, reason, guidance: guidance || 'Finish and submit your exam, or ask an invigilator for an exit code.' };
  }
}

export const describeDoc = (doc) => canonical(doc?.payload || {});
