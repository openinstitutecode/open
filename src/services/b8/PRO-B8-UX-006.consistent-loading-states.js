import { defineService } from '../../kernel/define.js';
import { need } from './_b8.js';
import { appFiles, lineOf } from './_ui.js';

/** Timing policy shared by every page: nothing flashes for fast calls, and slow calls explain themselves. */
export const POLICY = { showAfterMs: 300, minVisibleMs: 400, slowAfterMs: 4000, timeoutAfterMs: 15000 };
export default defineService(
  { code: 'PRO-B8-UX-006', key: 'b8UxLoading', name: 'Consistent Loading States', status: 'ui_untested', limitations: 'The timing policy and the static audit (pages call the API through the shared loading wrapper) are tested. How the spinner looks and feels was not seen in a browser.' },
  (ctx) => ({
    policy() { return { ...POLICY, copy: { loading: 'Loading…', slow: 'This is taking longer than usual.', timeout: 'This did not finish. Your work is safe. Try again.' } }; },
    /** What a page should show for a request that has been running `elapsedMs`; `finishedAfterMs` (if known) says how long the spinner must stay to avoid a flicker. */
    stateFor(elapsedMs, { finished = false, shownForMs = 0 } = {}) {
      if (finished) return { state: shownForMs > 0 && shownForMs < POLICY.minVisibleMs ? 'holding' : 'done', holdMs: shownForMs > 0 && shownForMs < POLICY.minVisibleMs ? POLICY.minVisibleMs - shownForMs : 0 };
      if (elapsedMs < POLICY.showAfterMs) return { state: 'quiet' }; if (elapsedMs < POLICY.slowAfterMs) return { state: 'spinner' }; if (elapsedMs < POLICY.timeoutAfterMs) return { state: 'slow' }; return { state: 'timeout', retry: true };
    },
    // region() in public/app/g6-kit.js is a withLoading wrapper (skeleton, error with retry, quiet refresh), so it counts as the wrapper.
    checkScript(name, js) {
      const f = []; if (/^(common|ui8)\.js$/.test(name)) return f; const calls = [...js.matchAll(/\bapi\.(get|post|put|del)\(/g)]; if (!calls.length) return f;
      const wrapped = (js.match(/withLoading\(|\bregion\(/g) || []).length; if (!wrapped) f.push({ file: name, line: lineOf(js, calls[0].index), severity: 'medium', rule: 'no_loading_wrapper', detail: `${calls.length} API call(s) and no withLoading() wrapper: the user sees nothing while waiting` });
      return f;
    },
    audit(p, { dir } = {}) { need(ctx, p, 'admin.console', 'qa.run'); const all = appFiles(dir); const txt = (n) => all.find((x) => x.name === n)?.text || ''; // the G1 app shows one progress line for every call in flight, driven from the API layer, after the 400 ms threshold in POLICY
      const central = /store\.update\('inflight'/.test(txt('g1-core.js')) && /store\.on\('inflight'/.test(txt('g1-shell.js')); const findings = all.filter((f) => f.kind === 'js' && !(central && /^g1-.*\.js$/.test(f.name))).flatMap((f) => this.checkScript(f.name, f.text)); return { findings, ok: findings.length === 0, policy: POLICY }; },
  }),
);
