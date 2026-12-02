// Exam-page side of the MEASUR kiosk. Inside the kiosk, the page never holds the session token or signing key: every proctoring call
// is handed to the kiosk (window.measurKiosk.request), which signs it with its single counter. Outside the kiosk this file does nothing.
// NOT RUN inside a real Electron kiosk by the author.
import { ProctorClient } from './proctor-client.js';

export const inKiosk = () => typeof window !== 'undefined' && window.measurKiosk?.isKiosk === true;

// Not a credential: the kiosk process holds the real session; the page only needs a non-empty marker so the base client does not refuse to send.
const MANAGED_PLACEHOLDER = 'kiosk-managed-marker';
export class KioskProctorClient extends ProctorClient {
  constructor({ now = () => Date.now() } = {}) {
    super({ apiBase: '', session: { token: MANAGED_PLACEHOLDER, signingKey: '' }, store: null, now });
    this.kiosk = window.measurKiosk;
  }
  async request(method, path, body) {
    try {
      return await this.kiosk.request(method, path, body);
    } catch (e) {
      const m = /^(?:Error invoking remote method '[^']+': )?(?:Error: )?(.*)$/s.exec(String(e?.message || e));
      const err = new Error(m?.[1] || 'request failed');
      err.status = e?.status;
      err.code = e?.code;
      throw err;
    }
  }
}

/** Returns a kiosk-routed client when running in the kiosk, else null so callers fall back to their normal ProctorClient. */
export async function kioskClient() {
  if (!inKiosk()) return null;
  const s = await window.measurKiosk.getSession();
  if (!s?.ready) return null;
  const c = new KioskProctorClient();
  c.sessionInfo = s;
  return c;
}

/** Tells the kiosk the candidate submitted (it will then release the machine, or ask for an exit code). */
export function kioskFinished(submitted = true) {
  return inKiosk() ? window.measurKiosk.finished({ submitted: !!submitted }) : undefined;
}

/** Shows or hides the exam when the kiosk pauses it (policy block, proctor pause or lock). */
export function onKioskPause(fn) {
  if (!inKiosk() || !window.measurKiosk.onPause) return () => {};
  return window.measurKiosk.onPause(fn);
}
